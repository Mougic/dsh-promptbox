// app.ts — 客户端控制器：装配数据层、挂载入口、打开面板、导入导出、AI 润色
// 生命周期：apply(ctx) 时 mount()，卸载时由 ctx.effect 调用 disposer 撤销全部监听与 DOM。
import { bootstrapState, bootstrapUI, PLUGIN_VERSION } from "../core/bootstrap.ts";
import type { Card, UIPrefs } from "../core/types.ts";
import { KEYS, type Store } from "../core/store.ts";
import { exportJson, exportMarkdown, mdFilename, parseJson, parseMarkdown, sanitizeTagColors } from "../core/transfer.ts";
import { parseBookmarksHtml, planBookmarkImport } from "../core/bookmarks.ts";
import { BACKUP_KEY, clearMailAutoFailure, defaultBackupRecord, loadBackupRecord, markBackupReminded, needsBackupReminder, pushSearchHistory, recordExport, recordMailAutoFailure, saveUI, setDraftConflictPolicy, draftConflictActive, shouldAttemptMailAuto, type MailAutoFrequency } from "../core/prefs.ts";
import { hasSnapshotForMonth, loadSnapshots, removeSnapshot, saveSnapshot } from "../core/backups.ts";
import { PLUGIN_VERSION_STRING, compareVersions } from "../core/version.ts";
import { POLISH_MAX_INPUT, POLISH_PATH, polishLocally, promptTemplate } from "../core/polish.ts";
import {
  MAIL_CLIENT_ROUTE_TIMEOUT_MS, MAIL_CLIENT_SEND_TIMEOUT_MS, MAIL_CONFIG_PATH, MAIL_HEALTH_PATH,
  MAIL_PATH, bytesToBase64, classifyMailSendFailure, classifyRouteProbe, isEmail, mailErrorStage,
  mailFailureMessage, maskEmail, prepareMailAttachments, routeCandidates,
  sanitizeMailDiagnosticError, serializeMailPayload, type MailFailureKind,
  type MailSendStage, type RouteProbeCategory, type SmtpSettings,
} from "../core/mail.ts";
import { createI18n, type Locale, type Translate } from "./i18n.ts";
import { buildSyncDiagnostic, ensureDeviceId, loadSyncPrefs, saveSyncPrefs, syncStatusColor, syncStatusText, type SyncPrefs } from "../core/sync-prefs.ts";
import { recordSyncRound, requestPairCode, requestUnpair, runDshLocalSync, runGithubSync, type SyncRunResult } from "../core/sync-client.ts";
import { syncFailureMessage } from "../core/sync.ts";
import {
  applySystemMacros, cardTitle, fillVariables, formatTime, loadVarMemory, localizedCardPrompt,
  promptableVariables, resolveLocale, saveVarMemory, type VariableSpec,
} from "./logic.ts";
import { CSS, STYLE_ID } from "./styles.ts";
import { finalizeInsertText, missingRequiredVariables } from "../core/prompt-features.ts";
import {
  ENTRY_MARK, SAVE_MARK, composerContainsInserted, composerIsEmpty, composerText, copyTextToClipboard,
  findComposer, findComposerGroup, findCopyButton,
  insertIntoComposer, readMessageText, snapshotComposerSelection,
  type Composer, type ComposerSelection,
} from "./dom.ts";
import { Panel, ALL_VIEW, DELETED_VIEW, openBackupDialog, openEditorDialog, quickStrip, type PanelHost } from "./views.ts";
import {
  appleSelect, appleToggle, confirmDialog, dialogHead, el, icon, openOverlay, toast,
  variableHelpButton, type ToastOptions,
} from "./ui.ts";

const ENTRY_ID = "promptbox-entry";
const MAX_FILE_BYTES = 4 * 1024 * 1024;
// 新版本提示：GitHub 发布页只读，失败静默；结果缓存 6 小时避免每次开面板都请求
const UPDATE_API = "https://api.github.com/repos/Mougic/dsh-promptbox/releases/latest";
const UPDATE_KEY = "dsh.prompt-Box.update.v1";
const UPDATE_TTL = 6 * 60 * 60 * 1000;

interface Mount {
  dispose(): void;
}

/** 一次本地路由请求尝试的诊断记录（绝不含授权码/请求体/邮箱） */
interface MailAttempt {
  at: string;
  path: string;
  status?: number;
  code?: string;
  errorName?: string;
}

/** 一次手动/自动发送尝试的结果（诊断用：时间、结果、失败阶段、status/code/脱敏错误） */
interface MailSendAttempt {
  at: string;
  test: boolean;
  ok: boolean;
  kind?: MailFailureKind;
  stage?: MailSendStage;
  status?: number;
  code?: string;
  errorName?: string;
  errorMessage?: string;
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
  /** 打开面板前快照的主输入框选区（面板抢焦点后靠它还原手动选区） */
  private panelSelection: ComposerSelection | null = null;
  /** 邮件路由诊断：最近的路径尝试（不含授权码），供「复制诊断」 */
  private mailAttempts: MailAttempt[] = [];
  private mailSendAttempts: MailSendAttempt[] = [];
  /** 探活类别只供诊断与打开弹窗时的初始状态，绝不参与发送结果判定 */
  private mailProbeCategory: RouteProbeCategory | undefined;
  private mailLast: { status?: number; code?: string } = {};
  /** 候选路径成功过的前缀（如 "/dsh"），之后优先用它 */
  private mailRoutePrefix = "";
  /** 卡片同步本机偏好（v3.4，只存本机，不进同步快照） */
  private syncPrefs: SyncPrefs;
  private syncTimer: number | null = null;
  private syncRunning = false;

  constructor(ctx: any) {
    this.ctx = ctx;
    this.doc = document;
    this.storage = localStorage;
    this.store = bootstrapState(this.storage, { pluginVersion: PLUGIN_VERSION });
    this.ui = bootstrapUI(this.storage);
    this.locale = resolveLocale(this.ui.locale, this.doc.documentElement?.lang, navigator.language);
    this.t = createI18n(this.locale);
    this.syncPrefs = ensureDeviceId(this.storage, loadSyncPrefs(this.storage), "dsh");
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
    this.startAutoSync();
    return { dispose: () => this.dispose() };
  }

  private dispose(): void {
    this.observer?.disconnect();
    this.observer = null;
    this.hideQuickStrip();
    if (this.throttle !== null) window.clearTimeout(this.throttle);
    if (this.syncTimer !== null) window.clearInterval(this.syncTimer);
    this.syncTimer = null;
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
    void this.checkMailAutoBackup();
    // 最近删除：超过 90 天的条目自动清理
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
        onImportBookmarks: () => this.importBookmarksFlow(),
        onBackupView: () => this.openBackups(),
        onSafeUpdate: () => this.openSafeUpdate(),
        onSyncSettings: () => this.openSyncSettings(),
        syncStatusColor: () => syncStatusColor(this.syncPrefs),
        syncStatusText: () => syncStatusText(this.syncPrefs),
        onOpenPanel: () => this.openPanel(),
        onReload: () => this.rebuild(),
        onEdit: (card) => this.openEditor(card),
        onInsertText: (card, text, mode) => this.insertText(card, text, { mode, skipVariables: true }),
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
    try {
      const list = loadSnapshots(this.storage);
      if (hasSnapshotForMonth(list)) return;
      const result = saveSnapshot(this.storage, this.snapshotContent());
      if (!result.saved && result.reason === "WRITE_FAILED") {
        // 存储不足时静默跳过，不打扰使用
      }
    } catch {
      // 快照生成失败不阻断启动（导出层已容错，此处兜底）
    }
  }

  private backupNow(): void {
    try {
      const result = saveSnapshot(this.storage, this.snapshotContent());
      this.notify(result.saved ? this.t("toast.snapshotSaved") : this.t("toast.snapshotFail"));
    } catch {
      this.notify(this.t("toast.snapshotFail"));
    }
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
    let content: { md: string; json: string };
    try {
      content = this.snapshotContent();
    } catch {
      this.notify(this.t("toast.snapshotFail"));
      return false;
    }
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
  // ---------- 卡片同步（v3.4：本地直连为主，GitHub 私有备份为备） ----------
  private startAutoSync(): void {
    const tick = () => { void this.runSyncRound(false); };
    window.setTimeout(tick, 3000);
    this.syncTimer = window.setInterval(tick, 60000);
  }

  /** 一轮同步：本地直连（开关开时）+ GitHub 备份（开启且填齐时）。失败只记状态点，不弹窗打扰。 */
  private async runSyncRound(manual: boolean): Promise<string> {
    if (this.syncRunning) return "同步进行中…";
    this.syncRunning = true;
    (this.store.state as any).ui = this.ui;
    const results: SyncRunResult[] = [];
    try {
      if (this.syncPrefs.localEnabled) {
        const r = await runDshLocalSync({
          store: this.store, storage: this.storage, prefs: this.syncPrefs,
          pathPrefix: this.mailRoutePrefix,
        });
        results.push(r);
        if (r.changed > 0) this.panel?.view.render();
      }
      if (this.syncPrefs.githubEnabled) {
        const r = await runGithubSync({ store: this.store, storage: this.storage, prefs: this.syncPrefs });
        results.push(r);
        if (r.changed > 0) this.panel?.view.render();
      }
      // 任一通道失败整体记 error，防后跑的成功通道把状态刷成假绿
      recordSyncRound(this.storage, this.syncPrefs, results);
    } finally {
      this.syncRunning = false;
      // 同步带回的语言若已变更，落盘 UI 偏好（下次打开生效，不打断当前操作）
      saveUI(this.storage, this.ui);
    }
    const text = results.map((r) => r.message).join("；") || "同步未开启";
    if (manual) this.notify(text);
    return text;
  }

  private openSyncSettings(): void {
    const prefs = this.syncPrefs;
    const overlay = openOverlay({ label: "卡片同步", onClose: () => this.panel?.view.render() });
    const status = el("div", { class: "pbx-sub", attrs: { role: "status" }, text: syncStatusText(prefs) });
    const refresh = () => { status.textContent = syncStatusText(prefs); };
    const input = (label: string, value: string, type = "text", placeholder = "") => {
      const node = el("input", { class: "pbx-input", attrs: { type, placeholder, "aria-label": label } }) as HTMLInputElement;
      node.value = value;
      return node;
    };
    const ownerInput = input("GitHub 用户名", prefs.githubOwner, "text", "GitHub 用户名");
    const repoInput = input("私有仓库名", prefs.githubRepo, "text", "私有仓库名（如 promptbox-sync）");
    const tokenInput = input("GitHub Token", prefs.githubToken, "password", "GitHub Token（只存本机）");
    const pairStatus = el("div", { class: "pbx-sub", attrs: { role: "status" },
      text: "在浏览器扩展设置里输入配对码完成连接，配对码 5 分钟内有效。" });
    const saveGithub = () => {
      prefs.githubOwner = ownerInput.value.trim();
      prefs.githubRepo = repoInput.value.trim();
      prefs.githubToken = tokenInput.value.trim();
      saveSyncPrefs(this.storage, prefs);
    };
    const localToggle = appleToggle({ label: "本地直连", checked: prefs.localEnabled,
      onChange: (on) => { prefs.localEnabled = on; saveSyncPrefs(this.storage, prefs); refresh(); } });
    // GitHub 输入框开关开才展开（与扩展对齐）；关时只留开关行，已填值不丢
    const githubFields = el("div", { class: "pbx-sync-github-fields" }, [
      ownerInput, repoInput, tokenInput,
      el("button", { class: "pbx-btn", attrs: { type: "button" }, text: "保存并立即备份",
        on: { click: async () => {
          saveGithub();
          if (!prefs.githubEnabled) { prefs.githubEnabled = true; githubToggle.setChecked(true); githubFields.hidden = false; saveSyncPrefs(this.storage, prefs); }
          status.textContent = "🟡 同步中…";
          await this.runSyncRound(true);
          refresh();
        } } }),
    ]);
    githubFields.hidden = !prefs.githubEnabled;
    const githubToggle = appleToggle({ label: "GitHub 备份", checked: prefs.githubEnabled,
      onChange: (on) => {
        saveGithub(); prefs.githubEnabled = on; saveSyncPrefs(this.storage, prefs);
        githubFields.hidden = !on; refresh();
      } });
    overlay.content(el("div", { class: "pbx-dialog", attrs: { "data-promptbox-root": "" } }, [
      dialogHead("卡片同步", this.t("edit.close"), () => overlay.close()),
      el("div", { class: "pbx-dialog-body pbx-settings-body" }, [
        // 同步卡置顶：状态（含失败原因/上次成功）一眼清，说明收副标题
        status,
        el("div", { class: "pbx-sub", text: "卡片全同步（提示词/分类/标签/收藏/变量）；设置只同步语言与分类顺序，站点开关、入口位置、邮件配置各管各的。数据在你自己手里，同步不用我的服务器。" }),
        el("div", { class: "pbx-settings-group-title", text: "本地直连（与浏览器扩展）" }),
        localToggle.root,
        el("button", { class: "pbx-btn", attrs: { type: "button" }, text: "生成扩展配对码",
          on: { click: async () => {
            try {
              const { code } = await requestPairCode({ pathPrefix: this.mailRoutePrefix });
              pairStatus.textContent = `配对码：${code}（5 分钟内在扩展设置里输入）`;
            } catch (e: any) {
              pairStatus.textContent = `配对码生成失败：${syncFailureMessage("auth", String(e?.message || "UNKNOWN"))}`;
            }
          } } }),
        pairStatus,
        el("button", { class: "pbx-btn", attrs: { type: "button" }, text: "解除扩展配对",
          on: { click: async () => {
            try {
              await requestUnpair({ pathPrefix: this.mailRoutePrefix });
              pairStatus.textContent = "已解除配对：扩展令牌已吊销，需要时重新生成配对码。";
            } catch (e: any) {
              pairStatus.textContent = `解除配对失败：${syncFailureMessage("auth", String(e?.message || "UNKNOWN"))}`;
            }
          } } }),
        el("button", { class: "pbx-btn", attrs: { type: "button" }, text: "立即同步",
          on: { click: async () => { status.textContent = "🟡 同步中…"; await this.runSyncRound(true); refresh(); } } }),
        el("div", { class: "pbx-settings-group-title", text: "GitHub 私有备份（可选）" }),
        el("div", { class: "pbx-sub", text: "开启后卡片同步到你的私有仓库 cards.json，每次同步一个 commit。Token 只存本机，绝不进入同步数据；建议只授权这一个仓库。" }),
        githubToggle.root,
        githubFields,
        el("button", { class: "pbx-btn", attrs: { type: "button" }, text: "复制同步诊断",
          on: { click: async () => {
            const text = buildSyncDiagnostic(prefs, {
              version: PLUGIN_VERSION_STRING,
              originType: "DSH 客户端（同源）",
            });
            const copied = await copyTextToClipboard(text, this.doc).catch(() => false);
            this.notify(copied ? "同步诊断已复制（不含令牌与配对码）" : "复制失败");
          } } }),
      ]),
    ]));
  }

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
      // 带标签规格变化时安装器应直接识别为更新，无需先卸载；
      // 若宿主安装器报已存在，再按 README 的 remove+add 兜底
      commandArea.value = "dsh plugin --profile web add dsh-promptbox@github:Mougic/dsh-promptbox#" + tag;
      commandWrap.hidden = false;
      targetInput.readOnly = true;
      status.textContent = t("update.backupDone");
      copyButton.focus();
    });
    overlay.content(el("div", { class: "pbx-dialog", attrs: { "data-promptbox-root": "" } }, [
      dialogHead(t("update.title"), t("edit.close"), () => overlay.close()),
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
    }, [el("span", { class: "pbx-entry-icon", attrs: { "aria-hidden": "true" }, text: "💡" }), el("span", { text: this.t("entry.label") })]) as HTMLButtonElement;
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
      }, [el("span", { class: "pbx-entry-icon", attrs: { "aria-hidden": "true" }, text: "💡" })]);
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
      onImportBookmarks: () => this.importBookmarksFlow(),
      onBackupView: () => this.openBackups(),
      onSafeUpdate: () => this.openSafeUpdate(),
        onSyncSettings: () => this.openSyncSettings(),
        syncStatusColor: () => syncStatusColor(this.syncPrefs),
        syncStatusText: () => syncStatusText(this.syncPrefs),
      onReload: () => this.rebuild(),
      onEdit: (card) => this.openEditor(card),
      onInsertText: (card, text, mode) => this.insertText(card, text, { mode, skipVariables: true }),
      toast: (msg, opts) => this.notify(msg, opts),
    };
  }

  /** 校验当前分类：失效则回退；「全部」是合法视图 */
  private ensureActiveCategory(): void {
    const id = this.ui.activeCategoryId;
    if (id === ALL_VIEW) return;
    const categories = this.store.state.categories;
    const valid = Boolean(id) && id !== DELETED_VIEW
      && categories.some((c) => c.id === id && c.kind !== "bookmark-folder");
    if (valid) return;
    this.ui.activeCategoryId = ALL_VIEW;
    saveUI(this.storage, this.ui);
  }

  private openPanel(): void {
    if (this.panel) return;
    // 先快照主输入框选区：面板打开后焦点进搜索框，手动选区就丢了
    const composer = findComposer(this.doc);
    this.panelSelection = composer ? snapshotComposerSelection(composer) : null;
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
    void this.checkMailAutoBackup();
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
  private async insertCard(card: Card, opts: { keepFocus?: boolean } = {}): Promise<boolean> {
    const text = localizedCardPrompt(card, this.locale, this.store.state.cards)
      || cardTitle(card, this.locale, this.store.state.cards);
    return this.insertText(card, text, opts);
  }

  /**
   * 填入文本：普通卡片含需填写变量且允许手动填充时先弹窗（默认值预填、
   * 单选下拉、实时预览）；系统宏 {{$date}}/{{$time}} 自动填不弹窗，
   * manualVars=false 时其余占位原样填入、宏仍自动填。
   * 预览界面传 skipVariables + 明确 mode，直接填入原文占位（宏也不替换，
   * 与预览所见一致）。写入校验用规范化包含判定，失败先延迟复检一次，
   * 已在场报成功不复制，真失败才剪贴板兜底。
   */
  private async insertText(
    card: Card,
    rawText: string,
    opts: { keepFocus?: boolean; mode?: "append" | "replace"; skipVariables?: boolean } = {},
  ): Promise<boolean> {
    const composer = findComposer(this.doc);
    if (!composer) {
      const copied = await copyTextToClipboard(rawText, this.doc);
      this.notify(this.t(copied ? "toast.insertCopied" : "toast.composerMissing"));
      if (copied && !opts.keepFocus) this.panel?.overlay.close();
      return copied;
    }
    // 选区快照：面板内插入用开面板时的快照；快捷条等场景此刻焦点还在输入框，现取
    const selection = this.panel && !opts.keepFocus
      ? this.panelSelection
      : snapshotComposerSelection(composer);
    let text = rawText;
    let varValues: Record<string, string> | null = null;
    let varSpecs: VariableSpec[] = [];
    // {{$selection}} 与扩展同口径（B2）：输入框手动选区快照优先，其次页面选区
    const selectionText = selection?.selectedText
      || this.doc.getSelection?.()?.toString()
      || "";
    if (!opts.skipVariables) {
      varSpecs = promptableVariables(text);
      const mustPrompt = varSpecs.length > 0
        && (card.manualVars !== false || varSpecs.some((v) => v.required));
      if (mustPrompt) {
        varValues = await this.askVariables(card, text, varSpecs, selectionText);
        if (!varValues) return false;
        text = fillVariables(text, varValues, new Date(), selectionText);
      } else {
        // 无需填写变量或 manualVars=false：只自动填系统宏，其余占位原样
        text = applySystemMacros(text, new Date(), selectionText);
      }
    }
    // 收尾统一口径：剥秘密注释、{cursor} 落点、Profile 前缀（预览原文填入同样生效，
    // 但预览不替换变量/宏的既有语义不变）
    const finalized = finalizeInsertText(text, {
      profile: this.ui.profilePrefix,
      profileEnabled: this.ui.profileEnabled,
    });
    text = finalized.text;
    const cursorOffset = finalized.cursorOffset;
    const mode = opts.mode ?? (opts.keepFocus
      ? (composerIsEmpty(composer) ? "replace" : "append")
      : await this.decideInsertMode(composer));
    if (!mode) return false;
    const existingBefore = composerText(composer);
    let result = insertIntoComposer(composer, text, mode, selection, cursorOffset);
    if (!result.ok) {
      // 延迟复检：宿主编辑器可能异步重渲染，稍等再读一次；
      // 插入文本已在场（规范化判定）报成功，绝不复制兜底误报失败
      await new Promise((resolve) => window.setTimeout(resolve, 350));
      const again = findComposer(this.doc) || composer;
      if (composerContainsInserted(again, text, existingBefore)) {
        result = { via: "recheck", ok: true, degraded: result.degraded };
      }
    }
    if (!result.ok) {
      const copied = await copyTextToClipboard(text, this.doc);
      this.notify(this.t(copied ? "toast.insertCopied" : "toast.insertFail"));
      if (copied && !opts.keepFocus) this.panel?.overlay.close();
      return copied;
    }
    if (varValues) {
      // 与默认值相同的值不记记忆，卡片默认值改了能跟随
      const toRemember = { ...varValues };
      for (const spec of varSpecs) {
        if (spec.defaultValue !== undefined && toRemember[spec.name] === spec.defaultValue) {
          delete toRemember[spec.name];
        }
      }
      saveVarMemory(this.storage, card.id, toRemember);
    }
    this.store.recordUsage(card.id);
    // 降级赋值（撤销栈路径未生效）如实提示，不假装一切正常
    this.notify(this.t(result.degraded ? "toast.insertDegraded" : "toast.inserted"));
    if (opts.keepFocus) {
      // 点击快捷卡片后输入框保持聚焦，快捷区按源卡固定/频率刷新
      try { (composer.el as HTMLElement).focus(); } catch { /* 忽略 */ }
      this.hideQuickStrip();
      const again = findComposer(this.doc);
      if (again) this.showQuickStrip(again.el as HTMLElement);
    } else {
      this.panel?.overlay.close();
    }
    return true;
  }

  private async decideInsertMode(composer: Composer): Promise<"replace" | "append" | null> {
    if (composerIsEmpty(composer)) return "replace";
    if (draftConflictActive(this.ui)) return this.ui.draftConflictPolicy === "append" ? "append" : "replace";
    return this.askDraftConflict();
  }

  /**
   * 变量填充弹窗：记忆值 > 默认值预填；单选变量用苹果下拉；
   * 底部实时预览填好后的全文（系统宏已替换）。全部填完才能填入，
   * 取消/Esc 不填入也不计次。
   */
  private askVariables(
    card: Card,
    fullText: string,
    specs: VariableSpec[],
    selectionText = "",
  ): Promise<Record<string, string> | null> {
    const t = this.t;
    const remembered = loadVarMemory(this.storage, card.id);
    return new Promise((resolve) => {
      let settled = false;
      const overlay = openOverlay({
        label: t("var.title"),
        onClose: () => { if (!settled) resolve(null); },
      });
      const preview = el("div", { class: "pbx-var-preview", attrs: { "aria-live": "polite" } });
      interface Field { spec: VariableSpec; read: () => string; focus: () => void; node: HTMLElement }
      const fields: Field[] = [];
      const currentValues = (): Record<string, string> => {
        const values: Record<string, string> = {};
        for (const field of fields) values[field.spec.name] = field.read();
        return values;
      };
      const syncPreview = () => {
        preview.textContent = finalizeInsertText(
          fillVariables(fullText, currentValues(), new Date(), selectionText),
          { profile: this.ui.profilePrefix, profileEnabled: this.ui.profileEnabled },
        ).text;
      };
      for (const spec of specs) {
        if (spec.kind === "choice" && spec.options?.length) {
          const initial = spec.options.includes(remembered[spec.name])
            ? remembered[spec.name]
            : spec.options[0];
          const select = appleSelect({
            label: spec.name,
            options: spec.options.map((option) => ({ value: option, label: option })),
            value: initial,
            onChange: syncPreview,
          });
          fields.push({
            spec,
            read: () => select.value,
            focus: () => select.root.focus(),
            node: el("div", { class: "pbx-var-field" }, [
              el("label", { class: "pbx-label", text: spec.required ? `${spec.name} *` : spec.name }),
              select.root,
            ]),
          });
        } else {
          const input = el("input", {
            class: "pbx-input",
            attrs: { type: "text", placeholder: spec.name, "aria-label": spec.name },
          }) as HTMLInputElement;
          input.value = remembered[spec.name] || spec.defaultValue || "";
          input.addEventListener("input", syncPreview);
          input.addEventListener("keydown", (ev) => {
            if (ev.key === "Enter") { ev.preventDefault(); submit(); }
          });
          fields.push({
            spec,
            read: () => input.value,
            focus: () => input.focus(),
            node: el("div", { class: "pbx-var-field" }, [
              el("label", { class: "pbx-label", text: spec.required ? `${spec.name} *` : spec.name }),
              input,
            ]),
          });
        }
      }
      const error = el("div", { class: "pbx-error" });
      const finish = (value: Record<string, string> | null) => {
        settled = true;
        resolve(value);
        overlay.close();
      };
      const submit = () => {
        const values = currentValues();
        // 必填拦截（B9）：只有 {{变量!}} 空填拦截，普通变量可留空
        const missing = missingRequiredVariables(specs, values);
        if (missing.length) {
          error.textContent = t("var.requiredNamed", { names: missing.join("、") });
          fields.find((f) => f.spec.name === missing[0])?.focus();
          return;
        }
        finish(values);
      };
      const head = dialogHead(t("var.title"), t("edit.close"), () => finish(null));
      // 标题旁加变量帮助按钮（插在关闭钮之前）
      try {
        head.insertBefore(variableHelpButton(t), head.lastElementChild);
      } catch {
        head.append(variableHelpButton(t));
      }
      syncPreview();
      overlay.content(el("div", { class: "pbx-dialog", attrs: { "data-promptbox-root": "" } }, [
        head,
        el("div", { class: "pbx-dialog-body" }, [
          el("p", { class: "pbx-sub", text: t("var.hint") }),
          ...fields.map((field) => field.node),
          el("div", { class: "pbx-var-field" }, [
            el("label", { class: "pbx-label", text: t("var.preview") }),
            preview,
          ]),
          error,
        ]),
        el("div", { class: "pbx-dialog-foot" }, [
          el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("edit.cancel"), on: { click: () => finish(null) } }),
          el("button", { class: "pbx-btn pbx-btn-primary", attrs: { type: "button" }, text: t("var.fill"), on: { click: submit } }),
        ]),
      ]));
      setTimeout(() => fields[0]?.focus(), 0);
    });
  }

  // 输入框已有内容：询问追加/替换（含「本次会话不再询问」，5 分钟内复用）
  private askDraftConflict(): Promise<"replace" | "append" | null> {
    return new Promise((resolve) => {
      let settled = false;
      const remember = appleToggle({ label: this.t("draft.noMoreAsk"), checked: false });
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
        dialogHead(this.t("draft.conflictTitle"), this.t("edit.close"), () => overlay.close()),
        el("div", { class: "pbx-dialog-body" }, [
          el("p", { class: "pbx-sub", text: this.t("draft.conflictBody") }),
          remember.root,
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
    // 编辑正文与列表/填入同源：收藏副本正文为空时回退源卡，避免编辑页空白
    const resolved = card ? { ...card, prompt: localizedCardPrompt(card, this.locale, this.store.state.cards) } : null;
    openEditorDialog(
      {
        t: this.t,
        store: this.store,
        locale: this.locale,
        ui: this.ui,
        saveUI: () => saveUI(this.storage, this.ui),
        categories: () => this.store.state.categories.filter((c) => c.builtin !== "all" && c.kind !== "bookmark-folder"),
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
      { card: resolved, titleKey: card ? "edit.title.edit" : "edit.title.add" },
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
        categories: () => this.store.state.categories.filter((c) => c.builtin !== "all" && c.kind !== "bookmark-folder"),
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
    // 正文为空：直接填标准模板骨架，不走 AI、不报错
    if (!input.trim()) return { text: promptTemplate("", this.locale), via: "template" };
    try {
      const res = await fetch(POLISH_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: input, locale: this.locale }),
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
    return polishLocally(input, this.locale);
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

  /**
   * 本地邮件路由请求：绝对路径失败（fetch 抛错或 404）时按页面子路径前缀
   * 拼候选路径重试一次（宿主子路径部署）。每次尝试记入诊断（不含授权码/请求体）。
   * 客户端超时用 AbortController：超时抛 TimeoutError 且不再换候选路径重试
   * （宿主已在处理/挂起时重试只会雪上加霜），界面按 timeout 分类提示。
   */
  private async mailFetch(
    path: string,
    init?: RequestInit,
    timeoutMs: number = MAIL_CLIENT_ROUTE_TIMEOUT_MS,
  ): Promise<Response> {
    const candidates = this.mailRoutePrefix
      ? [...new Set([`${this.mailRoutePrefix}${path}`, path])]
      : routeCandidates(path, typeof location === "undefined" ? "/" : location.pathname);
    let lastError: unknown = null;
    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i];
      const controller = new AbortController();
      let timedOut = false;
      const timer = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);
      try {
        const res = await fetch(candidate, { ...init, signal: controller.signal });
        this.noteMailAttempt({ at: new Date().toISOString(), path: candidate, status: res.status });
        if (res.ok && candidate !== path) {
          this.mailRoutePrefix = candidate.slice(0, candidate.length - path.length);
        }
        if (res.status === 404 && i < candidates.length - 1) continue;
        this.mailLast = { ...this.mailLast, status: res.status };
        return res;
      } catch (error: any) {
        const failure = timedOut
          ? Object.assign(new Error("MAIL_CLIENT_TIMEOUT"), { name: "TimeoutError" })
          : error;
        lastError = failure;
        this.noteMailAttempt({
          at: new Date().toISOString(),
          path: candidate,
          errorName: failure?.name ? String(failure.name) : "Error",
        });
        if (timedOut) break;
      } finally {
        window.clearTimeout(timer);
      }
    }
    throw lastError instanceof Error ? lastError : new Error("MAIL_ROUTE_UNREACHABLE");
  }

  private noteMailAttempt(attempt: MailAttempt): void {
    this.mailAttempts = [...this.mailAttempts, attempt].slice(-20);
  }

  private noteMailSendAttempt(attempt: MailSendAttempt): void {
    this.mailSendAttempts = [...this.mailSendAttempts, attempt].slice(-20);
  }

  /** 给最近一次尝试补上 host 返回的固定错误 code（诊断用） */
  private noteMailCode(code?: string): void {
    if (!code) return;
    this.mailLast = { ...this.mailLast, code };
    const last = this.mailAttempts[this.mailAttempts.length - 1];
    if (last) last.code = code;
  }

  /** 探活：区分路径不可达 / 路由未注册 / guard 拦截 / 邮件组件未装（结果只作初始状态与诊断） */
  private async probeMailRoute(): Promise<RouteProbeCategory> {
    try {
      const res = await this.mailFetch(MAIL_HEALTH_PATH);
      const data = await res.json().catch(() => null);
      if (!res.ok) this.noteMailCode(data?.code);
      const category = classifyRouteProbe({
        threw: false,
        status: res.status,
        mailAvailable: data?.mailAvailable,
      });
      this.mailProbeCategory = category;
      this.mailLast = { ...this.mailLast, status: res.status };
      return category;
    } catch {
      this.mailProbeCategory = "unreachable";
      return "unreachable";
    }
  }

  /** 发送邮箱：在弹出的对话框里确认收件邮箱，由 host 侧 SMTP 发出 md+json 两份备份。 */
  private openMailDialog(): void {
    const t = this.t;
    this.mailAttempts = [];
    this.mailSendAttempts = [];
    this.mailProbeCategory = undefined;
    this.mailLast = {};
    const overlay = openOverlay({ label: t("mail.title"), onClose: () => this.panel?.view.render() });

    const toInput = el("input", { class: "pbx-input", attrs: { type: "email", placeholder: t("mail.toPlaceholder"), "aria-label": t("mail.to") } }) as HTMLInputElement;
    const hostInput = el("input", { class: "pbx-input", attrs: { type: "text", placeholder: "smtp.example.com", "aria-label": t("mail.smtpHost") } }) as HTMLInputElement;
    const portInput = el("input", { class: "pbx-input", attrs: { type: "number", placeholder: "465", "aria-label": t("mail.smtpPort") } }) as HTMLInputElement;
    const userInput = el("input", { class: "pbx-input", attrs: { type: "email", placeholder: t("mail.smtpUser"), "aria-label": t("mail.smtpUser") } }) as HTMLInputElement;
    const passInput = el("input", { class: "pbx-input", attrs: { type: "password", placeholder: t("mail.smtpPass"), "aria-label": t("mail.smtpPass") } }) as HTMLInputElement;
    const secureToggle = appleToggle({ label: t("mail.secure"), checked: true });
    const rememberToggle = appleToggle({ label: t("mail.remember"), checked: false });
    const useSavedToggle = appleToggle({ label: t("mail.useSaved"), checked: false });
    // 状态只留一处：探活、发送中、成功、失败共用同一行，分色区分
    // （成功绿、失败红、进行中蓝），不再顶部绿字+底部红字重复
    const status = el("div", {
      class: "pbx-mail-status is-info",
      attrs: { role: "status", "aria-live": "polite" },
      text: t("mail.routeChecking"),
    });
    const setStatus = (text: string, tone: "success" | "error" | "info" | "" = "") => {
      status.textContent = text;
      status.className = `pbx-mail-status${tone ? ` is-${tone}` : ""}`;
    };
    const setProbeStatus = (category: RouteProbeCategory) => {
      setStatus(routeCategoryMessage(t, category), category === "ok" ? "success" : "error");
    };
    const portHint = el("p", { class: "pbx-sub", attrs: { role: "status" } });
    const sendBtn = el("button", { class: "pbx-btn pbx-btn-primary", attrs: { type: "button" }, text: t("mail.send") });
    const testBtn = el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("mail.test") });
    const copyDiagBtn = el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("mail.copyDiag") });
    const savedHint = el("p", { class: "pbx-sub" });

    const field = (label: string, control: HTMLElement) => el("div", { class: "pbx-field" }, [
      el("label", { class: "pbx-label", text: label }), control,
    ]);

    // 常见服务商预设：只填服务器信息，授权码始终由用户输入
    const presets = [
      { value: "qq", label: t("mail.presetQq"), host: "smtp.qq.com", port: "465", secure: true },
      { value: "163", label: t("mail.preset163"), host: "smtp.163.com", port: "465", secure: true },
      { value: "126", label: t("mail.preset126"), host: "smtp.126.com", port: "465", secure: true },
      { value: "gmail", label: "Gmail", host: "smtp.gmail.com", port: "587", secure: false },
      { value: "outlook", label: "Outlook", host: "smtp.office365.com", port: "587", secure: false },
      { value: "custom", label: t("mail.presetCustom"), host: "", port: "", secure: true },
    ];
    const presetSelect = appleSelect({
      label: t("mail.preset"),
      options: presets.map((item) => ({ value: item.value, label: item.label })),
      value: "qq",
      onChange: (value) => {
        const item = presets.find((preset) => preset.value === value);
        if (!item || item.value === "custom") return;
        hostInput.value = item.host;
        portInput.value = item.port;
        secureToggle.setChecked(item.secure);
      },
    });
    hostInput.value = presets[0].host;
    portInput.value = presets[0].port;

    // 端口/SSL 联动：端口变为 465 自动开 SSL、变为 587 自动关，只在变为该值的那一刻
    // 联动一次（之后用户手动改 SSL 不会被反复覆盖；预设/已保存配置的程序化赋值不触发）
    let prevPort = portInput.value;
    let portHintTimer: number | null = null;
    portInput.addEventListener("input", () => {
      const value = portInput.value.trim();
      const became = value !== prevPort ? value : "";
      prevPort = value;
      const wantSecure = became === "465" ? true : became === "587" ? false : null;
      if (wantSecure === null || secureToggle.checked === wantSecure) return;
      secureToggle.setChecked(wantSecure);
      portHint.textContent = t("mail.portSecureLinked");
      if (portHintTimer !== null) window.clearTimeout(portHintTimer);
      portHintTimer = window.setTimeout(() => { portHint.textContent = ""; }, 3000);
    });

    // 自动发送频率：存备份记录，默认关闭
    const rec0 = loadBackupRecord(this.storage);
    const autoSelect = appleSelect({
      label: t("mail.autoFreq"),
      options: [
        { value: "off", label: t("mail.autoOff") },
        { value: "daily", label: t("mail.autoDaily") },
        { value: "weekly", label: t("mail.autoWeekly") },
        { value: "monthly", label: t("mail.autoMonthly") },
      ],
      value: rec0.mailAutoFrequency || "off",
      onChange: (value) => {
        const rec = loadBackupRecord(this.storage);
        rec.mailAutoFrequency = value as MailAutoFrequency;
        try { this.storage.setItem(BACKUP_KEY, JSON.stringify(rec)); } catch { /* 忽略 */ }
      },
    });
    const autoLast = el("p", { class: "pbx-sub", text: rec0.mailAutoFailAt
      ? t("mail.autoFailedAt", { time: formatTime(rec0.mailAutoFailAt, this.locale) })
      : rec0.lastMailBackupAt
        ? t("mail.autoLast", { time: formatTime(rec0.lastMailBackupAt, this.locale) })
        : t("mail.autoNever") });

    const savedBox = el("div", { class: "pbx-field" }, [useSavedToggle.root, savedHint]);
    const manualBox = el("div", {}, [
      field(t("mail.preset"), presetSelect.root),
      el("div", { class: "pbx-row pbx-mail-grid" }, [
        field(t("mail.smtpHost"), hostInput),
        field(t("mail.smtpPort"), portInput),
      ]),
      field(t("mail.smtpUser"), userInput),
      field(t("mail.smtpPass"), passInput),
      secureToggle.root,
      portHint,
      rememberToggle.root,
      el("p", { class: "pbx-sub", text: t("mail.passHint") }),
    ]);

    let saved: { configured: boolean; to?: string; host?: string; port?: number; secure?: boolean; user?: string } = { configured: false };
    const syncMode = () => {
      const useSaved = saved.configured && useSavedToggle.checked;
      savedBox.style.display = saved.configured ? "" : "none";
      manualBox.style.display = useSaved ? "none" : "";
    };
    syncMode();
    useSavedToggle.root.addEventListener("click", () => setTimeout(syncMode, 0));

    // 打开弹窗先探活（区分路由故障类别），再读已保存设置（授权码不出宿主）。
    // 路由不通时发送按钮仍可点，错误信息按类别明确给出，不笼统让用户重启。
    void (async () => {
      const category = await this.probeMailRoute();
      setProbeStatus(category);
      try {
        const res = await this.mailFetch(MAIL_CONFIG_PATH);
        if (!res.ok) {
          this.noteMailCode((await res.json().catch(() => null))?.code);
          return;
        }
        // 健康接口 404 但配置接口通：旧版宿主没有健康接口，路由其实是通的
        if (category === "not-registered") {
          this.mailProbeCategory = "ok";
          setProbeStatus("ok");
        }
        const data = await res.json();
        if (!data || data.configured !== true) return;
        saved = data;
        savedHint.textContent = t("mail.savedAs", { user: String(data.user || ""), host: String(data.host || "") });
        hostInput.value = String(data.host || "");
        portInput.value = data.port ? String(data.port) : "";
        prevPort = portInput.value;
        userInput.value = String(data.user || "");
        secureToggle.setChecked(data.secure !== false);
        rememberToggle.setChecked(true);
        if (data.to) toInput.value = String(data.to);
        useSavedToggle.setChecked(true);
      } catch {
        /* 配置接口不可用：保留手动填写，状态行已说明探活类别 */
      } finally {
        syncMode();
      }
    })();

    const setBusy = (busy: boolean) => {
      sendBtn.disabled = busy;
      testBtn.disabled = busy;
      presetSelect.setDisabled(busy);
    };

    const runSend = async (test: boolean) => {
      const to = toInput.value.trim();
      if (!isEmail(to)) {
        setStatus(t("mail.badTo"), "error");
        toInput.focus();
        return;
      }
      const useSaved = saved.configured && useSavedToggle.checked;
      const smtp: SmtpSettings | undefined = useSaved ? undefined : {
        host: hostInput.value.trim(),
        port: Number(portInput.value),
        secure: secureToggle.checked,
        user: userInput.value.trim(),
        pass: passInput.value.replace(/\s+/g, ""),
      };
      if (!useSaved && (!smtp || !smtp.host || !smtp.user || !smtp.pass || !Number.isInteger(smtp.port))) {
        setStatus(t("mail.badSmtp"), "error");
        return;
      }
      if (smtp && ((smtp.port === 465 && !smtp.secure) || (smtp.port === 587 && smtp.secure))) {
        setStatus(t("mail.errTlsCombo"), "error");
        return;
      }
      setBusy(true);
      setStatus(t(test ? "mail.testing" : "mail.sending"), "info");
      try {
        // 勾选「记住」：发送/验证前先保存，保存失败明确提示且不继续
        // （修自动备份永远无配置：以前发送成功才存，路由不通时永远存不上）
        if (!useSaved && smtp && rememberToggle.checked) {
          const savedResult = await this.saveMailConfig(to, smtp);
          if (!savedResult.ok) {
            // 保存失败按本次保存尝试的真实原因分类，绝不借用探活结果
            setStatus(mailFailureMessage(t, savedResult.kind) || t("mail.saveFailed"), "error");
            return;
          }
          saved = {
            configured: true, to,
            host: smtp.host, port: smtp.port, secure: smtp.secure, user: smtp.user,
          };
          savedHint.textContent = t("mail.savedAs", { user: smtp.user, host: smtp.host });
          syncMode();
        }
        const result = await this.sendMailBackup(to, smtp, useSaved, test);
        if (!result.ok) {
          // 失败红字 + 本次尝试的真实分类（HTTP status/code），可复制诊断
          setStatus(mailFailureMessage(t, result.kind, result.status, result.code), "error");
          return;
        }
        if (test) {
          this.clearMailAutoFailureState();
          setStatus(t("mail.verified"), "success");
          return;
        }
        let rec = loadBackupRecord(this.storage);
        rec = recordExport(this.storage, rec, "md");
        rec = recordExport(this.storage, rec, "json");
        rec.lastMailBackupAt = Date.now();
        rec = clearMailAutoFailure(rec); // 手动发送成功清除自动失败退避
        try { this.storage.setItem(BACKUP_KEY, JSON.stringify(rec)); } catch { /* 忽略 */ }
        // 成功明确绿色提示并保留弹窗，用户确认后自行关闭，不静默消失
        setStatus(t("mail.sent", { to }), "success");
        this.notify(t("mail.sent", { to }));
      } catch (error: any) {
        // sendMailBackup 已分阶段返回结果；走到这里的是保存配置等意外抛错。
        // 只有带 stage 的才按阶段分类，无 stage 绝不冒充通道不可达。
        const stage = mailErrorStage(error);
        const kind = stage
          ? classifyMailSendFailure({ threw: true, stage, errorName: error?.name })
          : "send-failed";
        const diag = sanitizeMailDiagnosticError(error);
        this.noteMailSendAttempt({
          at: new Date().toISOString(), test, ok: false, kind, stage, ...diag,
        });
        setStatus(mailFailureMessage(t, kind), "error");
      } finally {
        setBusy(false);
      }
    };

    sendBtn.addEventListener("click", () => void runSend(false));
    testBtn.addEventListener("click", () => void runSend(true));

    // 复制诊断：探活类别、发送尝试结果（时间/结果/status/code/错误名）、
    // 路由尝试、端口/SSL/预设；不含授权码，邮箱打码
    copyDiagBtn.addEventListener("click", async () => {
      const diag = {
        title: t("mail.diagTitle"),
        version: PLUGIN_VERSION_STRING,
        at: new Date().toISOString(),
        category: this.mailProbeCategory || "unknown",
        probeCategory: this.mailProbeCategory || "unknown",
        lastStatus: this.mailLast.status ?? null,
        lastCode: this.mailLast.code ?? null,
        sendAttempts: this.mailSendAttempts,
        lastSend: this.mailSendAttempts[this.mailSendAttempts.length - 1] || null,
        attempts: this.mailAttempts,
        pagePath: typeof location === "undefined" ? "" : location.pathname,
        routePrefix: this.mailRoutePrefix || null,
        smtp: {
          preset: presetSelect.value,
          host: hostInput.value.trim(),
          port: Number(portInput.value) || null,
          secure: secureToggle.checked,
          user: maskEmail(userInput.value.trim()),
          useSaved: saved.configured && useSavedToggle.checked,
          remember: rememberToggle.checked,
        },
        to: maskEmail(toInput.value.trim()),
      };
      try {
        await navigator.clipboard.writeText(JSON.stringify(diag, null, 2));
        this.notify(t("mail.diagCopied"));
      } catch {
        this.notify(t("toast.copyFail"));
      }
    });

    overlay.content(el("div", { class: "pbx-dialog", attrs: { "data-promptbox-root": "" } }, [
      dialogHead(t("mail.title"), t("edit.close"), () => overlay.close()),
      el("div", { class: "pbx-dialog-body" }, [
        el("p", { class: "pbx-sub", text: t("mail.hint") }),
        field(t("mail.to"), toInput),
        savedBox,
        manualBox,
        field(t("mail.autoFreq"), autoSelect.root),
        el("p", { class: "pbx-sub", text: t("mail.autoHint") }),
        autoLast,
        status,
      ]),
      el("div", { class: "pbx-dialog-foot" }, [
        el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("edit.cancel"), on: { click: () => overlay.close() } }),
        copyDiagBtn,
        testBtn,
        sendBtn,
      ]),
    ]));
  }

  /**
   * 发备份邮件（或仅验证连接）：verifyOnly 时 host 只做 transport.verify，不发信，
   * 且客户端不生成备份快照（异常卡片不能挡住验证连接）。
   * 分阶段：export 生成备份 → encode base64 → serialize 请求体 → fetch 发请求；
   * fetch 前失败分类 export-failed，fetch 本身抛错才分类 unreachable/timeout。
   * 所有结果都在此记入诊断（stage + 脱敏错误），不向外抛错。
   */
  private async sendMailBackup(
    to: string,
    smtp: SmtpSettings | undefined,
    useSaved: boolean,
    verifyOnly: boolean,
  ): Promise<{ ok: boolean; status: number; code?: string; kind?: MailFailureKind; stage?: MailSendStage }> {
    const t = this.t;
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    let body: string;
    try {
      const attachments = prepareMailAttachments({
        verifyOnly,
        stamp,
        testBody: t("mail.testBody", { version: PLUGIN_VERSION_STRING }),
        snapshot: () => this.snapshotContent(),
      });
      body = serializeMailPayload({
        to,
        subject: t("mail.subject", { stamp }),
        text: t("mail.body", { version: PLUGIN_VERSION_STRING }),
        attachments,
        smtp,
        useSaved,
        verifyOnly,
      });
    } catch (error: any) {
      const stage = mailErrorStage(error) || "export";
      const kind = classifyMailSendFailure({ threw: true, stage, errorName: error?.name });
      this.noteMailSendAttempt({
        at: new Date().toISOString(), test: verifyOnly, ok: false, kind, stage,
        ...sanitizeMailDiagnosticError(error),
      });
      return { ok: false, status: 0, kind, stage };
    }
    let res: Response;
    try {
      res = await this.mailFetch(MAIL_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      }, MAIL_CLIENT_SEND_TIMEOUT_MS);
    } catch (error: any) {
      // 只有 fetch 本身抛错才可能是通道不可达/超时
      const kind = classifyMailSendFailure({ threw: true, stage: "fetch", errorName: error?.name });
      this.noteMailSendAttempt({
        at: new Date().toISOString(), test: verifyOnly, ok: false, kind, stage: "fetch",
        ...sanitizeMailDiagnosticError(error),
      });
      return { ok: false, status: 0, kind, stage: "fetch" };
    }
    if (res.ok) {
      this.noteMailSendAttempt({ at: new Date().toISOString(), test: verifyOnly, ok: true, stage: "fetch", status: res.status });
      return { ok: true, status: res.status, stage: "fetch" };
    }
    const data = await res.json().catch(() => null);
    this.noteMailCode(data?.code);
    const kind = classifyMailSendFailure({ status: res.status, code: data?.code, stage: "fetch" });
    this.noteMailSendAttempt({
      at: new Date().toISOString(), test: verifyOnly, ok: false,
      kind, stage: "fetch", status: res.status, code: data?.code,
    });
    return { ok: false, status: res.status, code: data?.code, kind, stage: "fetch" };
  }

  /** 手动验证/发送成功后清除自动备份失败退避状态 */
  private clearMailAutoFailureState(): void {
    const rec = loadBackupRecord(this.storage);
    const next = clearMailAutoFailure(rec);
    if (next === rec) return;
    try { this.storage.setItem(BACKUP_KEY, JSON.stringify(next)); } catch { /* 忽略 */ }
  }

  private mailAutoChecking = false;

  /**
   * 自动邮件备份：到期且已保存发件设置时在启动/开面板时补发。
   * 失败退避：记录失败时间与原因，当天只提示一次、不再重试，次日再试；
   * 自动或手动发送成功清除失败状态。失败不刷屏。
   */
  private async checkMailAutoBackup(): Promise<void> {
    if (this.mailAutoChecking) return;
    const rec = loadBackupRecord(this.storage);
    if (!shouldAttemptMailAuto(rec, Date.now())) return;
    this.mailAutoChecking = true;
    const fail = (reason: string, message: string) => {
      const next = recordMailAutoFailure(loadBackupRecord(this.storage), reason);
      try { this.storage.setItem(BACKUP_KEY, JSON.stringify(next)); } catch { /* 忽略 */ }
      this.notify(message);
    };
    try {
      const res = await this.mailFetch(MAIL_CONFIG_PATH);
      const data = res.ok ? await res.json().catch(() => null) : null;
      if (!data || data.configured !== true || !data.to) {
        if (!res.ok) {
          const code = (await res.json().catch(() => null))?.code;
          fail(classifyMailSendFailure({ status: res.status, code }), this.t("mail.autoFailed"));
        } else {
          fail("no-saved-config", this.t("mail.autoNoConfig"));
        }
        return;
      }
      const result = await this.sendMailBackup(String(data.to), undefined, true, false);
      if (!result.ok) {
        // 导出失败单独记录原因（export-failed），退避口径不变：当天只提示一次
        fail(
          result.kind || result.code || "send-failed",
          result.kind === "export-failed" ? this.t("mail.errExportFailed") : this.t("mail.autoFailed"),
        );
        return;
      }
      let next = loadBackupRecord(this.storage);
      next.lastMailBackupAt = Date.now();
      next = clearMailAutoFailure(next);
      try { this.storage.setItem(BACKUP_KEY, JSON.stringify(next)); } catch { /* 忽略 */ }
      this.notify(this.t("mail.autoSent"));
    } catch (error: any) {
      // sendMailBackup 已分阶段返回、不抛错；这里只剩读配置的 fetch 抛错（fetch 阶段）
      const stage = mailErrorStage(error) || "fetch";
      const kind = classifyMailSendFailure({ threw: true, stage, errorName: error?.name });
      this.noteMailSendAttempt({
        at: new Date().toISOString(), test: false, ok: false, kind, stage,
        ...sanitizeMailDiagnosticError(error),
      });
      fail(kind, this.t("mail.autoFailed"));
    } finally {
      this.mailAutoChecking = false;
    }
  }

  /** 把发件设置交给宿主保存（授权码不落浏览器存储）；失败按本次尝试真实分类 */
  private async saveMailConfig(
    to: string,
    smtp: SmtpSettings,
  ): Promise<{ ok: boolean; status?: number; code?: string; kind?: MailFailureKind; stage?: MailSendStage }> {
    let body: string;
    try {
      body = serializeMailPayload({ to, smtp });
    } catch {
      // 序列化失败与通道无关，不误报路径不可达
      return { ok: false, kind: "send-failed", stage: "serialize" };
    }
    try {
      const res = await this.mailFetch(MAIL_CONFIG_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });
      if (res.ok) return { ok: true, status: res.status };
      const code = (await res.json().catch(() => null))?.code;
      this.noteMailCode(code);
      return { ok: false, status: res.status, code, kind: classifyMailSendFailure({ status: res.status, code, stage: "fetch" }), stage: "fetch" };
    } catch (error: any) {
      return { ok: false, kind: classifyMailSendFailure({ threw: true, stage: "fetch", errorName: error?.name }), stage: "fetch" };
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

  /** 导入浏览器收藏夹 HTML：解析 → 预览计数确认 → 入库（按网址去重，超 5 级平铺） */
  private importBookmarksFlow(): void {
    const input = el("input", { attrs: { type: "file", accept: ".html,.htm,text/html" } });
    input.style.display = "none";
    this.doc.body.append(input);
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) return;
      if (file.size > MAX_FILE_BYTES) {
        this.notify(this.t("toast.importFail"));
        return;
      }
      const text = await file.text();
      const parsed = parseBookmarksHtml(text);
      if (!parsed.links.length && !parsed.folders.length) {
        this.notify(this.t("toast.importFail"));
        return;
      }
      const existingUrls: Set<string> = new Set((this.store.state.links || []).map((l: any) => String(l.url)));
      const existingPaths: Set<string> = new Set();
      for (const cat of this.store.state.categories) {
        if (cat.kind !== "bookmark-folder") continue;
        const names = [cat.name];
        let cur = cat;
        const seen = new Set([cat.id]);
        while (cur.parentId && !seen.has(cur.parentId)) {
          const parent = this.store.state.categories.find((c) => c.id === cur.parentId);
          if (!parent) break;
          names.unshift(parent.name);
          seen.add(parent.id);
          cur = parent;
        }
        existingPaths.add(names.join("\u0001"));
      }
      const plan = planBookmarkImport(parsed, existingUrls, existingPaths);
      const yes = await confirmDialog(
        this.t("bookmarks.import"),
        this.t("bookmarks.preview", {
          folders: plan.folderCount, links: plan.linkCount, skipped: plan.skippedCount,
        }),
        this.t("header.import"), this.t("edit.cancel"),
      );
      if (!yes) return;
      const result = this.store.importBookmarks(parsed);
      this.ui.bookmarksHidden = false;
      this.ui.bookmarksCollapsed = false;
      saveUI(this.storage, this.ui);
      this.notify(this.t("bookmarks.done", {
        folders: result.foldersCreated, links: result.linksAdded, skipped: result.skipped,
      }));
      this.panel?.view.render();
    });
    input.click();
  }

  private async applyImport(text: string, filename: string): Promise<void> {
    const isJson = /\.json$/i.test(filename) || text.trim().startsWith("{");
    let cards: any[] = [];
    let categories: any[] = [];
    let links: any[] = [];
    let tagColors: Record<string, string> = {};
    if (isJson) {
      const parsed = parseJson(text);
      if (!parsed.ok) return this.notify(this.t("toast.importFail"));
      cards = parsed.data!.cards || [];
      categories = parsed.data!.categories || [];
      links = parsed.data!.links || [];
      tagColors = sanitizeTagColors(parsed.data!.ui?.tagColors);
    } else {
      const parsed = parseMarkdown(text);
      cards = parsed.cards || [];
      categories = parsed.categories || [];
      links = parsed.links || [];
      tagColors = sanitizeTagColors(parsed.tagColors);
    }
    if (!cards.length && !links.length && !categories.length) return this.notify(this.t("toast.importFail"));

    const total = cards.length;
    const replace = await confirmDialog(
      this.t("import.title"),
      this.t("import.replaceConfirm", { count: total }),
      this.t("import.replace"),
      this.t("import.merge"),
    );
    const result = this.store.importCards(cards, categories, replace ? "replace" : "merge", links);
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

// UTF-8 文本 → base64 已移至 core/mail.ts（分阶段附件准备共用），此处 re-export 保持兼容
export { bytesToBase64 };

/**
 * 探活类别 → 界面文案。分类键（mail.routeUnreachable 等）由 i18n 补齐前，
 * 回退到 mail.routeDown 并附 category 码，保证几类故障在界面上仍可区分。
 */
export function routeCategoryMessage(t: Translate, category: RouteProbeCategory): string {
  if (category === "ok") return t("mail.routeOk");
  const key = {
    unreachable: "mail.routeUnreachable",
    "not-registered": "mail.routeNotRegistered",
    "guard-blocked": "mail.routeGuardBlocked",
    "mail-unavailable": "mail.routeMailUnavailable",
    "http-error": "mail.routeDown",
  }[category];
  const text = t(key);
  return text === key ? `${t("mail.routeDown")} (${category})` : text;
}

// 发送失败文案映射已移至 core/mail.ts（可单测），此处 re-export 保持兼容
export { mailFailureMessage };
