// views.ts — 面板与编辑弹窗（原生 DOM；无框架）
// 约定：用户内容一律走 textContent 渲染，绝不用 innerHTML 拼接；只有内置 SVG 图标用 innerHTML。
import type { Card, Category, State, UIPrefs } from "../core/types.ts";
import type { Store } from "../core/store.ts";
import type { Translate, Locale } from "./i18n.ts";
import {
  categoryCount, favoriteCards, formatTime, markdownBlocks, matchRanges, previewText,
  railCategories, recentlyDeleted, stepIndex, tagTaxonomy, visibleCards, type SortMode,
} from "./logic.ts";
import { PLUGIN_VERSION_STRING } from "../core/version.ts";
import { confirmDialog, el, icon, iconButton, openMenu, openOverlay, promptDialog, toast, type ToastOptions } from "./ui.ts";
import type { Snapshot } from "../core/backups.ts";

export const DELETED_VIEW = "cat_deleted";
export const ALL_VIEW = "cat_all";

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
  onExportCards?(cards: Card[], kind: "md" | "json"): void;
  onImport(): void;
  onBackupView(): void;
  onReload(): void;
  onEdit(card: Card | null): void;
  onSaveAsPreset?(card: Card): void;
  toast(msg: string, opts?: ToastOptions): void;
}

const stateOf = (host: PanelHost): State => host.store.state;

/** 在纯文本中高亮命中词（大小写不敏感） */
export function highlight(text: string, query: string): DocumentFragment {
  const frag = document.createDocumentFragment();
  const ranges = matchRanges(text, query);
  if (!ranges.length) {
    frag.append(document.createTextNode(text));
    return frag;
  }
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start > cursor) frag.append(document.createTextNode(text.slice(cursor, start)));
    const mark = el("mark", { class: "pbx-mark", text: text.slice(start, end) });
    frag.append(mark);
    cursor = end;
  }
  if (cursor < text.length) frag.append(document.createTextNode(text.slice(cursor)));
  return frag;
}

/** Markdown → 轻量 DOM（段落 / 列表 / 小标题 / 代码块），不解析行内 HTML */
export function markdownNode(text: string, query = ""): HTMLElement {
  const box = el("div", { class: "pbx-md" });
  for (const block of markdownBlocks(text)) {
    const content = query ? highlight(block.text, query) : document.createTextNode(block.text);
    if (block.kind === "li") box.append(el("div", { class: "pbx-md-li" }, [document.createTextNode("· "), content]));
    else if (block.kind === "h") box.append(el("div", { class: "pbx-md-h" }, [content]));
    else if (block.kind === "code") box.append(el("div", { class: "pbx-md-code" }, [content]));
    else box.append(el("p", { class: "pbx-md-p" }, [content]));
  }
  return box;
}

const BADGE_ICONS: Array<[RegExp, any]> = [
  [/通用|高频|预设|preset/i, "bookmark"],
  [/深度|研究|分析/i, "search"],
  [/更新|升级/i, "sparkle"],
  [/✅|验收|核对/i, "check"],
];

function badgeIcon(name: string): HTMLElement {
  const hit = BADGE_ICONS.find(([re]) => re.test(name));
  return icon((hit ? hit[1] : "tag") as any);
}

export class Panel {
  readonly root: HTMLElement;
  private host: PanelHost;
  private query = "";
  private activeIndex = -1;
  private selection = new Set<string>();
  private lastPicked = -1;
  private searchInput: HTMLInputElement;
  private railEl: HTMLElement;
  private listEl: HTMLElement;
  private tagSelect: HTMLSelectElement;
  private footEl: HTMLElement;
  private bannerEl: HTMLElement;
  private titleEl: HTMLElement;
  private debounce: number | null = null;
  private dropLine: HTMLElement;
  private hoverCard: HTMLElement | null = null;
  private hoverTimer: number | null = null;
  private pressTimer: number | null = null;
  private dragCardId: string | null = null;
  private suppressClickUntil = 0;

  constructor(host: PanelHost) {
    this.host = host;
    this.searchInput = el("input", {
      class: "pbx-input pbx-search",
      attrs: { type: "search", placeholder: host.t("search.placeholder"), "aria-label": host.t("aria.search") },
      on: {
        input: () => {
          // 防抖 120ms（≤150ms 规范）
          if (this.debounce !== null) window.clearTimeout(this.debounce);
          this.debounce = window.setTimeout(() => {
            this.debounce = null;
            this.query = this.searchInput.value;
            this.activeIndex = -1;
            this.renderList();
            this.renderFoot();
          }, 120);
        },
      },
    });
    this.railEl = el("nav", { class: "pbx-rail", attrs: { "aria-label": host.t("panel.title") } });
    this.railEl.addEventListener("click", (ev) => {
      const btn = (ev.target as HTMLElement).closest<HTMLElement>("[data-cat-id], [data-rail-action]");
      if (!btn) return;
      ev.preventDefault();
      const action = btn.dataset.railAction;
      if (action === "add") return void this.addCategory();
      if (action === "deleted") return this.showDeleted();
      if (btn.dataset.catId) this.applyCategory(btn.dataset.catId);
    });
    this.dropLine = el("div", { class: "pbx-drop-line" });
    this.listEl = el("div", { class: "pbx-list", attrs: { role: "list" } });
    this.tagSelect = el("select", {
      class: "pbx-select pbx-select-tag",
      attrs: { "aria-label": host.t("tag.filterAria") },
      on: {
        change: () => {
          const v = this.tagSelect.value;
          this.host.ui.tagFilter = v.startsWith("t:") ? v.slice(2) : "";
          this.host.ui.badgeFilter = v.startsWith("b:") ? v.slice(2) : "";
          this.host.saveUI();
          this.render();
        },
      },
    });
    this.titleEl = el("span", { class: "pbx-title", text: host.t("panel.title") });
    this.footEl = el("div", { class: "pbx-footer" });
    this.bannerEl = el("div", {});
    this.root = this.build();
    this.render();
    // 能力：#17 面板拖拽缩放 → 临界宽度自动切紧凑（并记忆偏好）
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(() => this.syncCompact());
      ro.observe(this.root);
    }
  }

  private get compact(): boolean {
    return this.host.ui.layoutMode === "compact";
  }

  private syncCompact(): void {
    const width = this.root.getBoundingClientRect().width;
    if (!width) return;
    const next = width < 620 ? "compact" : "standard";
    if (this.host.ui.layoutMode !== next) {
      this.host.ui.layoutMode = next;
      this.host.saveUI();
      this.root.classList.toggle("pbx-compact", next === "compact");
      this.searchInput.placeholder = next === "compact" ? "" : this.host.t("search.placeholder");
    }
  }

  // ---------- 结构 ----------
  private build(): HTMLElement {
    const t = this.host.t;
    const header = el("div", { class: "pbx-panel-header" }, [
      this.titleEl,
      el("span", { class: "pbx-version", text: `v${PLUGIN_VERSION_STRING}` }),
      el("span", { class: "pbx-sub pbx-hide-compact", text: t("panel.subtitle") }),
      el("span", { class: "pbx-grow" }),
      el("button", {
        class: "pbx-btn pbx-btn-ghost",
        attrs: { type: "button", title: t("header.lang"), "aria-label": t("header.lang") },
        on: { click: () => this.toggleLocale() },
      }, [icon("globe"), el("span", { class: "pbx-btn-label", text: t("header.lang") })]),
      el("button", {
        class: "pbx-btn",
        attrs: { type: "button", title: t("header.import"), "aria-label": t("header.import") },
        on: { click: () => this.host.onImport() },
      }, [icon("upload"), el("span", { class: "pbx-btn-label", text: t("header.import") })]),
      el("button", {
        class: "pbx-btn",
        attrs: { type: "button", "aria-haspopup": "menu", title: t("header.export"), "aria-label": t("header.export") },
        dataset: { exportTrigger: "" },
        on: {
          click: (ev: MouseEvent) => {
            const anchor = ev.currentTarget as HTMLElement;
            openMenu(anchor, [
              { label: t("header.exportMd"), onSelect: () => this.host.onExport("md") },
              { label: t("header.exportJson"), onSelect: () => this.host.onExport("json") },
            ]);
          },
        },
      }, [icon("download"), el("span", { class: "pbx-btn-label", text: t("header.export") })]),
      el("button", {
        class: "pbx-btn pbx-btn-ghost",
        attrs: { type: "button", title: t("header.backup"), "aria-label": t("header.backup") },
        on: { click: () => this.host.onBackupView() },
      }, [icon("clock"), el("span", { class: "pbx-btn-label", text: t("header.backup") })]),
      iconButton("close", t("header.close"), () => this.host.onClose()),
    ]);

    const toolbar = el("div", { class: "pbx-toolbar" }, [
      icon("search"),
      this.searchInput,
      this.tagSelect,
    ]);

    const main = el("div", { class: "pbx-main" }, [this.listEl, this.footEl]);
    const body = el("div", { class: "pbx-body" }, [this.railEl, main]);
    const panel = el("div", {
      class: this.compact ? "pbx-panel pbx-compact" : "pbx-panel",
      attrs: { "data-promptbox-root": "" },
      on: { keydown: (ev: KeyboardEvent) => this.onKeydown(ev) },
    }, [header, this.bannerEl, toolbar, body]);

    // 拖拽落点：卡片排序 / 跨分类
    this.listEl.addEventListener("dragover", (ev) => this.onListDragOver(ev));
    this.listEl.addEventListener("drop", (ev) => this.onListDrop(ev));
    this.listEl.addEventListener("dragleave", (ev) => {
      if (ev.target === this.listEl) this.dropLine.remove();
    });
    return panel;
  }

  focusSearch(): void {
    this.searchInput.focus();
    this.searchInput.select();
  }

  // ---------- 渲染 ----------
  render(): void {
    // #16 紧凑模式：标题缩写、搜索框只留放大镜（不显示占位提示文字）
    this.titleEl.textContent = this.compact ? "Prompt" : this.host.t("panel.title");
    this.searchInput.placeholder = this.compact ? "" : this.host.t("search.placeholder");
    this.renderBanner();
    this.renderRail();
    this.renderChips();
    this.renderList();
    this.renderFoot();
    this.root.classList.toggle("pbx-compact", this.compact);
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
    const { ui, t } = this.host;
    const state = stateOf(this.host);
    this.railEl.replaceChildren();

    // #1：「全部」只出现一次，显示活跃卡片总数
    const allCount = categoryCount(state, ALL_VIEW);
    this.railEl.append(el("button", {
      class: "pbx-rail-item",
      attrs: { type: "button", "aria-current": String(ui.activeCategoryId === ALL_VIEW), "aria-label": t("aria.tab", { name: t("cat.all") }) },
      dataset: { catId: ALL_VIEW },
    }, [icon("folder"), el("span", { class: "pbx-rail-label", text: t("cat.all") }), el("span", { class: "pbx-count", text: String(allCount) })]));

    for (const cat of railCategories(state).filter((c) => c.builtin !== "all")) {
      this.railEl.append(this.railItem(cat));
    }
    this.railEl.append(el("div", { class: "pbx-menu-sep" }));
    this.railEl.append(el("button", {
      class: "pbx-rail-item",
      attrs: { type: "button", "aria-current": String(ui.activeCategoryId === DELETED_VIEW) },
      dataset: { railAction: "deleted" },
    }, [icon("clock"), el("span", { class: "pbx-rail-label", text: t("header.recentDeleted") }), el("span", { class: "pbx-count", text: String(recentlyDeleted(state).length) })]));

    this.railEl.append(el("div", { class: "pbx-menu-sep" }));
    this.railEl.append(el("button", {
      class: "pbx-rail-item pbx-rail-add",
      attrs: { type: "button" },
      dataset: { railAction: "add" },
    }, [icon("plus"), el("span", { class: "pbx-rail-label", text: t("cat.add") })]));
  }

  private applyCategory(id: string): void {
    this.host.ui.activeCategoryId = id;
    this.activeIndex = -1;
    this.selection.clear();
    this.host.saveUI();
    this.render();
  }

  private showDeleted(): void {
    this.host.ui.activeCategoryId = DELETED_VIEW;
    this.activeIndex = -1;
    this.selection.clear();
    this.host.saveUI();
    this.render();
  }

  private firstCategoryId(): string {
    const rail = railCategories(stateOf(this.host)).filter((c) => c.builtin !== "all");
    return rail[0]?.id || "cat_import";
  }

  private railItem(cat: Category): HTMLElement {
    const { ui } = this.host;
    const active = ui.activeCategoryId === cat.id;
    const node = el("button", {
      class: "pbx-rail-item",
      attrs: { type: "button", "aria-current": String(active), "aria-label": this.host.t("aria.tab", { name: cat.name }) },
      dataset: { catId: cat.id },
    }, [
      el("span", { class: "pbx-rail-label", text: this.host.locale === "en" && cat.nameEn ? cat.nameEn : cat.name }),
      el("span", { class: "pbx-count", text: String(categoryCount(stateOf(this.host), cat.id)) }),
    ]);
    // #3 导航右键：重命名 / 上移 / 下移 / 删除
    node.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      const t = this.host.t;
      const items = [
        { label: t("menu.new"), onSelect: () => void this.addCategory() },
        { separator: true, label: "", onSelect: () => {} },
        { label: t("menu.rename"), onSelect: () => void this.renameCategory(cat) },
        { label: t("menu.moveUp"), onSelect: () => this.shiftCategory(cat, -1) },
        { label: t("menu.moveDown"), onSelect: () => this.shiftCategory(cat, 1) },
      ] as any[];
      if (cat.builtin === "primary") {
        items.push({ separator: true, label: "", onSelect: () => {} });
        items.push({ label: t("menu.delete"), danger: true, onSelect: () => void this.deleteCategory(cat) });
      }
      openMenu(node, items);
    });
    // #7 跨分类拖拽目标高亮
    node.addEventListener("dragover", (ev) => {
      if (!this.dragCardId || cat.builtin === "all") return;
      ev.preventDefault();
      node.classList.add("pbx-drop-tab");
    });
    node.addEventListener("dragleave", () => node.classList.remove("pbx-drop-tab"));
    node.addEventListener("drop", (ev) => {
      node.classList.remove("pbx-drop-tab");
      if (!this.dragCardId || cat.builtin === "all") return;
      ev.preventDefault();
      const id = this.dragCardId;
      this.dragCardId = null;
      this.host.store.moveCard(id, cat.id);
      this.setManualSort(cat.id);
      this.render();
    });
    return node;
  }

  private renderChips(): void {
    const { ui, t } = this.host;
    const state = stateOf(this.host);
    const current = ui.tagFilter ? `t:${ui.tagFilter}` : ui.badgeFilter ? `b:${ui.badgeFilter}` : "";
    const children: HTMLElement[] = [el("option", { attrs: { value: "" }, text: t("tag.all") })];
    // #4 三级：分类 optgroup → 预置小类 badge → 用户 tag（全局去重）
    for (const group of tagTaxonomy(state)) {
      const optgroup = el("optgroup", { attrs: { label: group.label } });
      for (const badge of group.badges) {
        optgroup.append(el("option", { attrs: { value: `b:${badge}` }, text: `${t("tag.badgeGroup")}：${badge}` }));
      }
      for (const tag of group.tags) {
        optgroup.append(el("option", { attrs: { value: `t:${tag}` }, text: `　${tag}` }));
      }
      children.push(optgroup);
    }
    this.tagSelect.replaceChildren(...children);
    this.tagSelect.value = current;
  }

  private sortMode(categoryId: string): SortMode {
    if (categoryId === DELETED_VIEW) return "manual";
    return this.host.ui.sortByCategory?.[categoryId] || "usage";
  }

  private setManualSort(categoryId: string): void {
    this.host.ui.sortByCategory = { ...(this.host.ui.sortByCategory || {}), [categoryId]: "manual" };
    this.host.saveUI();
  }

  private currentCards(): Card[] {
    const { ui } = this.host;
    if (ui.activeCategoryId === DELETED_VIEW) return [];
    return visibleCards(
      stateOf(this.host),
      { categoryId: ui.activeCategoryId, query: this.query, tag: ui.tagFilter, badge: ui.badgeFilter },
      this.sortMode(ui.activeCategoryId),
    );
  }

  private renderList(): void {
    const { ui, t } = this.host;
    this.listEl.replaceChildren();
    if (ui.activeCategoryId === DELETED_VIEW) return this.renderDeleted();
    const cards = this.currentCards();
    if (this.activeIndex >= cards.length) this.activeIndex = cards.length - 1;

    if (!cards.length) {
      this.listEl.append(el("div", { class: "pbx-empty" }, [
        el("div", { class: "pbx-empty-title", text: this.query || ui.tagFilter || ui.badgeFilter ? t("card.empty.search") : t("card.empty.title") }),
        el("div", { text: this.query || ui.tagFilter || ui.badgeFilter ? "" : t("card.empty.desc") }),
        el("div", { class: "pbx-row", attrs: { style: "justify-content:center;margin-top:12px" } }, [
          el("button", { class: "pbx-btn pbx-btn-primary", attrs: { type: "button" }, on: { click: () => this.host.onEdit(null) } }, [icon("plus"), el("span", { text: t("menu.new") })]),
        ]),
      ]));
      return;
    }
    cards.forEach((card, index) => this.listEl.append(this.cardRow(card, index)));
  }

  private isFavorited(card: Card): boolean {
    return stateOf(this.host).cards.some((c) => !c.deletedAt && c.sourceCardId === card.id && c.categoryId === "cat_quick");
  }

  private cardRow(card: Card, index: number): HTMLElement {
    const { t } = this.host;
    const raw = String(card.prompt || "").trim();
    const isLong = raw.length > 120 || raw.split("\n").length > 3 || markdownBlocks(raw).length > 2;
    const selected = this.selection.has(card.id);

    // 正文：折叠两行 → 展开；内容按 Markdown 分段
    const previewWrap = el("div", { class: "pbx-card-preview", attrs: { "data-expanded": "false" } }, [markdownNode(raw || t("card.summary.placeholder"), this.query)]);
    const toggle = isLong ? el("button", {
      class: "pbx-link", attrs: { type: "button", "aria-expanded": "false" }, text: t("card.expand"),
      on: {
        click: (ev: MouseEvent) => {
          ev.stopPropagation();
          ev.preventDefault();
          const btn = ev.currentTarget as HTMLButtonElement;
          const expanded = previewWrap.dataset.expanded === "true";
          previewWrap.dataset.expanded = String(!expanded);
          btn.textContent = expanded ? t("card.expand") : t("card.collapse");
          btn.setAttribute("aria-expanded", String(!expanded));
        },
      },
    }) : null;

    // #2 徽标独立成行：小字号 + 图标 + 文字
    const badges = el("div", { class: "pbx-badges" });
    if (card.presetId) badges.append(this.badge(t("badge.preset"), "bookmark"));
    if (card.presetHasUpdate) badges.append(this.badge(t("badge.update"), "sparkle", true));
    for (const tag of (card.tags || []).slice(0, 4)) badges.append(this.badge(tag, "tag", false, () => this.filterByTag(tag)));
    if (!badges.childElementCount) badges.remove();

    const titleRow = el("div", { class: "pbx-card-title" }, [
      el("span", { class: "pbx-card-name" }, [highlight(card.title, this.query)]),
      card.presetHasUpdate ? el("span", { class: "pbx-dot", attrs: { title: t("badge.update") } }) : null,
    ]);
    titleRow.addEventListener("contextmenu", (ev) => { ev.preventDefault(); this.openCardMenu(titleRow, card); });
    previewWrap.addEventListener("contextmenu", (ev) => { ev.preventDefault(); this.openCardMenu(previewWrap, card); });

    const row = el("div", {
      class: `pbx-card${selected ? " is-selected" : ""}${this.isFavorited(card) ? " is-fav" : ""}`,
      attrs: {
        role: "button",
        tabindex: "0",
        "aria-current": String(index === this.activeIndex),
        "data-active": String(index === this.activeIndex),
        "aria-label": t("aria.card", { title: card.title }),
        "aria-pressed": String(selected),
        draggable: "false",
      },
      dataset: { cardId: card.id },
      on: {
        click: (ev: MouseEvent) => this.onCardClick(ev, card, index),
        dblclick: (ev: MouseEvent) => { ev.preventDefault(); this.host.onEdit(card); },
        focus: () => this.select(index, false),
        contextmenu: (ev: MouseEvent) => { ev.preventDefault(); this.openCardMenu(row, card); },
      },
    }, [
      el("div", { class: "pbx-card-main" }, [titleRow, badges, previewWrap, toggle]),
      el("div", { class: "pbx-card-actions" }, [
        iconButton(this.isFavorited(card) ? "starFilled" : "star", t("aria.favorite"), (ev) => {
          ev.stopPropagation();
          this.toggleFavorite(card);
        }),
        iconButton("more", t("aria.menu"), (ev) => {
          ev.stopPropagation();
          this.openCardMenu(ev.currentTarget as HTMLElement, card);
        }),
      ]),
    ]);
    // #5 hover 预览 + #7 长按拖拽
    if (raw) this.bindHoverPreview(row, card);
    this.bindLongPressDrag(row, card);
    return row;
  }

  private badge(text: string, iconName: any, strong = false, onClick?: () => void): HTMLElement {
    const node = el("span", {
      class: `pbx-badge${strong ? " pbx-badge-new" : ""}`,
      attrs: onClick ? { role: "button", tabindex: "0", title: this.host.t("menu.filterTag") } : {},
    }, [badgeIcon(text), el("span", { text })]);
    if (onClick) {
      node.addEventListener("click", (ev) => { ev.stopPropagation(); onClick(); });
      node.addEventListener("keydown", (ev: KeyboardEvent) => {
        if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); onClick(); }
      });
    }
    return node;
  }

  private filterByTag(tag: string): void {
    this.host.ui.tagFilter = tag;
    this.host.ui.badgeFilter = "";
    this.host.saveUI();
    this.render();
  }

  private bindHoverPreview(row: HTMLElement, card: Card): void {
    const show = (ev: MouseEvent) => {
      if (this.hoverTimer !== null) window.clearTimeout(this.hoverTimer);
      const x = ev.clientX;
      const y = ev.clientY;
      this.hoverTimer = window.setTimeout(() => {
        this.hideHoverPreview();
        const box = el("div", { class: "pbx-hover-preview", attrs: { "data-promptbox-root": "", role: "tooltip" } }, [
          el("div", { class: "pbx-hover-title", text: card.title }),
          markdownNode(String(card.prompt || "")),
        ]);
        box.style.left = `${Math.min(x + 14, window.innerWidth - 340)}px`;
        box.style.top = `${Math.min(y + 14, window.innerHeight - 120)}px`;
        document.body.append(box);
        this.hoverCard = box;
      }, 350);
    };
    row.addEventListener("mouseenter", show);
    row.addEventListener("mousemove", (ev) => {
      if (this.hoverCard) {
        this.hoverCard.style.left = `${Math.min((ev as MouseEvent).clientX + 14, window.innerWidth - 340)}px`;
        this.hoverCard.style.top = `${Math.min((ev as MouseEvent).clientY + 14, window.innerHeight - 120)}px`;
      }
    });
    const hide = () => {
      if (this.hoverTimer !== null) { window.clearTimeout(this.hoverTimer); this.hoverTimer = null; }
      this.hideHoverPreview();
    };
    row.addEventListener("mouseleave", hide);
    row.addEventListener("blur", hide);
  }

  private hideHoverPreview(): void {
    this.hoverCard?.remove();
    this.hoverCard = null;
  }

  private bindLongPressDrag(row: HTMLElement, card: Card): void {
    row.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      if (this.selection.size) return; // 多选态禁用拖拽
      if ((ev.target as HTMLElement).closest("button, .pbx-badge, .pbx-link")) return;
      if (this.pressTimer !== null) window.clearTimeout(this.pressTimer);
      this.pressTimer = window.setTimeout(() => {
        this.pressTimer = null;
        row.setAttribute("draggable", "true");
        row.classList.add("is-dragging");
        this.dragCardId = card.id;
        this.host.toast(this.host.t("drag.hint"));
      }, 320);
    });
    const clear = () => {
      if (this.pressTimer !== null) { window.clearTimeout(this.pressTimer); this.pressTimer = null; }
    };
    row.addEventListener("pointerup", clear);
    row.addEventListener("pointerleave", clear);
    row.addEventListener("pointercancel", clear);
    row.addEventListener("dragstart", (ev) => {
      this.dragCardId = card.id;
      this.suppressClickUntil = Date.now() + 400; // 拖拽结束后的 click 不再触发填入
      row.classList.add("is-dragging");
      try { (ev as DragEvent).dataTransfer?.setData("text/plain", card.id); } catch { /* 忽略 */ }
      (ev as DragEvent).dataTransfer!.effectAllowed = "move";
    });
    row.addEventListener("dragend", () => {
      row.removeAttribute("draggable");
      row.classList.remove("is-dragging");
      this.dragCardId = null;
      this.dropLine.remove();
      this.listEl.querySelectorAll(".pbx-drop-tab").forEach((n) => n.classList.remove("pbx-drop-tab"));
    });
  }

  private onListDragOver(ev: DragEvent): void {
    if (!this.dragCardId) return;
    ev.preventDefault();
    const rows = Array.from(this.listEl.querySelectorAll<HTMLElement>(".pbx-card:not(.is-dragging)"));
    let placed = false;
    for (const row of rows) {
      const rect = row.getBoundingClientRect();
      if (ev.clientY < rect.top + rect.height / 2) {
        this.listEl.insertBefore(this.dropLine, row);
        placed = true;
        break;
      }
    }
    if (!placed) this.listEl.append(this.dropLine);
  }

  private onListDrop(ev: DragEvent): void {
    if (!this.dragCardId) return;
    ev.preventDefault();
    const id = this.dragCardId;
    this.dragCardId = null;
    const catId = this.host.ui.activeCategoryId;
    if (catId === DELETED_VIEW) return;
    const cards = this.currentCards().filter((c) => c.id !== id);
    // 依据插入线位置推导目标索引
    const next = this.dropLine.nextElementSibling as HTMLElement | null;
    let index = cards.length;
    if (next?.dataset.cardId) {
      const at = cards.findIndex((c) => c.id === next.dataset.cardId);
      if (at >= 0) index = at;
    }
    const card = stateOf(this.host).cards.find((c) => c.id === id);
    if (card && card.categoryId !== catId) this.host.store.moveCard(id, catId);
    const ids = cards.map((c) => c.id);
    ids.splice(index, 0, id);
    this.host.store.reorderCards(ids);
    this.setManualSort(catId);
    this.dropLine.remove();
    this.render();
  }

  private onCardClick(ev: MouseEvent, card: Card, index: number): void {
    if (Date.now() < this.suppressClickUntil) return; // 刚拖拽完，忽略误触
    // #3 徽标点击不触发填入（徽标自己有 stopPropagation，这里兜底）
    if ((ev.target as HTMLElement).closest(".pbx-badge")) return;
    if (ev.metaKey || ev.ctrlKey) {
      ev.preventDefault();
      if (this.selection.has(card.id)) this.selection.delete(card.id);
      else this.selection.add(card.id);
      this.lastPicked = index;
      this.renderList();
      this.renderFoot();
      return;
    }
    if (ev.shiftKey && this.lastPicked >= 0) {
      ev.preventDefault();
      const cards = this.currentCards();
      const [a, b] = [this.lastPicked, index].sort((x, y) => x - y);
      for (let i = a; i <= b; i++) if (cards[i]) this.selection.add(cards[i].id);
      this.renderList();
      this.renderFoot();
      return;
    }
    this.selection.clear();
    this.select(index, true);
  }

  private renderDeleted(): void {
    const { t } = this.host;
    const state = stateOf(this.host);
    const items = recentlyDeleted(state);
    if (!items.length) {
      this.listEl.append(el("div", { class: "pbx-empty" }, [el("div", { class: "pbx-empty-title", text: t("recentDeleted.empty") })]));
      return;
    }
    for (const card of items) {
      const cat = state.categories.find((c) => c.id === card.categoryId);
      const origin = cat ? cat.name : t("recentDeleted.noOrigin");
      this.listEl.append(el("div", { class: "pbx-card", attrs: { role: "listitem" } }, [
        el("div", { class: "pbx-card-main" }, [
          el("div", { class: "pbx-card-title" }, [el("span", { class: "pbx-card-name", text: card.title })]),
          el("div", { class: "pbx-badges" }, [this.badge(origin, "folder")]),
          el("div", { class: "pbx-card-preview" }, [
            el("span", { text: t("recentDeleted.deletedAt", { time: formatTime(card.deletedAt || 0, this.host.locale) }) }),
          ]),
        ]),
        el("div", { class: "pbx-card-actions", attrs: { style: "opacity:1" } }, [
          el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("recentDeleted.restore"), on: { click: () => this.restore(card) } }),
          iconButton("trash", t("recentDeleted.purge"), () => this.purge(card)),
        ]),
      ]));
    }
  }

  private renderFoot(): void {
    const { t } = this.host;
    if (this.selection.size) {
      const ids = [...this.selection];
      this.footEl.replaceChildren(
        el("span", { class: "pbx-sub", text: t("batch.selected", { count: ids.length }) }),
        el("span", { class: "pbx-grow" }),
        el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("batch.move"), on: { click: () => this.batchMove(ids) } }),
        el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("batch.tag"), on: { click: () => void this.batchTag(ids) } }),
        el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("batch.export"), on: { click: () => this.batchExport(ids) } }),
        el("button", {
          class: "pbx-btn", attrs: { type: "button" }, text: t("batch.delete"),
          on: { click: async () => {
            const yes = await confirmDialog(t("batch.delete"), t("batch.deleteConfirm", { count: ids.length }), t("batch.delete"), t("edit.cancel"));
            if (!yes) return;
            this.host.store.batchDelete(ids);
            this.selection.clear();
            this.render();
          } },
        }),
        el("button", { class: "pbx-btn pbx-btn-ghost", attrs: { type: "button" }, text: t("batch.clear"), on: { click: () => { this.selection.clear(); this.renderList(); this.renderFoot(); } } }),
      );
      return;
    }
    const count = this.host.ui.activeCategoryId === DELETED_VIEW
      ? recentlyDeleted(stateOf(this.host)).length
      : this.currentCards().length;
    this.footEl.replaceChildren(
      el("span", { class: "pbx-sub", text: t("count.total", { count }) }),
      el("span", { class: "pbx-grow" }),
      el("button", {
        class: "pbx-btn pbx-btn-ghost pbx-hide-compact",
        attrs: { type: "button", title: t("sort.title"), "aria-label": t("sort.title") },
        on: { click: (ev: MouseEvent) => this.openSortMenu(ev.currentTarget as HTMLElement) },
      }, [icon("sort"), el("span", { class: "pbx-btn-label", text: this.sortMode(this.host.ui.activeCategoryId) === "manual" ? t("sort.manual") : t("sort.usage") })]),
      el("button", {
        class: "pbx-btn",
        attrs: { type: "button", title: t("header.import"), "aria-label": t("header.import") },
        on: { click: () => this.host.onImport() },
      }, [icon("upload"), el("span", { class: "pbx-btn-label", text: t("header.import") })]),
      el("button", {
        class: "pbx-btn",
        attrs: { type: "button", title: t("header.export"), "aria-label": t("header.export"), "aria-haspopup": "menu" },
        on: {
          click: (ev: MouseEvent) => openMenu(ev.currentTarget as HTMLElement, [
            { label: t("header.exportMd"), onSelect: () => this.host.onExport("md") },
            { label: t("header.exportJson"), onSelect: () => this.host.onExport("json") },
          ]),
        },
      }, [icon("download"), el("span", { class: "pbx-btn-label", text: t("header.export") })]),
      el("button", {
        class: "pbx-btn",
        attrs: { type: "button", title: t("footer.insert"), "aria-label": t("footer.insert") },
        on: { click: () => this.insertActive() },
      }, [icon("arrowDown"), el("span", { class: "pbx-btn-label", text: t("footer.insert") })]),
      el("button", {
        class: "pbx-btn pbx-btn-primary",
        attrs: { type: "button", title: t("menu.new"), "aria-label": t("menu.new") },
        on: { click: () => this.host.onEdit(null) },
      }, [icon("plus"), el("span", { class: "pbx-btn-label", text: t("menu.new") })]),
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

  private insertActive(): void {
    const cards = this.currentCards();
    const card = cards[this.activeIndex >= 0 ? this.activeIndex : 0];
    if (!card) return;
    this.host.onInsert(card);
  }

  private openSortMenu(anchor: HTMLElement): void {
    const t = this.host.t;
    const catId = this.host.ui.activeCategoryId;
    openMenu(anchor, [
      { label: t("sort.usage"), onSelect: () => { this.host.ui.sortByCategory = { ...(this.host.ui.sortByCategory || {}), [catId]: "usage" }; this.host.saveUI(); this.render(); } },
      { label: t("sort.manual"), onSelect: () => { this.setManualSort(catId); this.render(); } },
    ]);
  }

  // ---------- 批量 ----------
  private batchMove(ids: string[]): void {
    const t = this.host.t;
    const targets = railCategories(stateOf(this.host)).filter((c) => c.builtin !== "all");
    const select = el("select", { class: "pbx-select" }, targets.map((cat) =>
      el("option", { text: cat.name, attrs: { value: cat.id } })));
    const overlay = openOverlay({ label: t("batch.move"), onClose: () => {} });
    overlay.content(el("div", { class: "pbx-dialog", attrs: { "data-promptbox-root": "" } }, [
      el("div", { class: "pbx-dialog-head", text: t("batch.move") }),
      el("div", { class: "pbx-dialog-body" }, [select]),
      el("div", { class: "pbx-dialog-foot" }, [
        el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("edit.cancel"), on: { click: () => overlay.close() } }),
        el("button", {
          class: "pbx-btn pbx-btn-primary", attrs: { type: "button" }, text: t("edit.save"),
          on: { click: () => { this.host.store.batchMove(ids, select.value); overlay.close(); this.selection.clear(); this.render(); } },
        }),
      ]),
    ]));
  }

  private async batchTag(ids: string[]): Promise<void> {
    const t = this.host.t;
    const value = await promptDialog(t("batch.tag"), t("batch.tagPrompt"), "", t("edit.save"), t("edit.cancel"));
    if (!value) return;
    const tags = value.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
    if (!tags.length) return;
    this.host.store.batchTag(ids, tags);
    this.selection.clear();
    this.render();
  }

  private batchExport(ids: string[]): void {
    const cards = stateOf(this.host).cards.filter((c) => ids.includes(c.id));
    if (this.host.onExportCards) this.host.onExportCards(cards, "md");
    else this.host.toast(this.host.t("toast.exported"));
  }

  // ---------- 交互 ----------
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
    if (ev.key === "Escape") { this.hideHoverPreview(); this.selection.clear(); this.renderList(); this.renderFoot(); return; }
    if ((ev.key === "Enter" || ev.key === " ") && this.activeIndex >= 0) {
      const cards = this.currentCards();
      if (cards[this.activeIndex]) {
        ev.preventDefault();
        this.host.onInsert(cards[this.activeIndex]);
      }
    }
  }

  private toggleFavorite(card: Card): void {
    try {
      if (this.isFavorited(card)) this.host.store.unfavoriteCard(card.id);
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
      { label: t("menu.new"), onSelect: () => this.host.onEdit(null) },
      { separator: true, label: "", onSelect: () => {} },
      { label: t("menu.edit"), onSelect: () => this.host.onEdit(card) },
      { label: t("menu.duplicate"), onSelect: () => { this.host.store.duplicateCard(card.id); this.render(); } },
      { label: t("menu.copy"), onSelect: () => { void this.copyPrompt(card); } },
      { label: this.isFavorited(card) ? t("menu.unfavorite") : t("menu.favorite"), onSelect: () => this.toggleFavorite(card) },
      { label: t("menu.move"), onSelect: () => this.moveCard(card) },
      { label: t("menu.sortManual"), onSelect: () => { this.setManualSort(card.categoryId); this.render(); } },
      { separator: true, label: "", onSelect: () => {} },
      {
        label: t("menu.delete"), danger: true,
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

  private async copyPrompt(card: Card): Promise<void> {
    try {
      await navigator.clipboard.writeText(card.prompt || "");
      this.host.toast(this.host.t("toast.copied"));
    } catch {
      this.host.toast(this.host.t("toast.copyFail"));
    }
  }

  private moveCard(card: Card): void {
    const t = this.host.t;
    const targets = railCategories(stateOf(this.host)).filter((c) => c.builtin !== "all" && c.id !== card.categoryId);
    const select = el("select", { class: "pbx-select" }, targets.map((cat) =>
      el("option", { text: cat.name, attrs: { value: cat.id } })));
    const overlay = openOverlay({ label: t("menu.move"), onClose: () => {} });
    overlay.content(el("div", { class: "pbx-dialog", attrs: { "data-promptbox-root": "" } }, [
      el("div", { class: "pbx-dialog-head", text: `${t("menu.move")} · ${card.title}` }),
      el("div", { class: "pbx-dialog-body" }, [select]),
      el("div", { class: "pbx-dialog-foot" }, [
        el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("edit.cancel"), on: { click: () => overlay.close() } }),
        el("button", {
          class: "pbx-btn pbx-btn-primary", attrs: { type: "button" }, text: t("edit.save"),
          on: { click: () => { this.host.store.moveCard(card.id, select.value); overlay.close(); this.render(); } },
        }),
      ]),
    ]));
  }

  // #8：window.prompt 在宿主 webview 里常被禁用 → 自建输入弹窗
  private async addCategory(): Promise<void> {
    const t = this.host.t;
    const name = await promptDialog(t("cat.add.title"), t("edit.field.title"), "", t("edit.save"), t("edit.cancel"));
    if (!name) return;
    try {
      const cat = this.host.store.addCategory(name);
      this.applyCategory(cat.id);
    } catch (error) {
      const msg = String((error as Error).message || error);
      this.host.toast(msg === "DUP_NAME" ? t("toast.dupName") : msg === "EMPTY_NAME" ? t("toast.emptyName") : msg);
    }
  }

  private async renameCategory(cat: Category): Promise<void> {
    const t = this.host.t;
    const name = await promptDialog(t("menu.rename"), t("edit.field.title"), cat.name, t("edit.save"), t("edit.cancel"));
    if (!name) return;
    try {
      this.host.store.renameCategory(cat.id, name);
      this.render();
    } catch (error) {
      this.host.toast(String((error as Error).message || error));
    }
  }

  private shiftCategory(cat: Category, delta: number): void {
    const list = railCategories(stateOf(this.host)).filter((c) => c.builtin !== "all" && c.builtin !== "import");
    const index = list.findIndex((c) => c.id === cat.id);
    const target = list[index + delta];
    if (!target) return;
    // 只交换 order，保持其它字段不动
    const a = stateOf(this.host).categories.find((c) => c.id === cat.id);
    const b = stateOf(this.host).categories.find((c) => c.id === target.id);
    if (!a || !b) return;
    const tmp = a.order;
    a.order = b.order;
    b.order = tmp;
    this.host.store.save();
    this.render();
  }

  private async deleteCategory(cat: Category): Promise<void> {
    const t = this.host.t;
    const count = categoryCount(stateOf(this.host), cat.id);
    const yes = await confirmDialog(t("cat.delete"), t("cat.delete.confirm", { name: cat.name, count }), t("cat.delete"), t("edit.cancel"));
    if (!yes) return;
    try {
      this.host.store.removePresetCategory(cat.id);
      this.host.ui.activeCategoryId = ALL_VIEW;
      this.host.saveUI();
      this.render();
    } catch (error) {
      this.host.toast(String((error as Error).message || error));
    }
  }

  private restore(card: Card): void {
    const t = this.host.t;
    const state = stateOf(this.host);
    const existed = state.categories.some((c) => c.id === card.categoryId);
    let recreated = false;
    // #21：原分类不存在 → 重建同名分类（名称取自卡片 tags 兜底）后恢复
    if (!existed && card.categoryId !== "cat_import") {
      const guessed = (card.tags || []).find((tag) => tag && tag.length <= 12);
      try {
        const cat = this.host.store.addCategory(guessed || t("recentDeleted.rebuilt"));
        card.categoryId = cat.id;
        recreated = true;
      } catch {
        card.categoryId = "cat_import";
      }
    }
    this.host.store.restoreCard(card.id);
    const catName = state.categories.find((c) => c.id === card.categoryId)?.name || t("recentDeleted.rebuilt");
    this.host.toast(recreated ? t("toast.restoredRebuilt") : t("toast.restored", { name: catName }));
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
    this.host.onReload();
  }
}

// ---------- #12 输入区快捷卡片条（与主面板共用同一份数据/卡片结构，仅 compact） ----------
export function compactCard(host: PanelHost, card: Card, onInsert: (card: Card) => void): HTMLElement {
  const node = el("button", {
    class: "pbx-compact-card",
    attrs: { type: "button", title: card.title, "aria-label": host.t("aria.card", { title: card.title }) },
    on: { click: (ev: MouseEvent) => { ev.preventDefault(); onInsert(card); } },
  }, [
    el("span", { class: "pbx-compact-title", text: card.title }),
    el("span", { class: "pbx-compact-sub", text: previewText(card.prompt, 60) }),
  ]);
  node.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    openMenu(node, [
      { label: host.t("menu.edit"), onSelect: () => host.onEdit(card) },
      { label: host.t("menu.copy"), onSelect: () => { void navigator.clipboard?.writeText(card.prompt || ""); } },
    ]);
  });
  return node;
}

export function quickStrip(host: PanelHost, onInsert: (card: Card) => void): HTMLElement {
  const state = stateOf(host);
  const catId = host.ui.activeCategoryId && host.ui.activeCategoryId !== DELETED_VIEW ? host.ui.activeCategoryId : ALL_VIEW;
  const cards = visibleCards(state, { categoryId: catId, query: "", tag: "", badge: "" }, "usage").slice(0, 24);
  const strip = el("div", { class: "pbx-quickstrip", attrs: { "data-promptbox-root": "", role: "list" } });
  if (!cards.length) return strip;
  for (const card of cards) strip.append(compactCard(host, card, onInsert));
  return strip;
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
  const polishLabel = el("span", { text: t("polish.button") });
  const polishBtn = el("button", { class: "pbx-btn", attrs: { type: "button", title: t("polish.button.title") } }, [icon("sparkle"), polishLabel]);

  polishBtn.addEventListener("click", async () => {
    polishBtn.disabled = true;
    polishLabel.textContent = t("polish.running");
    try {
      const result = await host.polish(promptArea.value);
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
      polishLabel.textContent = t("polish.button");
    }
  });

  const saveBtn = el("button", { class: "pbx-btn pbx-btn-primary", attrs: { type: "button" }, text: t("edit.save") });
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
        const updated = host.store.updateCard(options.card.id, { title, prompt: promptArea.value, tags, categoryId });
        if (!updated) { errorLine.textContent = t("edit.title.required"); return; }
        host.onSaved(updated);
      } else {
        host.onSaved(host.store.addCard({ title, prompt: promptArea.value, tags, categoryId }));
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

  overlay.content(el("div", { class: "pbx-dialog", attrs: { "data-promptbox-root": "" } }, [
    el("div", { class: "pbx-dialog-head", text: t(options.titleKey) }),
    body,
    el("div", { class: "pbx-dialog-foot" }, [
      el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("edit.cancel"), on: { click: () => overlay.close() } }),
      saveBtn,
    ]),
  ]));
  setTimeout(() => titleInput.focus(), 0);
}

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

// ---------- 备份查看：月度本地快照列表 ----------
export interface BackupDialogHost {
  t: Translate;
  locale: Locale;
  list(): Snapshot[];
  onBackupNow(): void;
  onExportSnapshot(id: string, kind: "md" | "json"): void;
  onDeleteSnapshot(id: string): void;
  onClosed(): void;
}

export function openBackupDialog(host: BackupDialogHost): void {
  const t = host.t;
  const overlay = openOverlay({ label: t("backup.title"), onClose: host.onClosed });
  const listEl = el("div", { class: "pbx-backup-list" });
  const sizeText = (snap: Snapshot) =>
    t("backup.snapshotSize", {
      md: Math.max(1, Math.round(snap.md.length / 1024)),
      json: Math.max(1, Math.round(snap.json.length / 1024)),
    });

  const render = () => {
    const items = host.list();
    listEl.replaceChildren();
    if (!items.length) {
      listEl.append(el("div", { class: "pbx-empty" }, [
        el("div", { class: "pbx-empty-title", text: t("backup.snapshots.empty") }),
        el("div", { text: t("backup.snapshotMonthly") }),
      ]));
      return;
    }
    for (const snap of items) {
      listEl.append(el("div", { class: "pbx-backup-item" }, [
        el("div", { class: "pbx-card-main" }, [
          el("div", { class: "pbx-card-title" }, [el("span", { text: formatTime(snap.at, host.locale) })]),
          el("div", { class: "pbx-card-preview" }, [el("span", { text: sizeText(snap) })]),
        ]),
        el("div", { class: "pbx-card-actions", attrs: { style: "opacity:1" } }, [
          el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("backup.exportMd"), on: { click: () => host.onExportSnapshot(snap.id, "md") } }),
          el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("backup.exportJson"), on: { click: () => host.onExportSnapshot(snap.id, "json") } }),
          iconButton("trash", t("backup.deleteSnapshot"), () => { host.onDeleteSnapshot(snap.id); render(); }),
        ]),
      ]));
    }
  };
  render();

  overlay.content(el("div", { class: "pbx-dialog", attrs: { "data-promptbox-root": "" } }, [
    el("div", { class: "pbx-dialog-head", text: t("backup.title") }),
    el("div", { class: "pbx-dialog-body" }, [
      el("p", { class: "pbx-sub", text: t("backup.snapshotMonthly") }),
      listEl,
    ]),
    el("div", { class: "pbx-dialog-foot" }, [
      el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("backup.now"), on: { click: () => { host.onBackupNow(); render(); } } }),
      el("button", { class: "pbx-btn pbx-btn-primary", attrs: { type: "button" }, text: t("header.close"), on: { click: () => overlay.close() } }),
    ]),
  ]));
}

export type { SortMode };
