// app.ts — 客户端控制器：装配数据层、挂载入口、打开面板、导入导出、AI 润色
// 生命周期：apply(ctx) 时 mount()，卸载时由 ctx.effect 调用 disposer 撤销全部监听与 DOM。
import { bootstrapState, bootstrapUI, PLUGIN_VERSION } from "../core/bootstrap.ts";
import type { Card, UIPrefs } from "../core/types.ts";
import { KEYS, type Store } from "../core/store.ts";
import { exportJson, exportMarkdown, mdFilename, parseJson, parseMarkdown, sanitizeTagColors } from "../core/transfer.ts";
import { defaultBackupRecord, loadBackupRecord, markBackupReminded, needsBackupReminder, pushSearchHistory, recordExport, saveUI, setDraftConflictPolicy, draftConflictActive } from "../core/prefs.ts";
import { hasSnapshotForMonth, loadSnapshots, removeSnapshot, saveSnapshot } from "../core/backups.ts";
import { PLUGIN_VERSION_STRING, compareVersions } from "../core/version.ts";
import { POLISH_MAX_INPUT, POLISH_PATH, polishLocally } from "../core/polish.ts";
import { MAIL_CONFIG_PATH, MAIL_PATH, isEmail, type SmtpSettings } from "../core/mail.ts";
import { createI18n, type Locale, type Translate } from "./i18n.ts";
import { resolveLocale } from "./logic.ts";
import { CSS, STYLE_ID } from "./styles.ts";
import {
  ENTRY_MARK, SAVE_MARK, composerIsEmpty, findComposer, findComposerGroup, findCopyButton, insertIntoComposer, readMessageText, type Composer,
} from "./dom.ts";
import { Panel, ALL_VIEW, DELETED_VIEW, openBackupDialog, openEditorDialog, quickStrip, type PanelHost } from "./views.ts";
import { confirmDialog, el, icon, openOverlay, toast, type ToastOptions } from "./ui.ts";

const ENTRY_ID = "promptbox-entry";
const MAX_FILE_BYTES = 4 * 1024 * 1024;
// 新版本提示：GitHub 发布页只读，失败静默；结果缓存 6 小时避免每次开面板都请求
const UPDATE_API = "https://api.github.com/repos/Mougic/dsh-promptbox/releases/latest";
const UPDATE_KEY = "dsh.prompt-Box.update.v1";
const UPDATE_TTL = 6 * 60 * 60 * 1000;

interface Mount {
  dispose(): void;
}

export class App {
  private ctx: any;
  private doc: Document;
  private store: Store;
  private ui: UIPrefs;
  private locale: Locale;
  private t: Translate;
  private entry: HTMLButtonElement | null = null;
  private panel: { overlay: ReturnType<typeof openOverlay>; view: Panel } | null = null;
  private observer: MutationObserver | null = null;
  private throttle: number | null = null;
  private disposers: (() => void)[] = [];
  private stripEl: HTMLElement | null = null;
  private readonly storage: Storage;

  constructor(ctx: any) {
    this.ctx = ctx;
    this.doc = document;
    this.storage = localStorage;
    this.store = bootstrapState(this.storage, { pluginVersion: PLUGIN_VERSION });
    this.ui = bootstrapUI(this.storage);
    this.locale = resolveLocale(this.ui.locale, this.doc.documentElement?.lang, navigator.language);
    this.t = createI18n(this.locale);
    this.store.watchExternalChanges(() => {
      this.panel?.view.render();
    });
  }

  mount(): Mount {
    this.injectStyles();
    this.ensureEntry();
    this.startObserver();
    this.watchComposer();
    this.afterBoot();
    return { dispose: () => this.dispose() };
  }

  private dispose(): void {
    this.observer?.disconnect();
    this.observer = null;
    this.hideQuickStrip();
    if (this.throttle !== null) window.clearTimeout(this.throttle);
    this.panel?.overlay.close();
    this.panel = null;
    this.entry?.remove();
    this.entry = null;
    for (const off of this.disposers.splice(0)) {
      try {
        off();
      } catch {
        /* 清理期错误不应影响宿主 */
      }
    }
    this.doc.getElementById(STYLE_ID)?.remove();
    this.doc.querySelectorAll(`[${SAVE_MARK}], .pbx-toasts`).forEach((n) => n.remove());
  }

  // ---------- 启动提示（存储满 / 迁移失败 / 备份提醒 / 容量预警） ----------
  private afterBoot(): void {
    if (this.store.storageFull) toast(this.t("toast.storageFull"));
    else if (this.store.migrateFailed) toast(this.t("toast.migrateFail"));
    if (this.store.needsCapacityWarning()) toast(this.t("toast.capacityWarn", { ratio: Math.round(this.store.storageUsage().ratio * 100) }));

    const rec = loadBackupRecord(this.storage);
    if (needsBackupReminder(rec)) {
      const days = rec.lastExportAt ? Math.floor((Date.now() - rec.lastExportAt) / 86400000) : 0;
      toast(this.t("toast.backupRemind", { days }), {
        actionLabel: this.t("backup.exportMd"),
        onAction: () => this.exportFlow("md"),
      });
      markBackupReminded(this.storage, rec);
    }
    this.ensureMonthlySnapshot();
    // #21 最近删除：超过 30 天的条目自动清理
    const purged = this.store.purgeExpiredDeleted();
    if (purged) toast(this.t("toast.purged", { count: purged }));
  }

  // ---------- #12 输入区快捷卡片条 ----------
  private watchComposer(): void {
    const onFocusIn = (ev: FocusEvent) => {
      const composer = findComposer(this.doc);
      if (!composer) return;
      const target = ev.target as Node | null;
      if (target && (composer.el.contains(target) || this.stripEl?.contains(target))) {
        this.showQuickStrip(composer.el as HTMLElement);
      }
    };
    const onFocusOut = () => {
      window.setTimeout(() => {
        const active = document.activeElement as Node | null;
        if (active && this.stripEl?.contains(active)) return;
        if (active && this.entry?.contains(active)) return;
        const composer = findComposer(this.doc);
        if (composer && composer.el.contains(active)) return;
        this.hideQuickStrip();
      }, 90);
    };
    const onResize = () => {
      const composer = findComposer(this.doc);
      if (composer && this.stripEl?.isConnected) this.positionStrip(composer.el as HTMLElement);
    };
    const onKeydown = (ev: KeyboardEvent) => {
      if (!this.stripEl) return;
      const composer = findComposer(this.doc);
      const target = ev.target as Node | null;
      if (ev.key === "Escape") {
        ev.preventDefault();
        this.hideQuickStrip();
        composer?.el.focus();
        return;
      }
      if (composer && target && composer.el.contains(target) && !ev.shiftKey && (ev.key === "Tab" || ev.key === "ArrowDown")) {
        const first = this.stripEl.querySelector<HTMLElement>(".pbx-compact-card, .pbx-quick-create");
        if (!first) return;
        ev.preventDefault();
        first.focus();
        return;
      }
      if (target && this.stripEl.contains(target) && ev.key === "ArrowUp") {
        ev.preventDefault();
        composer?.el.focus();
      }
    };
    this.doc.addEventListener("focusin", onFocusIn);
    this.doc.addEventListener("focusout", onFocusOut);
    this.doc.addEventListener("keydown", onKeydown);
    window.addEventListener("resize", onResize);
    this.disposers.push(() => {
      this.doc.removeEventListener("focusin", onFocusIn);
      this.doc.removeEventListener("focusout", onFocusOut);
      this.doc.removeEventListener("keydown", onKeydown);
      window.removeEventListener("resize", onResize);
    });
  }

  private showQuickStrip(composer: HTMLElement): void {
    const host = this.stripHost();
    if (!host) return;
    if (this.stripEl?.isConnected) { this.syncStripMetrics(composer); return; }
    const strip = quickStrip(host, (card) => { void this.insertCard(card, { keepFocus: true }); });
    this.stripEl = strip;
    // 点击快捷区不抢焦点：mousedown 阻止默认行为即可
    strip.addEventListener("mousedown", (ev) => {
      if ((ev.target as HTMLElement).closest("button")) ev.preventDefault();
    });
    findComposerGroup(composer).insertAdjacentElement("afterend", strip);
    this.syncStripMetrics(composer);
  }

  /** 快捷条宽度与主输入框一致，居中跟随；高度在样式里压缩。 */
  private syncStripMetrics(composer: HTMLElement): void {
    if (!this.stripEl) return;
    const own = composer.getBoundingClientRect().width;
    const parent = composer.parentElement?.getBoundingClientRect().width ?? 0;
    // 输入框外框（含内边距）通常等于父容器；父容器明显更宽时退回输入框宽度，避免又拉满整窗
    const width = parent > 0 && parent <= own * 1.25 ? parent : own;
    if (width > 0) this.stripEl.style.width = `${Math.round(width)}px`;
    this.stripEl.style.marginLeft = "auto";
    this.stripEl.style.marginRight = "auto";
  }

  private positionStrip(composer: HTMLElement): void {
    if (!this.stripEl) return;
    const anchor = findComposerGroup(composer);
    if (this.stripEl.previousElementSibling !== anchor) anchor.insertAdjacentElement("afterend", this.stripEl);
    this.syncStripMetrics(composer);
  }

  private hideQuickStrip(): void {
    this.stripEl?.remove();
    this.stripEl = null;
  }

  private stripHost(): PanelHost | null {
    if (!this.panel) {
      // 快捷条复用同一份数据与卡片结构，但没有面板浮层：用一个轻量 host
      return {
        t: this.t, store: this.store, ui: this.ui, locale: this.locale, readonly: this.store.readOnly,
        saveUI: () => saveUI(this.storage, this.ui),
        onClose: () => this.hideQuickStrip(),
        onInsert: (card) => { void this.insertCard(card, { keepFocus: true }); },
        onExport: (kind) => this.exportFlow(kind),
        onImport: () => this.importFlow(),
        onBackupView: () => this.openBackups(),
        onOpenPanel: () => this.openPanel(),
        onReload: () => this.rebuild(),
        onEdit: (card) => this.openEditor(card),
        toast: (msg, opts) => this.notify(msg, opts),
      };
    }
    return this.panelHost(this.panel.overlay, () => this.panel?.view ?? null);
  }

  // ---------- 月度本地快照（Markdown + JSON） ----------
  private snapshotContent() {
    const state = { ...this.store.state, ui: this.ui };
    return { md: exportMarkdown(state), json: exportJson(state, []) };
  }

  /** 每月首次打开时自动保存一份本地快照（覆盖每月 1 号及当月漏开的场景） */
  private ensureMonthlySnapshot(): void {
    const list = loadSnapshots(this.storage);
    if (hasSnapshotForMonth(list)) return;
    const result = saveSnapshot(this.storage, this.snapshotContent());
    if (!result.saved && result.reason === "WRITE_FAILED") {
      // 存储不足时静默跳过，不打扰使用
    }
  }

  private backupNow(): void {
    const result = saveSnapshot(this.storage, this.snapshotContent());
    this.notify(result.saved ? this.t("toast.snapshotSaved") : this.t("toast.snapshotFail"));
  }

  private exportSnapshot(id: string, kind: "md" | "json"): void {
    const snap = loadSnapshots(this.storage).find((s) => s.id === id);
    if (!snap) return;
    if (kind === "md") this.download(mdFilename(), snap.md);
    else this.download(`promptbox-${new Date(snap.at).toISOString().slice(0, 10)}.json`, snap.json);
  }

  /** 安全更新第一步：本地快照与 Markdown / JSON 文件都必须先发起备份。 */
  private createUpdateBackup(): boolean {
    const now = Date.now();
    const content = this.snapshotContent();
    const result = saveSnapshot(this.storage, content, now);
    if (!result.saved) {
      this.notify(this.t("toast.snapshotFail"));
      return false;
    }
    const stamp = new Date(now).toISOString().replace(/[:.]/g, "-");
    const base = `promptbox-backup-v${PLUGIN_VERSION_STRING}-${stamp}`;
    this.download(`${base}.md`, content.md);
    this.download(`${base}.json`, content.json);
    let rec = loadBackupRecord(this.storage);
    rec = recordExport(this.storage, rec, "md", now);
    recordExport(this.storage, rec, "json", now);
    return true;
  }

  /** 插件内安全更新：备份成功前不展示更新命令，避免绕过备份直接更新。 */
  private openSafeUpdate(): void {
    const t = this.t;
    const overlay = openOverlay({ label: t("update.title"), onClose: () => this.panel?.view.render() });
    const targetInput = el("input", {
      class: "pbx-input", attrs: { type: "text", placeholder: t("update.targetPlaceholder"), "aria-label": t("update.target") },
    }) as HTMLInputElement;
    const status = el("div", { class: "pbx-sub", attrs: { role: "status" }, text: t("update.body") });
    const commandArea = el("textarea", { class: "pbx-textarea", attrs: { rows: "4", readonly: true, "aria-label": t("update.command") } }) as HTMLTextAreaElement;
    const copyButton = el("button", {
      class: "pbx-btn", attrs: { type: "button" }, text: t("update.copy"),
      on: {
        click: async () => {
          try {
            await navigator.clipboard.writeText(commandArea.value);
            this.notify(t("toast.copied"));
          } catch {
            this.notify(t("toast.copyFail"));
          }
        },
      },
    });
    const commandWrap = el("div", { class: "pbx-field" }, [
      el("label", { class: "pbx-label", text: t("update.ready") }),
      commandArea,
      el("div", { class: "pbx-row" }, [copyButton]),
    ]);
    commandWrap.hidden = true;
    const continueButton = el("button", { class: "pbx-btn pbx-btn-primary", attrs: { type: "button" }, text: t("update.backupContinue") });
    continueButton.addEventListener("click", () => {
      const raw = targetInput.value.trim();
      const tag = raw.startsWith("v") ? raw : `v${raw}`;
      if (!/^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(tag)) {
        status.textContent = t("update.invalidVersion");
        targetInput.focus();
        return;
      }
      continueButton.disabled = true;
      if (!this.createUpdateBackup()) {
        status.textContent = t("update.backupFailed");
        continueButton.disabled = false;
        return;
      }
      // 用字符串拼接而非模板字面量换行：构建脚本会逐行缩进，模板里的真实换行会混入多余空格
      commandArea.value = "dsh plugin --profile web remove dsh-promptbox\n"
        + "dsh plugin --profile web add dsh-promptbox@github:Mougic/dsh-promptbox#" + tag;
      commandWrap.hidden = false;
      targetInput.readOnly = true;
      status.textContent = t("update.backupDone");
      copyButton.focus();
    });
    overlay.content(el("div", { class: "pbx-dialog", attrs: { "data-promptbox-root": "" } }, [
      el("div", { class: "pbx-dialog-head", text: t("update.title") }),
      el("div", { class: "pbx-dialog-body" }, [
        el("p", { class: "pbx-sub", text: t("update.current", { version: PLUGIN_VERSION_STRING }) }),
        el("div", { class: "pbx-field" }, [el("label", { class: "pbx-label", text: t("update.target") }), targetInput]),
        status,
        commandWrap,
      ]),
      el("div", { class: "pbx-dialog-foot" }, [
        el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("edit.cancel"), on: { click: () => overlay.close() } }),
        continueButton,
      ]),
    ]));
  }

  private openBackups(): void {
    openBackupDialog({
      t: this.t,
      locale: this.locale,
      list: () => loadSnapshots(this.storage),
      onBackupNow: () => this.backupNow(),
      onExportSnapshot: (id, kind) => this.exportSnapshot(id, kind),
      onDeleteSnapshot: (id) => { removeSnapshot(this.storage, id); },
      onSafeUpdate: () => this.openSafeUpdate(),
      onClosed: () => this.panel?.view.render(),
    });
  }

  // ---------- 样式 ----------
  private injectStyles(): void {
    if (this.doc.getElementById(STYLE_ID)) return;
    const style = this.doc.createElement("style");
    style.id = STYLE_ID;
    style.textContent = CSS;
    this.doc.head.append(style);
  }

  // ---------- 入口按钮 ----------
  private ensureEntry(): void {
    if (this.entry?.isConnected) return;
    const composer = findComposer(this.doc);
    if (!composer) return;

    const button = el("button", {
      class: "pbx-entry",
      attrs: { id: ENTRY_ID, type: "button", title: this.t("entry.tooltip"), "aria-label": this.t("aria.entry") },
      on: {
        // 不抢输入框焦点：避免快捷条先因 focusout 消失而吞掉第一次点击
        mousedown: (ev: MouseEvent) => { ev.preventDefault(); },
        click: (ev: MouseEvent) => { ev.preventDefault(); ev.stopPropagation(); this.openPanel(); },
      },
      dataset: { promptboxRoot: "" },
    }, [el("span", { class: "pbx-entry-icon", text: "💡", attrs: { "aria-hidden": "true" } }), el("span", { text: this.t("entry.label") })]) as HTMLButtonElement;
    button.dataset.promptboxRoot = "";

    const anchor = this.doc.querySelector<HTMLElement>('[data-testid="ai-control-computer"]')
      || Array.from(this.doc.querySelectorAll<HTMLElement>("button")).find((b) =>
        /AI\s*控制电脑|Control (your )?computer/i.test((b.textContent || "").trim()) && !b.closest("[data-promptbox-root]")) as HTMLElement | undefined;

    if (anchor) {
      anchor.insertAdjacentElement("afterend", button);
      button.dataset.promptboxAnchor = "sibling";
    } else {
      const host = composer.el.parentElement;
      if (!host) return;
      if (getComputedStyle(host).position === "static") host.style.position = "relative";
      host.append(button);
      button.dataset.promptboxAnchor = "float";
    }
    this.entry = button;
  }

  private startObserver(): void {
    this.observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "childList" && record.addedNodes.length) {
          this.scheduleScan();
          return;
        }
      }
    });
    this.observer.observe(this.doc.body, { childList: true, subtree: true });
    this.scheduleScan();
  }

  private scheduleScan(): void {
    if (this.throttle !== null) return;
    this.throttle = window.setTimeout(() => {
      this.throttle = null;
      this.ensureEntry();
      this.injectSaveAs();
    }, 250);
  }

  // 在每条消息的操作行里追加「另存为提示词」；拿不到消息容器就跳过（不打扰无关按钮）
  private injectSaveAs(): void {
    const buttons = Array.from(this.doc.querySelectorAll<HTMLElement>("button")).filter((b) =>
      !b.hasAttribute(SAVE_MARK) && !b.closest("[data-promptbox-root]"));
    for (const copyBtn of buttons) {
      const label = `${copyBtn.getAttribute("aria-label") || ""}${copyBtn.getAttribute("title") || ""}${copyBtn.textContent || ""}`;
      if (!/复制|copy/i.test(label)) continue;
      const holder = copyBtn.closest("[data-message-id]") || copyBtn.closest('[data-testid*="message"]');
      if (!holder || holder.querySelector(`[${SAVE_MARK}]`)) continue;
      const text = readMessageText(holder);
      if (!text) continue;
      const btn = el("button", {
        class: "pbx-icon-btn",
        attrs: { type: "button", title: this.t("saveAs.title"), "aria-label": this.t("aria.saveAs") },
        dataset: { promptboxRoot: "", promptboxSave: "" },
        on: {
          click: (ev: MouseEvent) => {
            ev.preventDefault();
            ev.stopPropagation();
            this.openSaveAs(text);
          },
        },
      }, [icon("bookmark")]);
      copyBtn.insertAdjacentElement("afterend", btn);
    }
  }

  // ---------- 面板 ----------
  private panelHost(overlay: ReturnType<typeof openOverlay>, view: () => Panel | null): PanelHost {
    return {
      t: this.t,
      store: this.store,
      ui: this.ui,
      locale: this.locale,
      readonly: this.store.readOnly,
      saveUI: () => saveUI(this.storage, this.ui),
      onClose: () => overlay.close(),
      onInsert: (card) => this.insertCard(card),
      onExport: (kind) => this.exportFlow(kind),
      onExportCards: (cards, kind) => this.exportCards(cards, kind),
      onImport: () => this.importFlow(),
      onBackupView: () => this.openBackups(),
      onReload: () => this.rebuild(),
      onEdit: (card) => this.openEditor(card),
      toast: (msg, opts) => this.notify(msg, opts),
    };
  }

  /** 校验当前分类：失效则回退；「全部」是合法视图 */
  private ensureActiveCategory(): void {
    const id = this.ui.activeCategoryId;
    if (id === ALL_VIEW) return;
    const categories = this.store.state.categories;
    const valid = Boolean(id) && id !== DELETED_VIEW && categories.some((c) => c.id === id);
    if (valid) return;
    this.ui.activeCategoryId = ALL_VIEW;
    saveUI(this.storage, this.ui);
  }

  private openPanel(): void {
    if (this.panel) return;
    this.hideQuickStrip(); // 面板与快捷条不重叠
    this.ensureActiveCategory();
    let view: Panel | null = null;
    const overlay = openOverlay({
      label: this.t("panel.title"),
      onClose: () => { this.panel = null; },
      onEscape: () => view?.handleEscape() ?? false,
    });
    const host = this.panelHost(overlay, () => this.panel?.view ?? null);
    view = new Panel(host);
    this.panel = { overlay, view };
    overlay.content(view.root);
    void this.checkUpdate((tag) => view?.setUpdate(tag));
    setTimeout(() => view?.focusSearch(), 0);
  }

  private rebuild(): void {
    // 语言切换 / 多标签重载：重建整个挂载点
    const wasOpen = Boolean(this.panel);
    this.panel?.overlay.close();
    this.panel = null;
    this.ui = bootstrapUI(this.storage);
    this.locale = resolveLocale(this.ui.locale, this.doc.documentElement?.lang, navigator.language);
    this.t = createI18n(this.locale);
    this.entry?.remove();
    this.entry = null;
    this.ensureEntry();
    if (wasOpen) this.openPanel();
  }

  // ---------- 填入输入框 ----------
  private async insertCard(card: Card, opts: { keepFocus?: boolean } = {}): Promise<void> {
    const composer = findComposer(this.doc);
    if (!composer) {
      this.notify(this.t("toast.composerMissing"));
      return;
    }
    const mode = opts.keepFocus
      ? (composerIsEmpty(composer) ? "replace" : "append")
      : await this.decideInsertMode(composer);
    if (!mode) return;
    const ok = insertIntoComposer(composer, card.prompt || card.title, mode);
    if (!ok.ok) {
      this.notify(this.t("toast.insertFail"));
      return;
    }
    this.store.recordUsage(card.id);
    this.notify(this.t("toast.inserted"));
    if (opts.keepFocus) {
      // #12：点击快捷卡片后输入框保持聚焦，快捷区刷新（排序按使用频次）
      try { (composer.el as HTMLElement).focus(); } catch { /* 忽略 */ }
      this.hideQuickStrip();
      const again = findComposer(this.doc);
      if (again) this.showQuickStrip(again.el as HTMLElement);
    } else {
      this.panel?.overlay.close();
    }
  }

  private async decideInsertMode(composer: Composer): Promise<"replace" | "append" | null> {
    if (composerIsEmpty(composer)) return "replace";
    if (draftConflictActive(this.ui)) return this.ui.draftConflictPolicy === "append" ? "append" : "replace";
    return this.askDraftConflict();
  }

  // 输入框已有内容：询问追加/替换（含「本次会话不再询问」，5 分钟内复用）
  private askDraftConflict(): Promise<"replace" | "append" | null> {
    return new Promise((resolve) => {
      let settled = false;
      const remember = el("input", { attrs: { type: "checkbox" } });
      const overlay = openOverlay({
        label: this.t("draft.conflictTitle"),
        onClose: () => {
          if (!settled) resolve(null);
        },
      });
      const finish = (value: "replace" | "append") => {
        settled = true;
        if (remember.checked) {
          const next = setDraftConflictPolicy(this.ui, value);
          this.ui.draftConflictPolicy = next.draftConflictPolicy;
          this.ui.draftConflictUntil = next.draftConflictUntil;
          saveUI(this.storage, this.ui);
        }
        resolve(value);
        overlay.close();
      };
      const dialog = el("div", { class: "pbx-dialog", attrs: { "data-promptbox-root": "" } }, [
        el("div", { class: "pbx-dialog-head", text: this.t("draft.conflictTitle") }),
        el("div", { class: "pbx-dialog-body" }, [
          el("p", { class: "pbx-sub", text: this.t("draft.conflictBody") }),
          el("label", { class: "pbx-row" }, [remember, el("span", { text: this.t("draft.noMoreAsk") })]),
        ]),
        el("div", { class: "pbx-dialog-foot" }, [
          el("button", { class: "pbx-btn", attrs: { type: "button" }, text: this.t("draft.cancel"), on: { click: () => overlay.close() } }),
          el("button", { class: "pbx-btn", attrs: { type: "button" }, text: this.t("draft.append"), on: { click: () => finish("append") } }),
          el("button", { class: "pbx-btn pbx-btn-primary", attrs: { type: "button" }, text: this.t("draft.replace"), on: { click: () => finish("replace") } }),
        ]),
      ]);
      overlay.content(dialog);
    });
  }

  private openEditor(card: Card | null): void {
    openEditorDialog(
      {
        t: this.t,
        store: this.store,
        locale: this.locale,
        ui: this.ui,
        saveUI: () => saveUI(this.storage, this.ui),
        categories: () => this.store.state.categories.filter((c) => c.builtin !== "all"),
        polish: (text) => this.polish(text),
        toast: (msg, opts) => this.notify(msg, opts),
        onSaved: (saved) => {
          this.notify(this.t("toast.saved"));
          this.panel?.view.render();
          if (!card) this.ui.activeCategoryId = saved.categoryId;
          saveUI(this.storage, this.ui);
        },
        onClosed: () => this.panel?.view.render(),
      },
      { card, titleKey: card ? "edit.title.edit" : "edit.title.add" },
      () => this.panel?.view.render(),
    );
  }

  private openSaveAs(text: string): void {
    openEditorDialog(
      {
        t: this.t,
        store: this.store,
        locale: this.locale,
        ui: this.ui,
        saveUI: () => saveUI(this.storage, this.ui),
        categories: () => this.store.state.categories.filter((c) => c.builtin !== "all"),
        polish: (value) => this.polish(value),
        toast: (msg, opts) => this.notify(msg, opts),
        onSaved: () => this.notify(this.t("toast.saved")),
        onClosed: () => this.panel?.view.render(),
      },
      { card: null, presetText: text, titleKey: "saveAs.title" },
      () => this.panel?.view.render(),
    );
  }

  // ---------- AI 润色：host 路由 → 本地整理 ----------
  private async polish(text: string): Promise<{ text: string; via: string } | null> {
    const input = text.slice(0, POLISH_MAX_INPUT);
    try {
      const res = await fetch(POLISH_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: input }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data && typeof data.text === "string" && data.text.trim()) {
          return { text: data.text, via: data.via || "host" };
        }
      }
    } catch {
      /* host 路由不可用（未注册/非 web profile）：走本地降级 */
    }
    return polishLocally(input);
  }

  /** 新版本提示：读 GitHub latest release 的 tag，比当前版本新就点亮头部入口 */
  private async checkUpdate(apply: (tag: string | null) => void): Promise<void> {
    const decide = (tag: string) => {
      apply(tag && compareVersions(tag, PLUGIN_VERSION_STRING) > 0 ? tag : null);
    };
    try {
      const raw = this.storage.getItem(UPDATE_KEY);
      if (raw) {
        const cached = JSON.parse(raw);
        if (cached && typeof cached.at === "number" && typeof cached.tag === "string" && Date.now() - cached.at < UPDATE_TTL) {
          decide(cached.tag);
          return;
        }
      }
    } catch {
      /* 缓存损坏按未命中处理 */
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 4000);
    try {
      const res = await fetch(UPDATE_API, { signal: controller.signal, headers: { Accept: "application/vnd.github+json" } });
      if (!res.ok) return;
      const data = await res.json();
      const tag = typeof data?.tag_name === "string" ? data.tag_name.replace(/^v/i, "").trim() : "";
      try {
        this.storage.setItem(UPDATE_KEY, JSON.stringify({ tag, at: Date.now() }));
      } catch {
        /* 存储已满时不影响提示 */
      }
      decide(tag);
    } catch {
      /* 离线或被拦截：静默跳过 */
    } finally {
      window.clearTimeout(timer);
    }
  }

  // ---------- 导入导出 ----------
  private exportFlow(kind: "md" | "json" | "mail"): void {
    if (kind === "mail") {
      this.openMailDialog();
      return;
    }
    const state = this.store.state;
    const rec = loadBackupRecord(this.storage);
    if (kind === "md") {
      this.download(mdFilename(), exportMarkdown({ ...state, ui: this.ui }));
    } else {
      this.download(`promptbox-${new Date().toISOString().slice(0, 10)}.json`, exportJson({ ...state, ui: this.ui }, []));
    }
    recordExport(this.storage, rec, kind);
    this.notify(this.t("toast.exported"));
  }

  /** 批量导出选中卡片（#22）：沿用同一套导出格式 */
  private exportCards(cards: Card[], kind: "md" | "json"): void {
    const pseudo = { ...this.store.state, ui: this.ui, cards: cards.filter((c) => !c.deletedAt) };
    if (kind === "md") this.download(mdFilename(), exportMarkdown(pseudo as any));
    else this.download(`promptbox-selected-${new Date().toISOString().slice(0, 10)}.json`, exportJson(pseudo as any, []));
    this.notify(this.t("toast.exported"));
  }

  /** 发送邮箱：在弹出的对话框里确认收件邮箱，由 host 侧 SMTP 发出 md+json 两份备份。 */
  private openMailDialog(): void {
    const t = this.t;
    const overlay = openOverlay({ label: t("mail.title"), onClose: () => this.panel?.view.render() });

    const toInput = el("input", { class: "pbx-input", attrs: { type: "email", placeholder: t("mail.toPlaceholder"), "aria-label": t("mail.to") } }) as HTMLInputElement;
    const hostInput = el("input", { class: "pbx-input", attrs: { type: "text", placeholder: "smtp.example.com", "aria-label": t("mail.smtpHost") } }) as HTMLInputElement;
    const portInput = el("input", { class: "pbx-input", attrs: { type: "number", placeholder: "465", "aria-label": t("mail.smtpPort") } }) as HTMLInputElement;
    const userInput = el("input", { class: "pbx-input", attrs: { type: "email", placeholder: t("mail.smtpUser"), "aria-label": t("mail.smtpUser") } }) as HTMLInputElement;
    const passInput = el("input", { class: "pbx-input", attrs: { type: "password", placeholder: t("mail.smtpPass"), "aria-label": t("mail.smtpPass") } }) as HTMLInputElement;
    const secureInput = el("input", { attrs: { type: "checkbox" } }) as HTMLInputElement;
    const rememberInput = el("input", { attrs: { type: "checkbox" } }) as HTMLInputElement;
    const useSavedInput = el("input", { attrs: { type: "checkbox" } }) as HTMLInputElement;
    const presetSelect = el("select", { class: "pbx-input", attrs: { "aria-label": t("mail.preset") } }) as HTMLSelectElement;
    const status = el("div", { class: "pbx-error", attrs: { role: "status" } });
    const sendBtn = el("button", { class: "pbx-btn pbx-btn-primary", attrs: { type: "button" }, text: t("mail.send") });
    const testBtn = el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("mail.test") });
    const savedHint = el("p", { class: "pbx-sub" });

    const field = (label: string, control: HTMLElement) => el("div", { class: "pbx-field" }, [
      el("label", { class: "pbx-label", text: label }), control,
    ]);
    const row = (label: string, control: HTMLElement) => el("label", { class: "pbx-row pbx-check" }, [control, el("span", { text: label })]);

    // 常见服务商预设：只填服务器信息，授权码始终由用户输入
    const presets = [
      { value: "qq", label: "QQ 邮箱", host: "smtp.qq.com", port: "465", secure: true },
      { value: "163", label: "163 邮箱", host: "smtp.163.com", port: "465", secure: true },
      { value: "126", label: "126 邮箱", host: "smtp.126.com", port: "465", secure: true },
      { value: "gmail", label: "Gmail", host: "smtp.gmail.com", port: "587", secure: false },
      { value: "outlook", label: "Outlook", host: "smtp.office365.com", port: "587", secure: false },
      { value: "custom", label: t("mail.presetCustom"), host: "", port: "", secure: true },
    ];
    for (const item of presets) {
      presetSelect.append(el("option", { text: item.label, attrs: { value: item.value } }));
    }
    const preset = presets[0];
    presetSelect.value = preset.value;
    hostInput.value = preset.host;
    portInput.value = preset.port;
    secureInput.checked = preset.secure;
    presetSelect.addEventListener("change", () => {
      const item = presets.find((p) => p.value === presetSelect.value);
      if (!item || item.value === "custom") return;
      hostInput.value = item.host;
      portInput.value = item.port;
      secureInput.checked = item.secure;
    });

    const savedBox = el("div", { class: "pbx-field" }, [
      row(t("mail.useSaved"), useSavedInput),
      savedHint,
    ]);
    const manualBox = el("div", {}, [
      field(t("mail.preset"), presetSelect),
      el("div", { class: "pbx-row pbx-mail-grid" }, [
        field(t("mail.smtpHost"), hostInput),
        field(t("mail.smtpPort"), portInput),
      ]),
      field(t("mail.smtpUser"), userInput),
      field(t("mail.smtpPass"), passInput),
      row(t("mail.secure"), secureInput),
      row(t("mail.remember"), rememberInput),
      el("p", { class: "pbx-sub", text: t("mail.passHint") }),
    ]);

    let saved: { configured: boolean; to?: string; host?: string; port?: number; secure?: boolean; user?: string } = { configured: false };
    const syncMode = () => {
      const useSaved = saved.configured && useSavedInput.checked;
      savedBox.style.display = saved.configured ? "" : "none";
      manualBox.style.display = useSaved ? "none" : "";
    };
    syncMode();
    useSavedInput.addEventListener("change", syncMode);

    // 读取宿主已保存的发件设置：只拿账号信息，授权码不出宿主
    void (async () => {
      try {
        const res = await fetch(MAIL_CONFIG_PATH);
        if (!res.ok) return;
        const data = await res.json();
        if (!data || data.configured !== true) return;
        saved = data;
        savedHint.textContent = t("mail.savedAs", { user: String(data.user || ""), host: String(data.host || "") });
        hostInput.value = String(data.host || "");
        portInput.value = data.port ? String(data.port) : "";
        userInput.value = String(data.user || "");
        secureInput.checked = data.secure !== false;
        rememberInput.checked = true;
        if (data.to) toInput.value = String(data.to);
        useSavedInput.checked = true;
      } catch {
        /* 配置接口不可用：保留手动填写 */
      } finally {
        syncMode();
      }
    })();

    const setBusy = (busy: boolean) => {
      sendBtn.disabled = busy;
      testBtn.disabled = busy;
      presetSelect.disabled = busy;
    };

    const runSend = async (test: boolean) => {
      const to = toInput.value.trim();
      if (!isEmail(to)) {
        status.textContent = t("mail.badTo");
        toInput.focus();
        return;
      }
      const useSaved = saved.configured && useSavedInput.checked;
      const smtp: SmtpSettings | undefined = useSaved ? undefined : {
        host: hostInput.value.trim(),
        port: Number(portInput.value),
        secure: secureInput.checked,
        user: userInput.value.trim(),
        pass: passInput.value,
      };
      if (!useSaved && (!smtp || !smtp.host || !smtp.user || !smtp.pass || !Number.isInteger(smtp.port))) {
        status.textContent = t("mail.badSmtp");
        return;
      }
      setBusy(true);
      status.textContent = t(test ? "mail.testing" : "mail.sending");
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
      const content = this.snapshotContent();
      const attachments = test
        ? [{ filename: "promptbox-test.md", content: bytesToBase64(t("mail.testBody", { version: PLUGIN_VERSION_STRING })) }]
        : [
          { filename: `promptbox-${stamp}.md`, content: bytesToBase64(content.md) },
          { filename: `promptbox-${stamp}.json`, content: bytesToBase64(content.json) },
        ];
      try {
        const res = await fetch(MAIL_PATH, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            to,
            subject: test ? t("mail.testSubject") : t("mail.subject", { stamp }),
            text: t("mail.body", { version: PLUGIN_VERSION_STRING }),
            attachments,
            smtp,
            useSaved,
          }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => null);
          status.textContent = mailErrorMessage(t, res.status, data?.code);
          return;
        }
        if (!useSaved && smtp && rememberInput.checked) {
          const ok = await this.saveMailConfig(to, smtp);
          if (!ok) this.notify(t("mail.saveFailed"));
        }
        if (test) {
          status.textContent = t("mail.testSent");
          return;
        }
        let rec = loadBackupRecord(this.storage);
        rec = recordExport(this.storage, rec, "md");
        recordExport(this.storage, rec, "json");
        this.notify(t("mail.sent", { to }));
        overlay.close();
      } catch {
        status.textContent = t("mail.network");
      } finally {
        setBusy(false);
      }
    };

    sendBtn.addEventListener("click", () => void runSend(false));
    testBtn.addEventListener("click", () => void runSend(true));

    overlay.content(el("div", { class: "pbx-dialog", attrs: { "data-promptbox-root": "" } }, [
      el("div", { class: "pbx-dialog-head", text: t("mail.title") }),
      el("div", { class: "pbx-dialog-body" }, [
        el("p", { class: "pbx-sub", text: t("mail.hint") }),
        field(t("mail.to"), toInput),
        savedBox,
        manualBox,
        status,
      ]),
      el("div", { class: "pbx-dialog-foot" }, [
        el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("edit.cancel"), on: { click: () => overlay.close() } }),
        testBtn,
        sendBtn,
      ]),
    ]));
  }

  /** 把发件设置交给宿主保存（授权码不落浏览器存储） */
  private async saveMailConfig(to: string, smtp: SmtpSettings): Promise<boolean> {
    try {
      const res = await fetch(MAIL_CONFIG_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to, smtp }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  private download(filename: string, content: string): void {
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = el("a", { attrs: { href: url, download: filename } });
    this.doc.body.append(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 0);
  }

  private importFlow(): void {
    const input = el("input", { attrs: { type: "file", accept: ".md,.markdown,.json,.txt" } });
    input.style.display = "none";
    this.doc.body.append(input);
    const cleanup = () => input.remove();
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      cleanup();
      if (!file) return;
      if (file.size > MAX_FILE_BYTES) {
        this.notify(this.t("toast.importFail"));
        return;
      }
      const text = await file.text();
      this.applyImport(text, file.name);
    });
    input.click();
  }

  private async applyImport(text: string, filename: string): Promise<void> {
    const isJson = /\.json$/i.test(filename) || text.trim().startsWith("{");
    let cards: any[] = [];
    let categories: any[] = [];
    let tagColors: Record<string, string> = {};
    if (isJson) {
      const parsed = parseJson(text);
      if (!parsed.ok) return this.notify(this.t("toast.importFail"));
      cards = parsed.data!.cards || [];
      categories = parsed.data!.categories || [];
      tagColors = sanitizeTagColors(parsed.data!.ui?.tagColors);
    } else {
      const parsed = parseMarkdown(text);
      cards = parsed.cards || [];
      tagColors = sanitizeTagColors(parsed.tagColors);
    }
    if (!cards.length) return this.notify(this.t("toast.importFail"));

    const total = cards.length;
    const replace = await confirmDialog(
      this.t("import.title"),
      this.t("import.replaceConfirm", { count: total }),
      this.t("import.replace"),
      this.t("import.merge"),
    );
    const result = this.store.importCards(cards, categories, replace ? "replace" : "merge");
    if (Object.keys(tagColors).length) {
      this.ui.tagColors = { ...(this.ui.tagColors || {}), ...tagColors };
    }
    this.notify(this.t("toast.importDone", { added: result.added.length, skipped: result.skipped.length }));
    this.ui.activeCategoryId = "cat_import";
    saveUI(this.storage, this.ui);
    this.panel?.view.render();
  }

  private notify(message: string, opts?: ToastOptions): void {
    toast(message, opts);
  }
}

// 供 index.ts 使用的便捷入口
export function createApp(ctx: any): App {
  return new App(ctx);
}

/** UTF-8 文本 → base64（分块，避免大备份触发参数上限） */
export function bytesToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** 把 host 返回的固定错误码翻译成可读提示 */
export function mailErrorMessage(t: Translate, status: number, code?: string): string {
  if (code === "MAIL_UNAVAILABLE") return t("mail.unavailable");
  if (code === "NO_SAVED_CONFIG") return t("mail.noSaved");
  if (code === "SEND_FAILED") return t("mail.failed");
  if (code === "BODY_TOO_LARGE") return t("mail.tooLarge");
  if (status === 400) return t("mail.badSmtp");
  return t("mail.failed");
}
