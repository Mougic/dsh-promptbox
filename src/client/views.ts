// views.ts — 面板与编辑弹窗（原生 DOM；无框架）
// 所有用户数据都以 textContent 渲染，绝不用 innerHTML 拼接内容。
import type { Card, Category, State, UIPrefs } from "../core/types.ts";
import type { Store } from "../core/store.ts";
import type { Translate, Locale } from "./i18n.ts";
import {
  allTags, categoryCount, favoriteCards, formatTime, previewText, railCategories,
  recentlyDeleted, stepIndex, visibleCards,
} from "./logic.ts";
import { confirmDialog, el, icon, iconButton, openMenu, openOverlay, toast, type ToastOptions } from "./ui.ts";

export const DELETED_VIEW = "cat_deleted";

export interface PanelHost {
  t: Translate;
  store: Store;
  ui: UIPrefs;
  locale: Locale;
  readonly: boolean;
  saveUI(): void;
  onClose(): void;
  onInsert(card: Card): void;
  onExport(kind: "md" | "json"): void;
  onImport(): void;
  onReload(): void;
  onEdit(card: Card | null): void;
  onSaveAsPreset?(card: Card): void;
  toast(msg: string, opts?: ToastOptions): void;
}

const stateOf = (host: PanelHost): State => host.store.state;

export class Panel {
  readonly root: HTMLElement;
  private host: PanelHost;
  private query = "";
  private activeIndex = -1;
  private searchInput: HTMLInputElement;
  private railEl: HTMLElement;
  private listEl: HTMLElement;
  private chipsEl: HTMLElement;
  private footEl: HTMLElement;
  private bannerEl: HTMLElement;

  constructor(host: PanelHost) {
    this.host = host;
    this.searchInput = el("input", {
      class: "pbx-input pbx-search",
      attrs: { type: "search", placeholder: host.t("search.placeholder"), "aria-label": host.t("aria.search") },
      on: {
        input: () => {
          this.query = this.searchInput.value;
          this.activeIndex = -1;
          this.renderList();
        },
      },
    });
    this.railEl = el("nav", { class: "pbx-rail", attrs: { "aria-label": host.t("panel.title") } });
    this.listEl = el("div", { class: "pbx-list", attrs: { role: "listbox" } });
    this.chipsEl = el("div", { class: "pbx-chips" });
    this.footEl = el("div", { class: "pbx-footer" });
    this.bannerEl = el("div", {});
    this.root = this.build();
    this.render();
  }

  // ---------- 结构 ----------
  private build(): HTMLElement {
    const t = this.host.t;
    const header = el("div", { class: "pbx-panel-header" }, [
      el("span", { class: "pbx-title", text: t("panel.title") }),
      el("span", { class: "pbx-sub", text: t("panel.subtitle") }),
      el("span", { class: "pbx-grow" }),
      el("button", {
        class: "pbx-btn pbx-btn-ghost",
        attrs: { type: "button", title: t("header.lang") },
        text: t("header.lang"),
        on: { click: () => this.toggleLocale() },
      }),
      el("button", {
        class: "pbx-btn",
        attrs: { type: "button" },
        on: { click: () => this.host.onImport() },
      }, [icon("upload"), document.createTextNode(t("header.import"))]),
      el("button", {
        class: "pbx-btn",
        attrs: { type: "button" },
        on: { click: () => this.host.onExport("md") },
      }, [icon("download"), document.createTextNode(t("header.exportMd"))]),
      el("button", {
        class: "pbx-btn",
        attrs: { type: "button" },
        on: { click: () => this.host.onExport("json") },
      }, [document.createTextNode(t("header.exportJson"))]),
      iconButton("close", t("header.close"), () => this.host.onClose()),
    ]);

    const toolbar = el("div", { class: "pbx-toolbar" }, [
      icon("search"),
      this.searchInput,
      this.chipsEl,
    ]);

    const main = el("div", { class: "pbx-main" }, [this.listEl, this.footEl]);
    const body = el("div", { class: "pbx-body" }, [this.railEl, main]);
    const panel = el("div", {
      class: "pbx-panel",
      attrs: { "data-promptbox-root": "" },
      on: { keydown: (ev: KeyboardEvent) => this.onKeydown(ev) },
    }, [header, this.bannerEl, toolbar, body]);

    return panel;
  }

  focusSearch(): void {
    this.searchInput.focus();
    this.searchInput.select();
  }

  // ---------- 渲染 ----------
  render(): void {
    this.renderBanner();
    this.renderRail();
    this.renderChips();
    this.renderList();
    this.renderFoot();
  }

  private renderBanner(): void {
    this.bannerEl.replaceChildren();
    const { store, t } = this.host;
    let text = "";
    if (this.host.readonly) text = t("toast.anotherTab");
    else if (store.migrateFailed) text = t("toast.migrateFail");
    else if (store.storageFull) text = t("toast.storageFull");
    if (!text) return;
    const banner = el("div", { class: "pbx-banner", attrs: { role: "alert" } }, [el("span", { text })]);
    if (this.host.readonly) {
      banner.append(el("button", {
        class: "pbx-btn",
        attrs: { type: "button" },
        text: t("toast.anotherTabReload"),
        on: { click: () => this.host.onReload() },
      }));
    }
    this.bannerEl.append(banner);
  }

  private renderRail(): void {
    const { store, ui, t } = this.host;
    const state = stateOf(this.host);
    this.railEl.replaceChildren();
    for (const cat of railCategories(state)) {
      this.railEl.append(this.railItem(cat));
    }
    this.railEl.append(el("div", { class: "pbx-menu-sep" }));
    this.railEl.append(el("button", {
      class: "pbx-rail-item",
      attrs: { type: "button", "aria-current": String(ui.activeCategoryId === DELETED_VIEW) },
      on: { click: () => { ui.activeCategoryId = DELETED_VIEW; this.host.saveUI(); this.render(); } },
    }, [icon("clock"), el("span", { text: t("header.recentDeleted") }), el("span", { class: "pbx-count", text: String(recentlyDeleted(state).length) })]));

    this.railEl.append(el("div", { class: "pbx-menu-sep" }));
    this.railEl.append(el("button", {
      class: "pbx-rail-item pbx-rail-add",
      attrs: { type: "button" },
      on: { click: () => this.addCategory() },
    }, [icon("plus"), el("span", { text: t("cat.add") })]));
  }

  private railItem(cat: Category): HTMLElement {
    const { ui } = this.host;
    const active = ui.activeCategoryId === cat.id;
    const node = el("button", {
      class: "pbx-rail-item",
      attrs: { type: "button", "aria-current": String(active), "aria-label": this.host.t("aria.tab", { name: cat.name }) },
      on: {
        click: () => {
          ui.activeCategoryId = cat.id;
          this.activeIndex = -1;
          this.host.saveUI();
          this.render();
        },
      },
    }, [
      el("span", { text: this.host.locale === "en" && cat.nameEn ? cat.nameEn : cat.name }),
      el("span", { class: "pbx-count", text: String(categoryCount(stateOf(this.host), cat.id)) }),
    ]);
    if (cat.builtin === "primary") {
      node.addEventListener("contextmenu", (ev) => {
        ev.preventDefault();
        openMenu(node, [
          { label: this.host.t("cat.rename"), onSelect: () => this.renameCategory(cat) },
          { label: this.host.t("cat.delete"), danger: true, onSelect: () => this.deleteCategory(cat) },
        ]);
      });
    }
    return node;
  }

  private renderChips(): void {
    const { ui, t } = this.host;
    const tags = allTags(stateOf(this.host)).slice(0, 12);
    this.chipsEl.replaceChildren();
    if (!tags.length) return;
    if (ui.tagFilter) {
      this.chipsEl.append(el("button", {
        class: "pbx-chip",
        attrs: { type: "button", "aria-pressed": "true" },
        text: `${ui.tagFilter} ×`,
        on: { click: () => { ui.tagFilter = ""; this.host.saveUI(); this.render(); } },
      }));
      return;
    }
    for (const tag of tags.slice(0, 6)) {
      this.chipsEl.append(el("button", {
        class: "pbx-chip",
        attrs: { type: "button", "aria-pressed": "false" },
        text: tag,
        on: { click: () => { ui.tagFilter = tag; this.host.saveUI(); this.render(); } },
      }));
    }
    if (tags.length > 6) this.chipsEl.append(el("span", { class: "pbx-sub", text: `+${tags.length - 6}` }));
  }

  private renderList(): void {
    const { ui, t } = this.host;
    this.listEl.replaceChildren();
    if (ui.activeCategoryId === DELETED_VIEW) return this.renderDeleted();
    const cards = visibleCards(stateOf(this.host), { categoryId: ui.activeCategoryId, query: this.query, tag: ui.tagFilter });
    if (this.activeIndex >= cards.length) this.activeIndex = cards.length - 1;

    if (!cards.length) {
      this.listEl.append(el("div", { class: "pbx-empty" }, [
        el("div", { class: "pbx-empty-title", text: this.query || ui.tagFilter ? t("card.empty.search") : t("card.empty.title") }),
        el("div", { text: this.query || ui.tagFilter ? "" : t("card.empty.desc") }),
        el("div", { class: "pbx-row", attrs: { style: "justify-content:center;margin-top:12px" } }, [
          el("button", { class: "pbx-btn pbx-btn-primary", attrs: { type: "button" }, on: { click: () => this.host.onEdit(null) } }, [icon("plus"), document.createTextNode(t("menu.new"))]),
        ]),
      ]));
      return;
    }
    cards.forEach((card, index) => this.listEl.append(this.cardRow(card, index)));
  }

  private cardRow(card: Card, index: number): HTMLElement {
    const { t } = this.host;
    const state = stateOf(this.host);
    const favorited = state.cards.some((c) => !c.deletedAt && c.sourceCardId === card.id && c.categoryId === "cat_quick");
    const row = el("div", {
      class: "pbx-card",
      attrs: {
        role: "option",
        tabindex: "0",
        "aria-selected": String(index === this.activeIndex),
        "data-active": String(index === this.activeIndex),
        "aria-label": t("aria.card", { title: card.title }),
      },
      on: {
        click: () => this.select(index, true),
        dblclick: () => this.host.onEdit(card),
        focus: () => this.select(index, false),
      },
    }, [
      el("div", { class: "pbx-card-main" }, [
        el("div", { class: "pbx-card-title" }, [
          el("span", { text: card.title }),
          card.presetId ? el("span", { class: "pbx-badge", text: t("badge.preset") }) : null,
          card.presetHasUpdate ? el("span", { class: "pbx-badge pbx-badge-new", text: t("badge.update") }) : null,
          ...(card.tags || []).slice(0, 3).map((tag) => el("span", { class: "pbx-badge", text: tag })),
        ]),
        el("div", { class: "pbx-card-preview", text: previewText(card.prompt) || t("card.summary.placeholder") }),
      ]),
      el("div", { class: "pbx-card-actions" }, [
        iconButton(favorited ? "starFilled" : "star", t("aria.favorite"), (ev) => {
          ev.stopPropagation();
          this.toggleFavorite(card, favorited);
        }),
        iconButton("more", t("aria.menu"), (ev) => {
          ev.stopPropagation();
          this.openCardMenu(ev.currentTarget as HTMLElement, card);
        }),
      ]),
    ]);
    return row;
  }

  private renderDeleted(): void {
    const { t } = this.host;
    const items = recentlyDeleted(stateOf(this.host));
    if (!items.length) {
      this.listEl.append(el("div", { class: "pbx-empty" }, [el("div", { class: "pbx-empty-title", text: t("recentDeleted.empty") })]));
      return;
    }
    for (const card of items) {
      this.listEl.append(el("div", { class: "pbx-card", attrs: { role: "listitem" } }, [
        el("div", { class: "pbx-card-main" }, [
          el("div", { class: "pbx-card-title" }, [el("span", { text: card.title })]),
          el("div", { class: "pbx-card-preview", text: `${t("recentDeleted.deletedAt", { time: formatTime(card.deletedAt || 0, this.host.locale) })}` }),
        ]),
        el("div", { class: "pbx-card-actions", attrs: { style: "opacity:1" } }, [
          el("button", {
            class: "pbx-btn",
            attrs: { type: "button" },
            text: t("recentDeleted.restore"),
            on: { click: () => this.restore(card) },
          }),
          iconButton("trash", t("recentDeleted.purge"), () => this.purge(card)),
        ]),
      ]));
    }
  }

  private renderFoot(): void {
    const { t } = this.host;
    const count = this.host.ui.activeCategoryId === DELETED_VIEW
      ? recentlyDeleted(stateOf(this.host)).length
      : visibleCards(stateOf(this.host), { categoryId: this.host.ui.activeCategoryId, query: this.query, tag: this.host.ui.tagFilter }).length;
    this.footEl.replaceChildren(
      el("span", { class: "pbx-sub", text: t("count.total", { count }) }),
      el("span", { class: "pbx-grow" }),
      el("button", {
        class: "pbx-btn pbx-btn-primary",
        attrs: { type: "button" },
        on: { click: () => this.host.onEdit(null) },
      }, [icon("plus"), document.createTextNode(t("menu.new"))]),
    );
    if (this.host.ui.activeCategoryId === DELETED_VIEW && count > 0) {
      this.footEl.append(el("button", {
        class: "pbx-btn",
        attrs: { type: "button" },
        text: t("recentDeleted.clear"),
        on: {
          click: async () => {
            const yes = await confirmDialog(t("recentDeleted.clear"), t("recentDeleted.clearConfirm", { count }), t("recentDeleted.clear"), t("edit.cancel"));
            if (!yes) return;
            this.host.store.clearRecentDeleted();
            this.render();
          },
        },
      }));
    }
  }

  // ---------- 交互 ----------
  private currentCards(): Card[] {
    const { ui } = this.host;
    if (ui.activeCategoryId === DELETED_VIEW) return [];
    return visibleCards(stateOf(this.host), { categoryId: ui.activeCategoryId, query: this.query, tag: ui.tagFilter });
  }

  private select(index: number, insert: boolean): void {
    const cards = this.currentCards();
    if (!cards[index]) return;
    this.activeIndex = index;
    if (insert) this.host.onInsert(cards[index]);
    else {
      const rows = this.listEl.querySelectorAll<HTMLElement>(".pbx-card");
      rows.forEach((row, i) => {
        row.dataset.active = String(i === index);
        row.setAttribute("aria-selected", String(i === index));
      });
    }
  }

  private onKeydown(ev: KeyboardEvent): void {
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      const cards = this.currentCards();
      if (!cards.length) return;
      ev.preventDefault();
      const next = stepIndex(this.activeIndex, cards.length, ev.key === "ArrowDown" ? 1 : -1);
      this.activeIndex = next;
      this.renderList();
      this.listEl.querySelectorAll<HTMLElement>(".pbx-card")[next]?.focus();
      return;
    }
    if (ev.key === "Enter" && this.activeIndex >= 0) {
      const cards = this.currentCards();
      if (cards[this.activeIndex]) {
        ev.preventDefault();
        this.host.onInsert(cards[this.activeIndex]);
      }
    }
  }

  private toggleFavorite(card: Card, favorited: boolean): void {
    try {
      if (favorited) this.host.store.unfavoriteCard(card.id);
      else this.host.store.favoriteCard(card.id);
      this.host.toast(this.host.t("toast.saved"));
      this.render();
    } catch (error) {
      this.host.toast(String((error as Error).message || error));
    }
  }

  private openCardMenu(anchor: HTMLElement, card: Card): void {
    const t = this.host.t;
    openMenu(anchor, [
      { label: t("menu.edit"), onSelect: () => this.host.onEdit(card) },
      { label: t("menu.duplicate"), onSelect: () => { this.host.store.duplicateCard(card.id); this.render(); } },
      { label: t("menu.move"), onSelect: () => this.moveCard(card) },
      { separator: true, label: "", onSelect: () => {} },
      {
        label: t("menu.delete"),
        danger: true,
        onSelect: async () => {
          const yes = await confirmDialog(t("menu.delete"), t("card.delete.confirm", { title: card.title }), t("menu.delete"), t("edit.cancel"));
          if (!yes) return;
          this.host.store.removeCard(card.id);
          this.host.toast(t("toast.deleted"), { actionLabel: t("toast.undo"), onAction: () => { this.host.store.restoreCard(card.id); this.render(); } });
          this.render();
        },
      },
    ]);
  }

  private moveCard(card: Card): void {
    const t = this.host.t;
    const targets = railCategories(stateOf(this.host)).filter((c) => c.id !== "cat_all" && c.id !== card.categoryId);
    const select = el("select", { class: "pbx-select" }, targets.map((cat) =>
      el("option", {
        text: this.host.locale === "en" && cat.nameEn ? cat.nameEn : cat.name,
        attrs: { value: cat.id },
      })));
    const overlay = openOverlay({ label: t("menu.move"), onClose: () => {} });
    const dialog = el("div", { class: "pbx-dialog", attrs: { "data-promptbox-root": "" } }, [
      el("div", { class: "pbx-dialog-head", text: `${t("menu.move")} · ${card.title}` }),
      el("div", { class: "pbx-dialog-body" }, [select]),
      el("div", { class: "pbx-dialog-foot" }, [
        el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("edit.cancel"), on: { click: () => overlay.close() } }),
        el("button", {
          class: "pbx-btn pbx-btn-primary",
          attrs: { type: "button" },
          text: t("edit.save"),
          on: {
            click: () => {
              this.host.store.moveCard(card.id, select.value);
              overlay.close();
              this.render();
            },
          },
        }),
      ]),
    ]);
    overlay.content(dialog);
  }

  private async addCategory(): Promise<void> {
    const name = window.prompt(this.host.t("cat.add.title"));
    if (!name || !name.trim()) return;
    try {
      this.host.store.addCategory(name.trim());
      this.render();
    } catch (error) {
      this.host.toast(String((error as Error).message || error));
    }
  }

  private async renameCategory(cat: Category): Promise<void> {
    const name = window.prompt(this.host.t("cat.rename"), cat.name);
    if (!name || !name.trim()) return;
    try {
      this.host.store.renameCategory(cat.id, name.trim());
      this.render();
    } catch (error) {
      this.host.toast(String((error as Error).message || error));
    }
  }

  private async deleteCategory(cat: Category): Promise<void> {
    const t = this.host.t;
    const count = categoryCount(stateOf(this.host), cat.id);
    const yes = await confirmDialog(t("cat.delete"), t("cat.delete.confirm", { name: cat.name, count }), t("cat.delete"), t("edit.cancel"));
    if (!yes) return;
    try {
      this.host.store.removePresetCategory(cat.id);
      this.host.ui.activeCategoryId = "cat_all";
      this.host.saveUI();
      this.render();
    } catch (error) {
      this.host.toast(String((error as Error).message || error));
    }
  }

  private restore(card: Card): void {
    const before = card.categoryId;
    this.host.store.restoreCard(card.id);
    const after = this.host.store.state.cards.find((c) => c.id === card.id);
    this.host.toast(after && after.categoryId === before ? this.host.t("toast.restored", { name: before }) : this.host.t("toast.restoredToImport"));
    this.render();
  }

  private purge(card: Card): void {
    this.host.store.purgeCard(card.id);
    this.render();
  }

  private toggleLocale(): void {
    this.host.ui.locale = this.host.ui.locale === "zh" ? "en" : "zh";
    this.host.saveUI();
    this.host.toast(this.host.t("toast.langChanged"));
    // 语言变更需要重建整块界面：交给 app 重新挂载
    this.host.onReload();
  }
}

// ---------- 编辑 / 新建 / 另存为弹窗 ----------
export interface EditorOptions {
  card: Card | null;
  presetText?: string;
  titleKey: "edit.title.add" | "edit.title.edit" | "saveAs.title";
}

export interface EditorHost {
  t: Translate;
  store: Store;
  locale: Locale;
  categories(): Category[];
  polish(text: string): Promise<{ text: string; via: string } | null>;
  toast(msg: string, opts?: ToastOptions): void;
  onSaved(card: Card): void;
  onClosed(): void;
}

export function openEditorDialog(host: EditorHost, options: EditorOptions, onDone: () => void): void {
  const t = host.t;
  const overlay = openOverlay({ label: t(options.titleKey), onClose: onDone });
  const titleInput = el("input", { class: "pbx-input", attrs: { type: "text", value: options.card?.title ?? "" } });
  const categorySelect = el("select", { class: "pbx-select" }, host.categories().map((cat) =>
    el("option", {
      text: host.locale === "en" && cat.nameEn ? cat.nameEn : cat.name,
      attrs: { value: cat.id, selected: (options.card?.categoryId ?? "") === cat.id },
    })));
  const tagInput = el("input", { class: "pbx-input", attrs: { type: "text", value: (options.card?.tags || []).join(", ") } });
  const promptArea = el("textarea", { class: "pbx-textarea", attrs: { rows: "8" } });
  promptArea.value = options.card?.prompt ?? options.presetText ?? "";
  const errorLine = el("div", { class: "pbx-error" });
  const polishBtn = el("button", { class: "pbx-btn", attrs: { type: "button", title: t("polish.button.title") } }, [icon("sparkle"), document.createTextNode(t("polish.button"))]);

  polishBtn.addEventListener("click", async () => {
    const text = promptArea.value;
    if (!text.trim()) return;
    polishBtn.disabled = true;
    const original = polishBtn.textContent;
    polishBtn.textContent = t("polish.running");
    try {
      const result = await host.polish(text);
      if (result) {
        promptArea.value = result.text;
        host.toast(result.via === "local" ? t("toast.polishLocal") : t("toast.polishDone"));
      } else {
        host.toast(t("toast.polishFail"));
      }
    } catch {
      host.toast(t("toast.polishFail"));
    } finally {
      polishBtn.disabled = false;
      polishBtn.textContent = original;
    }
  });

  const saveBtn = el("button", {
    class: "pbx-btn pbx-btn-primary",
    attrs: { type: "button" },
    text: t("edit.save"),
  });
  saveBtn.addEventListener("click", () => {
    const title = titleInput.value.trim();
    if (!title) {
      errorLine.textContent = t("edit.title.required");
      titleInput.focus();
      return;
    }
    const tags = tagInput.value.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
    const categoryId = categorySelect.value;
    try {
      if (options.card) {
        const updated = host.store.updateCard(options.card.id, {
          title, prompt: promptArea.value, tags, categoryId,
        });
        if (!updated) {
          errorLine.textContent = t("edit.title.required");
          return;
        }
        host.onSaved(updated);
      } else {
        const created = host.store.addCard({ title, prompt: promptArea.value, tags, categoryId });
        host.onSaved(created);
      }
      overlay.close();
    } catch (error) {
      errorLine.textContent = String((error as Error).message || error);
    }
  });

  const body = el("div", { class: "pbx-dialog-body" }, [
    el("div", { class: "pbx-field" }, [el("label", { class: "pbx-label", text: t("edit.field.title") }), titleInput]),
    el("div", { class: "pbx-row" }, [
      el("div", { class: "pbx-field", attrs: { style: "flex:1" } }, [el("label", { class: "pbx-label", text: t("edit.field.category") }), categorySelect]),
      el("div", { class: "pbx-field", attrs: { style: "flex:1" } }, [el("label", { class: "pbx-label", text: t("edit.field.tags") }), tagInput]),
    ]),
    el("div", { class: "pbx-field" }, [
      el("div", { class: "pbx-row" }, [el("label", { class: "pbx-label", text: t("edit.field.prompt") }), el("span", { class: "pbx-grow" }), polishBtn]),
      promptArea,
    ]),
    errorLine,
  ]);

  const dialog = el("div", { class: "pbx-dialog", attrs: { "data-promptbox-root": "" } }, [
    el("div", { class: "pbx-dialog-head", text: t(options.titleKey) }),
    body,
    el("div", { class: "pbx-dialog-foot" }, [
      el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("edit.cancel"), on: { click: () => overlay.close() } }),
      saveBtn,
    ]),
  ]);
  overlay.content(dialog);
  setTimeout(() => titleInput.focus(), 0);
}

// 收藏区快捷 chips（面板外部场景暂不注入，避免侵入宿主布局）
export function quickChips(host: PanelHost): HTMLElement | null {
  const cards = favoriteCards(stateOf(host));
  if (!cards.length) return null;
  return el("div", { class: "pbx-chips" }, cards.map((card) =>
    el("button", {
      class: "pbx-chip",
      attrs: { type: "button", title: previewText(card.prompt, 80) },
      text: card.title,
      on: { click: () => host.onInsert(card) },
    })));
}

export function notify(host: PanelHost, key: string): void {
  toast(host.t(key));
}
