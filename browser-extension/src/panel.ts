// panel.ts — Shadow DOM 面板组件（content script 浮层与扩展弹窗共用）。
// 数据/逻辑复用 core Store + client/logic；视图为扩展适配层（见 panel-view.ts 说明）。
// 宿主差异只经 PanelHost 注入：content script 填入站点输入框，popup 复制到剪贴板。
// UI 偏好（语言/收藏夹隐藏收起/分类收起/预览上次模式）经 core prefs 存同一
// 存储镜像；备份快照经 core backups。Shadow DOM 隔离，不污染宿主页面。
import type { Store } from "../../src/core/store.ts";
import {
  allTags,
  applySystemMacros,
  cardTitle,
  fillVariables,
  hasLocalizedContent,
  loadVarMemory,
  localizedCardPrompt,
  promptableVariables,
  resolveLocale,
  resolvePreviewSaveMode,
  saveVarMemory,
  searchLinks,
  shouldPromptVars,
  toggleTagSelection,
  visibleCards,
  type VarMemoryStorage,
} from "../../src/client/logic.ts";
import { loadUI, saveUI } from "../../src/core/prefs.ts";
import { buildSyncDiagnostic, ensureDeviceId, loadSyncPrefs, saveSyncPrefs, syncStatusColor } from "../../src/core/sync-prefs.ts";
import { syncFailureMessage } from "../../src/core/sync.ts";
import {
  exchangePairCode, recordSyncRound, runExtLocalSync, runGithubSync, validateDshBaseUrl,
  type SyncRunResult,
} from "../../src/core/sync-client.ts";
import { createBackgroundFetch, syncOriginType } from "./sync-bridge.ts";
import { hasSnapshotForMonth, loadSnapshots, removeSnapshot, saveSnapshot } from "../../src/core/backups.ts";
import { parseBookmarksHtml, planBookmarkImport } from "../../src/core/bookmarks.ts";
import { polishLocally } from "../../src/core/polish.ts";
import { categoryErrorText, panelT, type PanelLocale } from "./panel-i18n.ts";
import {
  batchBarHtml,
  canDropCardOnCategory,
  canReorderCategory,
  cardListHtml,
  categorySiblingIds,
  categoryDeletable,
  categoryEditorHtml,
  categoryPickerHtml,
  categoryRailHtml,
  contextMenuHtml,
  dropdownMenuHtml,
  editorHtml,
  folderLinkCount,
  iconSvg,
  linkListHtml,
  linksForBookmarkView,
  popSheetStack,
  previewHtml,
  pullRefreshShouldTrigger,
  pushSheetStack,
  reorderIds,
  quickStripHtml,
  recentDeletedHtml,
  PANEL_VERSION,
  planSettingsSearch,
  settingsHtml,
  sheetDragShouldClose,
  stepReorderIds,
  swipeOutcome,
  tagChipsForDisplay,
  tagChipsHtml,
  variableFormHtml,
  variablePreviewHtml,
  SWIPE_EDIT_DELETE_WIDTH,
  SWIPE_FAV_WIDTH,
} from "./panel-view.ts";
import {
  LONG_PRESS_MS,
  clampMenuPosition,
  longPressCancelled,
  type ContextMenuItem,
} from "./context-menu.ts";
import { copyTextToClipboard } from "../../src/client/dom.ts";
import { safeCategoryUrl } from "./transfer-ext.ts";
import {
  exportExtJson,
  exportExtMarkdown,
  importIntoStore,
  mdFilename,
  parseImportFile,
} from "./transfer-ext.ts";
import type { InsertOutcome } from "./inject.ts";
import { SITE_ADAPTERS } from "./sites.ts";
import {
  addCustomSite,
  buildMailto,
  escAction,
  loadExtPrefs,
  normalizeHostname,
  removeCustomSite,
  saveExtPrefs,
  toggleSiteDisabled,
  type EntryMode,
  type ExtPrefs,
} from "./ext-prefs.ts";

export interface PanelHost {
  /** 主操作文案：content script 为「填入」，popup 为「复制」 */
  insertLabel: string;
  /** 执行填入/复制；返回结果供面板 Toast 并决定是否关闭 */
  onInsert(text: string, mode: "replace" | "append", card: any): Promise<InsertOutcome>;
  /** 填入成功后请求关闭面板（content script 浮层用；popup 可忽略） */
  onClose?: () => void;
  /** 当前页面选中文本（{{$selection}} 宏；popup 无页面选区可不给） */
  selectionText?: () => string;
  /** 当前页面主机名（设置「在当前网站启用」；popup 从授权页参数带入） */
  currentHost?: string;
  /** 自定义域名预填（授权页） */
  prefillCustomHost?: string;
  /** 入口形态切换即时生效（content 重算吸附；popup 无入口可忽略） */
  onEntryModeChange?: (mode: EntryMode) => void;
  /** 重置入口位置（content 执行） */
  onResetEntryPosition?: () => void;
  /**
   * 申请自定义站点授权：成功返回 true。content 侧打开扩展授权页完成浏览器确认
   * （permissions.request 需扩展页用户手势），返回 "opened"；popup 侧直接申请。
   */
  requestCustomSite?: (host: string) => Promise<boolean | "opened">;
  /** 移除自定义站点：撤销权限 + 注销动态脚本 */
  removeCustomSite?: (host: string) => Promise<void>;
}

// 苹果风视觉：浅灰 #F5F5F7 / 白卡 / 系统蓝 #0071e3 / 语义色小面积点缀；
// 变量驱动，深色模式只换变量值，全部新元素自动适配。
const CSS = `
:host { all: initial; }
* { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Microsoft YaHei", sans-serif; }
.pb-root {
  --pb-bg: #f5f5f7; --pb-surface: #fff; --pb-surface-2: #ececf1; --pb-text: #1d1d1f;
  --pb-muted: #6e6e73; --pb-faint: #86868b; --pb-border: #e5e5ea; --pb-border-strong: #d1d1d6;
  --pb-accent: #0071e3; --pb-accent-soft: #e8f2fd; --pb-green: #248a3d; --pb-red: #d70015;
  --pb-yellow-bg: #fff3cd; --pb-yellow-text: #7a5b00; --pb-menu-bg: rgba(255,255,255,.92);
  --pb-shadow: 0 12px 40px rgba(0,0,0,.28); --pb-card-shadow: 0 1px 3px rgba(0,0,0,.06);
  width: min(680px, 94vw); max-height: min(640px, 88vh); display: flex; flex-direction: column;
  background: var(--pb-bg); color: var(--pb-text); border-radius: 16px; box-shadow: var(--pb-shadow);
  overflow: hidden; font-size: 13px; line-height: 1.45;
  animation: pb-panel-in .22s cubic-bezier(.32,.72,.35,1);
  transform-origin: 50% 0;
}
@keyframes pb-panel-in { from { opacity: 0; transform: scale(.96) translateY(6px); } to { opacity: 1; transform: none; } }
.pb-head { display: flex; gap: 8px; align-items: center; padding: 10px 12px; background: var(--pb-surface); border-bottom: 1px solid var(--pb-border); }
.pb-logo { font-weight: 600; white-space: nowrap; font-size: 14px; }
.pb-search { flex: 1; min-width: 80px; padding: 7px 11px; border: 1px solid var(--pb-border-strong); border-radius: 9px; font-size: 13px; background: var(--pb-bg); color: inherit; outline: none; }
.pb-search:focus { border-color: var(--pb-accent); box-shadow: 0 0 0 3px var(--pb-accent-soft); }
.pb-btn { display: inline-flex; align-items: center; gap: 5px; padding: 6px 13px; border: 1px solid var(--pb-border-strong); border-radius: 9px; background: var(--pb-surface); color: inherit; cursor: pointer; font-size: 13px; white-space: nowrap; text-decoration: none; transition: background .15s, transform .1s; }
.pb-btn:hover { background: var(--pb-surface-2); }
.pb-btn:active { transform: scale(.97); }
.pb-btn.primary { background: var(--pb-accent); border-color: var(--pb-accent); color: #fff; }
.pb-btn.primary:hover { background: #0077ed; }
.pb-btn.danger { color: var(--pb-red); border-color: #f3c2c8; }
.pb-btn[disabled] { opacity: .45; cursor: default; }
.pb-btn.is-active { background: var(--pb-accent); border-color: var(--pb-accent); color: #fff; }
.pb-icon-btn { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; border: 1px solid var(--pb-border-strong); border-radius: 9px; background: var(--pb-surface); color: var(--pb-muted); cursor: pointer; transition: background .15s, color .15s, transform .1s; flex-shrink: 0; }
.pb-icon-btn:hover { background: var(--pb-surface-2); color: var(--pb-text); }
.pb-icon-btn:active { transform: scale(.94); }
.pb-icon-svg { display: block; flex-shrink: 0; }
.pb-quick { display: flex; gap: 6px; align-items: center; padding: 8px 12px 0; overflow-x: auto; scrollbar-width: none; }
.pb-quick::-webkit-scrollbar { display: none; }
.pb-quick-label { color: var(--pb-muted); white-space: nowrap; }
.pb-chip { padding: 4px 11px; border: 1px solid var(--pb-border-strong); border-radius: 999px; background: var(--pb-surface); color: inherit; cursor: pointer; white-space: nowrap; font-size: 12px; transition: border-color .15s, color .15s, transform .1s; }
.pb-chip:hover { border-color: var(--pb-accent); color: var(--pb-accent); }
.pb-chip:active { transform: scale(.96); }
.pb-main { display: flex; flex: 1; min-height: 0; }
.pb-rail { width: 158px; flex-shrink: 0; overflow-y: auto; padding: 8px 5px; border-right: 1px solid var(--pb-border); overscroll-behavior: contain; }
.pb-cat { display: flex; align-items: center; gap: 3px; padding: 6px 8px; border-radius: 8px; cursor: pointer; color: inherit; text-decoration: none; transition: background .13s; -webkit-touch-callout: none; user-select: none; }
.pb-cat:hover { background: var(--pb-surface-2); }
.pb-cat.active { background: var(--pb-accent); color: #fff; }
.pb-cat-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pb-cat-count { color: var(--pb-faint); font-size: 11px; }
.pb-cat.active .pb-cat-count { color: #d6e9fb; }
.pb-cat-link { color: inherit; text-decoration: none; opacity: .75; display: inline-flex; padding: 2px; }
.pb-cat-link:hover { opacity: 1; }
.pb-cat-ext { display: inline-flex; opacity: .6; }
.pb-cat-expand { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; flex-shrink: 0; color: var(--pb-faint); border-radius: 4px; transition: transform .18s; }
.pb-cat-expand.open { transform: rotate(90deg); }
.pb-cat-expand.is-leaf { visibility: hidden; }
.pb-cat-expand.is-icon { color: var(--pb-muted); }
.pb-cat.active .pb-cat-expand.is-icon { color: #d6e9fb; }
.pb-cat.active .pb-cat-expand { color: #d6e9fb; }
.pb-cat-add { color: var(--pb-accent); }
.pb-cat-add .pb-cat-expand { color: var(--pb-accent); }
.pb-rail-sep { height: 1px; background: var(--pb-border); margin: 7px 8px; }
.pb-body { flex: 1; min-width: 0; overflow-y: auto; padding: 8px 12px 12px; overscroll-behavior: contain; position: relative; }
.pb-pull { height: 0; overflow: hidden; display: flex; align-items: center; justify-content: center; color: var(--pb-faint); font-size: 16px; transition: height .15s; }
.pb-pull .pb-icon-svg { transition: transform .2s; }
.pb-pull.ready { color: var(--pb-accent); }
.pb-pull.ready .pb-icon-svg { transform: rotate(180deg); }
.pb-tags { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
.pb-tag { padding: 3px 10px; border: 1px solid var(--pb-border-strong); border-radius: 999px; background: var(--pb-surface); color: inherit; cursor: pointer; font-size: 12px; transition: background .13s, color .13s, transform .1s; }
.pb-tag:active { transform: scale(.95); }
.pb-tag.active { background: var(--pb-accent); border-color: var(--pb-accent); color: #fff; }
.pb-tag-clear { color: var(--pb-red); border-style: dashed; }
.pb-batch-bar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; background: var(--pb-surface); border-radius: 11px; padding: 8px 10px; margin-bottom: 8px; box-shadow: var(--pb-card-shadow); animation: pb-fade-in .18s ease; }
.pb-batch-count { color: var(--pb-muted); margin-right: auto; }
.pb-batch-check { width: 17px; height: 17px; accent-color: var(--pb-accent); flex-shrink: 0; cursor: pointer; }
@keyframes pb-fade-in { from { opacity: 0; transform: translateY(-3px); } to { opacity: 1; transform: none; } }
.pb-swipe { position: relative; margin-bottom: 8px; border-radius: 12px; }
.pb-swipe-bg { position: absolute; top: 0; bottom: 0; display: flex; overflow: hidden; border-radius: 12px; }
.pb-swipe-left { left: 0; }
.pb-swipe-right { right: 0; }
.pb-swipe-action { border: 0; cursor: pointer; color: #fff; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; font-size: 11px; padding: 0 10px; }
.pb-swipe-left .pb-swipe-action { width: 84px; }
.pb-swipe-right .pb-swipe-action { width: 72px; }
.pb-swipe-action.fav { background: #ff375f; }
.pb-swipe-action.edit { background: #8e8e93; }
.pb-swipe-action.danger { background: var(--pb-red); }
.pb-card { position: relative; background: var(--pb-surface); border-radius: 12px; padding: 10px 12px; box-shadow: var(--pb-card-shadow); touch-action: pan-y; -webkit-touch-callout: none; transition: transform .22s cubic-bezier(.32,.72,.35,1), box-shadow .15s; will-change: transform; }
.pb-card:hover { box-shadow: 0 3px 10px rgba(0,0,0,.1); }
.pb-card.is-selected { outline: 2px solid var(--pb-accent); outline-offset: -2px; }
.pb-card-head { display: flex; align-items: center; gap: 4px; }
.pb-card-title { flex: 1; min-width: 0; text-align: left; border: 0; background: none; font-size: 14px; font-weight: 600; cursor: pointer; padding: 0; color: inherit; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pb-card-title:hover { color: var(--pb-accent); }
.pb-icon { border: 0; background: none; cursor: pointer; font-size: 15px; color: var(--pb-faint); padding: 3px 4px; display: inline-flex; align-items: center; border-radius: 6px; transition: color .13s, transform .1s; }
.pb-icon:hover { color: var(--pb-accent); }
.pb-icon:active { transform: scale(.9); }
.pb-icon.fav { color: #ff375f; }
.pb-badges { display: flex; flex-wrap: wrap; gap: 4px; margin: 6px 0 0; }
.pb-badge { background: var(--pb-surface-2); color: var(--pb-muted); border-radius: 6px; padding: 1px 7px; font-size: 11px; }
.pb-card-body { color: #424245; margin-top: 6px; line-height: 1.5; word-break: break-word; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.pb-link { display: flex; align-items: center; gap: 9px; background: var(--pb-surface); border-radius: 12px; padding: 9px 12px; margin-bottom: 8px; cursor: pointer; box-shadow: var(--pb-card-shadow); transition: transform .13s, box-shadow .15s; -webkit-touch-callout: none; }
.pb-link:hover { transform: translateY(-1px); box-shadow: 0 3px 10px rgba(0,0,0,.1); }
.pb-link-globe { color: var(--pb-accent); display: inline-flex; }
.pb-link-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.pb-link-title { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pb-link-domain { color: var(--pb-faint); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pb-link-ext { color: var(--pb-faint); display: inline-flex; }
.pb-empty { color: var(--pb-faint); text-align: center; padding: 32px 12px; }
.pb-sheet { background: var(--pb-surface); border-radius: 14px; padding: 8px 16px 16px; box-shadow: var(--pb-card-shadow); animation: pb-sheet-in .24s cubic-bezier(.32,.72,.35,1); will-change: transform; }
@keyframes pb-sheet-in { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
.pb-sheet-grab { width: 38px; height: 5px; border-radius: 3px; background: var(--pb-border-strong); margin: 2px auto 2px; cursor: grab; touch-action: none; }
.pb-sheet-title { font-size: 15px; font-weight: 600; margin-bottom: 12px; display: flex; align-items: center; gap: 7px; cursor: grab; touch-action: none; user-select: none; }
.pb-sheet-head { min-height: 44px; margin: -4px -6px 8px; padding: 4px 6px; border-radius: 10px; }
.pb-sheet-title-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: flex; align-items: center; gap: 7px; }
.pb-sheet-back { border: 0; background: none; color: var(--pb-accent); cursor: pointer; font-size: 13px; padding: 8px 6px; white-space: nowrap; }
.pb-sheet-close { border: 0; background: var(--pb-surface-2); color: var(--pb-muted); cursor: pointer; width: 30px; height: 30px; border-radius: 50%; font-size: 13px; flex-shrink: 0; }
.pb-sheet-close:hover { color: var(--pb-text); }
.pb-custom-host { flex: 1; min-width: 0; padding: 8px 11px; border: 1px solid var(--pb-border-strong); border-radius: 9px; font-size: 13px; background: var(--pb-surface); color: inherit; outline: none; }
.pb-custom-host:focus { border-color: var(--pb-accent); box-shadow: 0 0 0 3px var(--pb-accent-soft); }
.pb-card-body[data-action] { cursor: pointer; }
.pb-dirty-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--pb-red); flex-shrink: 0; animation: pb-fade-in .15s ease; }
.pb-field { display: block; margin-bottom: 11px; }
.pb-field > span { display: block; color: var(--pb-muted); margin-bottom: 4px; font-size: 12px; }
.pb-field input, .pb-field textarea { width: 100%; padding: 8px 11px; border: 1px solid var(--pb-border-strong); border-radius: 9px; font-size: 13px; background: var(--pb-surface); color: inherit; outline: none; resize: vertical; }
.pb-field input:focus, .pb-field textarea:focus { border-color: var(--pb-accent); box-shadow: 0 0 0 3px var(--pb-accent-soft); }
.pb-dropdown { position: relative; }
.pb-select { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 11px; border: 1px solid var(--pb-border-strong); border-radius: 9px; background: var(--pb-surface); color: inherit; font-size: 13px; cursor: pointer; text-align: left; transition: border-color .13s; }
.pb-select:hover { border-color: var(--pb-accent); }
.pb-select-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pb-select .pb-icon-svg { color: var(--pb-faint); }
.pb-preview-edit { width: 100%; padding: 12px; border: 1px solid var(--pb-border); border-radius: 11px; background: var(--pb-bg); color: inherit; line-height: 1.6; font-size: 13px; resize: vertical; outline: none; }
.pb-preview-edit:focus { border-color: var(--pb-accent); box-shadow: 0 0 0 3px var(--pb-accent-soft); }
.pb-save-modes { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 11px; animation: pb-fade-in .18s ease; }
.pb-save-modes[hidden] { display: none; }
.pb-save-option { display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; border: 1px solid var(--pb-border-strong); border-radius: 999px; cursor: pointer; font-size: 12px; transition: background .13s, border-color .13s, color .13s; }
.pb-save-option input { accent-color: var(--pb-accent); margin: 0; }
.pb-save-option.is-checked { background: var(--pb-accent); border-color: var(--pb-accent); color: #fff; }
.pb-save-option.is-checked input { accent-color: #fff; }
.pb-note { color: var(--pb-faint); font-size: 12px; margin: 4px 0 10px; }
.pb-polish-row { display: flex; align-items: flex-start; gap: 9px; margin-bottom: 11px; }
.pb-polish-row .pb-note { margin: 3px 0 0; flex: 1; }
.pb-form-error { color: var(--pb-red); background: #fdebec; border-radius: 9px; padding: 8px 11px; font-size: 12px; margin-bottom: 10px; }
.pb-form-error[hidden] { display: none; }
.pb-var-preview-label { color: var(--pb-muted); font-size: 12px; margin: 10px 0 4px; }
.pb-var-preview { white-space: pre-wrap; word-break: break-word; background: var(--pb-bg); border-radius: 9px; padding: 10px 12px; line-height: 1.6; max-height: 180px; overflow-y: auto; font-size: 13px; }
.pb-var-unfilled { background: var(--pb-yellow-bg); color: var(--pb-yellow-text); border-radius: 4px; padding: 0 2px; }
.pb-sheet-actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 13px; flex-wrap: wrap; }
.pb-deleted-row { display: flex; align-items: center; gap: 8px; padding: 9px 0; border-bottom: 1px solid var(--pb-border); }
.pb-deleted-main { flex: 1; min-width: 0; }
.pb-deleted-title { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pb-deleted-meta { color: var(--pb-faint); font-size: 11px; margin-top: 2px; }
.pb-setting-section { font-size: 12px; font-weight: 600; color: var(--pb-muted); text-transform: uppercase; letter-spacing: .04em; margin: 16px 0 8px; }
.pb-segmented { display: flex; background: var(--pb-surface-2); border-radius: 9px; padding: 2px; gap: 2px; }
.pb-segment { flex: 1; border: 0; background: none; padding: 6px 0; border-radius: 7px; cursor: pointer; font-size: 13px; color: inherit; transition: background .15s, box-shadow .15s; }
.pb-segment.is-active { background: var(--pb-surface); box-shadow: 0 1px 4px rgba(0,0,0,.14); font-weight: 600; }
.pb-setting-row { display: flex; align-items: center; gap: 8px; padding: 8px 0; border-bottom: 1px solid var(--pb-border); }
.pb-setting-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pb-setting-actions { display: flex; flex-wrap: wrap; gap: 7px; margin: 8px 0 4px; }
.pb-switch { width: 46px; height: 28px; border: 0; border-radius: 999px; background: var(--pb-border-strong); cursor: pointer; position: relative; transition: background .2s; flex-shrink: 0; padding: 0; }
.pb-switch.is-on { background: #34c759; }
.pb-switch-knob { position: absolute; top: 2px; left: 2px; width: 24px; height: 24px; border-radius: 50%; background: #fff; box-shadow: 0 1px 4px rgba(0,0,0,.25); transition: transform .2s cubic-bezier(.32,.72,.35,1); }
.pb-switch.is-on .pb-switch-knob { transform: translateX(18px); }
.pb-setting-group[hidden], .pb-setting-item[hidden] { display: none; }
.pb-setting-subtitle { font-size: 12px; font-weight: 600; color: var(--pb-faint); margin: 12px 0 2px; }
.pb-settings-search { margin: 2px 0 6px; }
.pb-settings-search-input { width: 100%; padding: 8px 11px; border: 1px solid var(--pb-border-strong); border-radius: 9px; font-size: 13px; background: var(--pb-bg); color: inherit; outline: none; }
.pb-settings-search-input:focus { border-color: var(--pb-accent); box-shadow: 0 0 0 3px var(--pb-accent-soft); }
.pb-switch-wrap { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; }
.pb-switch-state { font-size: 12px; color: var(--pb-faint); min-width: 16px; text-align: right; }
.pb-switch-state.is-on { color: var(--pb-green); font-weight: 600; }
.pb-setting-sub { color: var(--pb-faint); font-size: 12px; line-height: 1.5; margin: 2px 0 8px; }
.pb-setting-value { color: var(--pb-faint); font-size: 12px; flex-shrink: 0; }
.pb-setting-row .pb-segmented { flex: 0 0 auto; }
.pb-setting-row .pb-segment { padding: 6px 12px; }
.pb-fold-head { width: 100%; border: 0; border-bottom: 1px solid var(--pb-border); background: none; cursor: pointer; color: inherit; font: inherit; text-align: left; min-height: 44px; }
.pb-fold-chevron { color: var(--pb-faint); font-size: 18px; line-height: 1; transition: transform .2s; flex-shrink: 0; }
.pb-fold-head[aria-expanded="true"] .pb-fold-chevron { transform: rotate(90deg); }
.pb-fold-body { margin-left: 10px; padding-left: 10px; border-left: 2px solid var(--pb-border); }
.pb-fold-body[hidden] { display: none; }
.pb-setting-item.pb-setting-hit { background: var(--pb-accent-soft); border-radius: 8px; }
.pb-setting-group[data-setting-group="sync"] { border: 1px solid var(--pb-border); border-radius: 12px; padding: 2px 12px 8px; margin-top: 10px; }
.pb-setting-group[data-setting-group="sync"] .pb-setting-section { margin-top: 10px; }
.pb-drag-lift { box-shadow: 0 8px 24px rgba(0,0,0,.22) !important; transform: scale(1.02); }
.pb-drag-source { opacity: .35; }
.pb-drag-ghost { position: fixed; z-index: 2147483647; pointer-events: none; opacity: .92; box-shadow: 0 12px 32px rgba(0,0,0,.3); margin: 0 !important; }
.pb-drop-target { outline: 2px solid var(--pb-accent); outline-offset: -2px; background: var(--pb-accent-soft) !important; }
.pb-drop-before { box-shadow: inset 0 3px 0 var(--pb-accent) !important; }
.pb-drop-after { box-shadow: inset 0 -3px 0 var(--pb-accent) !important; }
.pb-foot { display: flex; gap: 8px; align-items: center; padding: 8px 12px; background: var(--pb-surface); border-top: 1px solid var(--pb-border); }
.pb-toast { flex: 1; color: #424245; min-height: 16px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pb-toast.error { color: var(--pb-red); }
.pb-menu { position: fixed; z-index: 2147483647; min-width: 176px; max-height: 70vh; overflow-y: auto; padding: 5px; background: var(--pb-menu-bg, rgba(255,255,255,.92));
  backdrop-filter: blur(18px) saturate(1.6); -webkit-backdrop-filter: blur(18px) saturate(1.6);
  border: 1px solid rgba(0,0,0,.08); border-radius: 12px; box-shadow: 0 10px 32px rgba(0,0,0,.24);
  color: #1d1d1f; font-size: 13px; animation: pb-menu-in .16s cubic-bezier(.32,.72,.35,1); transform-origin: 0 0; }
@keyframes pb-menu-in { from { opacity: 0; transform: scale(.94) translateY(-3px); } to { opacity: 1; transform: none; } }
.pb-menu[hidden] { display: none; }
.pb-menu-item { display: flex; align-items: center; gap: 7px; width: 100%; text-align: left; border: 0; background: none; cursor: pointer;
  padding: 7px 10px; border-radius: 7px; font-size: 13px; color: inherit; white-space: nowrap; }
.pb-menu-item:hover { background: #0071e3; color: #fff; }
.pb-menu-item.danger { color: #d70015; }
.pb-menu-item.danger:hover { background: #d70015; color: #fff; }
.pb-menu-check { width: 15px; display: inline-flex; justify-content: center; flex-shrink: 0; }
.pb-dropdown-label { overflow: hidden; text-overflow: ellipsis; }
.pb-menu-sep { height: 1px; background: rgba(0,0,0,.1); margin: 4px 8px; }
.pb-card, .pb-chip, .pb-cat, .pb-link { -webkit-touch-callout: none; }
@media (prefers-color-scheme: dark) {
  .pb-root {
    --pb-bg: #1c1c1e; --pb-surface: #2c2c2e; --pb-surface-2: #38383a; --pb-text: #f5f5f7;
    --pb-muted: #aeaeb2; --pb-faint: #8e8e93; --pb-border: #38383a; --pb-border-strong: #48484a;
    --pb-accent-soft: #123a5e; --pb-yellow-bg: #4a3d00; --pb-yellow-text: #ffd60a;
    --pb-card-shadow: 0 1px 3px rgba(0,0,0,.35);
  }
  .pb-card-body, .pb-toast { color: #d1d1d6; }
  .pb-form-error { background: #4a1518; }
  .pb-btn.danger { border-color: #6e2a30; }
  .pb-menu { --pb-menu-bg: rgba(44,44,46,.94); background: rgba(44,44,46,.94); border-color: rgba(255,255,255,.13); color: #f5f5f7; }
  .pb-menu-sep { background: rgba(255,255,255,.14); }
  .pb-segment.is-active { background: #636366; }
}
@media (max-width: 560px) {
  .pb-logo { display: none; }
  .pb-search { min-width: 56px; }
  .pb-btn { padding: 6px 9px; }
  .pb-rail { width: 118px; }
}
@media (prefers-reduced-motion: reduce) {
  .pb-root, .pb-sheet, .pb-menu, .pb-batch-bar, .pb-save-modes { animation: none; }
  .pb-card, .pb-cat-expand, .pb-switch-knob { transition: none; }
}
`;

type Sheet =
  | { kind: "list" }
  | { kind: "preview"; cardId: string }
  | { kind: "vars"; cardId: string; mode: "replace" | "append" }
  | {
      kind: "editor";
      cardId: string | null;
      prefill?: { title?: string; prompt?: string; categoryId?: string };
      /** 另存为新卡保存后直接填入 */
      afterInsertMode?: "replace" | "append";
    }
  | { kind: "category-editor"; catId: string | null; parentId?: string }
  | { kind: "move"; cardId: string }
  | { kind: "batch-move" }
  | { kind: "recent-deleted" }
  | { kind: "settings" };

export interface Panel {
  element: HTMLElement;
  refresh(): void;
  toast(message: string, isError?: boolean): void;
  destroy(): void;
  /** Esc 逐级：返回 true 表示已在面板内处理（关菜单/退 sheet），false 表示应关整个面板 */
  handleEscape(): boolean;
  /** 点击外部是否应关闭（设置开关） */
  shouldCloseOnOutside(): boolean;
  /** 快捷区卡片（入口右键快捷菜单直填） */
  quickCards(): Array<{ id: string; title: string }>;
  /** 按 id 选中卡片：返回 true 表示进了变量界面（宿主需打开面板），false 表示已直接填入 */
  fillCardById(id: string): boolean;
  openNew(): void;
  openSettings(): void;
  /** 入口形态（content 初始化/右键菜单切换用） */
  entryMode(): EntryMode;
  setEntryMode(mode: EntryMode): void;
}

export function createPanel(
  store: Store,
  host: PanelHost,
  varMemoryStorage: VarMemoryStorage,
): Panel {
  // prefs/backups 需要 StorageLike（含 removeItem），变量记忆存储只声明了读写
  const prefsStorage = {
    getItem: (k: string) => varMemoryStorage.getItem(k),
    setItem: (k: string, v: string) => varMemoryStorage.setItem(k, v),
    removeItem: (k: string) => (varMemoryStorage as any).removeItem?.(k),
  };
  const ui: any = loadUI(prefsStorage);
  // 月度备份快照（与 DSH 一致）：每月首次打开面板自动保存一份，失败静默
  try {
    if (!hasSnapshotForMonth(loadSnapshots(prefsStorage))) {
      saveSnapshot(prefsStorage, {
        md: exportExtMarkdown(store.state),
        json: exportExtJson(store.state),
      });
    }
  } catch {
    /* 快照失败不阻断面板 */
  }
  let locale: PanelLocale = resolveLocale(
    ui.locale,
    typeof document !== "undefined" ? document.documentElement?.lang : undefined,
    typeof navigator !== "undefined" ? navigator.language : undefined,
  );
  const t = () => panelT(locale);
  const savePrefs = () => saveUI(prefsStorage, ui);
  /** 主操作文案跟随语言（宿主只给中文「填入/复制」） */
  const insertLabel = () =>
    locale === "en"
      ? host.insertLabel === "复制"
        ? "Copy"
        : host.insertLabel === "填入"
          ? "Insert"
          : host.insertLabel
      : host.insertLabel;

  const rootEl = document.createElement("div");
  rootEl.setAttribute("data-promptbox-root", "1");
  const shadow = rootEl.attachShadow({ mode: "open" });
  shadow.innerHTML = `<style>${CSS}</style>
  <div class="pb-root">
    <div class="pb-head">
      <span class="pb-logo">💡 PromptBox</span>
      <input class="pb-search" type="search">
      <button class="pb-btn" data-action="batch-toggle-mode"></button>
      <button class="pb-btn" data-action="new"></button>
      <button class="pb-icon-btn" data-action="settings">${iconSvg("gear", 17)}</button>
      <button class="pb-icon-btn" data-action="close">✕</button>
    </div>
    <div class="pb-quick-slot"></div>
    <div class="pb-main">
      <div class="pb-rail"></div>
      <div class="pb-body"></div>
    </div>
    <div class="pb-foot">
      <span class="pb-toast"></span>
      <input type="file" class="pb-file" accept=".md,.markdown,.json,.txt" hidden>
      <input type="file" class="pb-bookmarks-file" accept=".html,.htm" hidden>
    </div>
  </div>
  <div class="pb-menu" role="menu" hidden></div>`;

  const searchInput = shadow.querySelector(".pb-search") as HTMLInputElement;
  const quickSlot = shadow.querySelector(".pb-quick-slot") as HTMLElement;
  const rail = shadow.querySelector(".pb-rail") as HTMLElement;
  const body = shadow.querySelector(".pb-body") as HTMLElement;
  const toastEl = shadow.querySelector(".pb-toast") as HTMLElement;
  const fileInput = shadow.querySelector(".pb-file") as HTMLInputElement;
  const bookmarksFileInput = shadow.querySelector(".pb-bookmarks-file") as HTMLInputElement;
  const menuEl = shadow.querySelector(".pb-menu") as HTMLElement;

  let categoryId = "cat_quick";
  let query = "";
  const selectedTags = new Set<string>();
  /** undefined=卡片分类视图；null=收藏夹根；string=收藏夹文件夹 */
  let bookmarkFolderId: string | null | undefined = undefined;
  let batchMode = false;
  const batchSelected = new Set<string>();
  let sheet: Sheet = { kind: "list" };
  // sheet 导航栈：子页逐级退（子页→设置→列表），Esc/返回/下滑不直接关面板；X 才退出整个插件
  interface SheetStackEntry {
    kind: Sheet["kind"];
    sheet: Sheet;
    drafts: Record<string, string>;
    baseline: Record<string, string>;
  }
  let sheetStack: SheetStackEntry[] = [];
  let pendingSheetRestore: SheetStackEntry | null = null;
  let settingsQuery = "";
  // 设置折叠区展开状态（实例内保留：重渲染/重开设置不丢，Esc 不退折叠）
  const expandedFolds = new Set<string>();
  function openSheet(next: Sheet): void {
    // 压栈时连草稿/未保存基线一起存，退回子页时原样恢复（不丢未保存编辑）
    const from: SheetStackEntry = {
      kind: sheet.kind,
      sheet,
      drafts: captureDrafts(),
      baseline: sheetBaseline,
    };
    sheetStack = pushSheetStack(sheetStack, from, { ...from, kind: next.kind, sheet: next }, (entry) =>
      sheetKey(entry.sheet),
    );
    sheet = next;
  }
  function goBackSheet(): void {
    const popped = popSheetStack(sheetStack);
    sheetStack = popped.stack;
    sheet = popped.target?.sheet ?? { kind: "list" };
    pendingSheetRestore = popped.target;
  }
  // v3.3 扩展偏好（入口形态/点击外部/站点开关/自定义站点），旧 UI 设置不迁移丢失
  let extPrefs: ExtPrefs = loadExtPrefs(prefsStorage);
  // v3.4 卡片同步本机偏好（配对令牌/GitHub Token 只存本机，不进同步快照）
  const syncPrefs = ensureDeviceId(prefsStorage, loadSyncPrefs(prefsStorage), "ext");
  // 同步 fetch 一律经 background 中转（扩展 Origin），content script 不直发：
  // 直发时 Origin 是网页域名，会被 DSH host 白名单拒（v3.5.1 根因修复）
  const syncFetch = createBackgroundFetch();
  let syncRunning = false;
  const runSyncRound = async (manual: boolean): Promise<void> => {
    if (syncRunning) return;
    syncRunning = true;
    const results: SyncRunResult[] = [];
    try {
      if (syncPrefs.pairToken) {
        results.push(await runExtLocalSync({
          store, storage: prefsStorage, prefs: syncPrefs, fetchFn: syncFetch,
        }));
      }
      if (syncPrefs.githubEnabled) {
        results.push(await runGithubSync({
          store, storage: prefsStorage, prefs: syncPrefs, fetchFn: syncFetch,
        }));
      }
      // 任一通道失败整体记 error，防后跑的成功通道把状态刷成假绿
      recordSyncRound(prefsStorage, syncPrefs, results);
    } finally {
      syncRunning = false;
    }
    if (manual) {
      toast(
        results.map((r) => r.message).join("；") || "尚未配对，先在 DSH 设置里生成配对码",
        !results.length || results.some((r) => !r.ok),
      );
    }
    render();
  };
  // 打开面板时自动对账一轮（DSH 未开则记状态点，本地缓存照常可用，不弹窗）
  if (syncPrefs.pairToken || syncPrefs.githubEnabled) {
    window.setTimeout(() => { void runSyncRound(false); }, 800);
  }
  const persistExtPrefs = () => saveExtPrefs(prefsStorage, extPrefs);
  let toastTimer: ReturnType<typeof setTimeout> | null = null;

  const toast = (message: string, isError = false) => {
    toastEl.textContent = message;
    toastEl.title = message;
    toastEl.classList.toggle("error", isError);
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.textContent = "";
    }, 4000);
  };

  /** 头部/底部静态文案跟随语言 */
  function syncChrome(): void {
    const tr = t();
    searchInput.placeholder = tr("searchPlaceholder");
    const setText = (action: string, text: string) => {
      const el = shadow.querySelector(`[data-action="${action}"]`);
      if (el) el.textContent = text;
    };
    setText("new", tr("newCard"));
    const batchBtn = shadow.querySelector('[data-action="batch-toggle-mode"]') as HTMLElement;
    batchBtn.textContent = batchMode ? tr("batchDone") : tr("batchMode");
    batchBtn.classList.toggle("is-active", batchMode);
    const settingsBtn = shadow.querySelector('[data-action="settings"]') as HTMLElement;
    settingsBtn.title = tr("settings");
    settingsBtn.setAttribute("aria-label", tr("settings"));
    const closeBtn = shadow.querySelector('[data-action="close"]') as HTMLElement;
    closeBtn.title = tr("close");
    closeBtn.setAttribute("aria-label", tr("close"));
  }

  const cardById = (id: string) => store.state.cards.find((c: any) => c.id === id && !c.deletedAt);
  const promptOf = (card: any) => localizedCardPrompt(card, locale, store.state.cards);
  const titleOf = (card: any) => cardTitle(card, locale, store.state.cards);

  // ---- 浮层菜单（右键/长按/自定义下拉共用）：定位钳制不越界，点外部/Esc 关闭 ----
  type MenuContext =
    | { kind: "card"; cardId: string }
    | { kind: "category"; categoryId: string }
    | { kind: "link"; linkId: string }
    | { kind: "folder"; folderId: string }
    | { kind: "dropdown"; select: HTMLSelectElement; label: HTMLElement | null };
  let menuContext: MenuContext | null = null;
  let menuOpenedAt = 0;
  let suppressClickUntil = 0;

  function closeMenu(): void {
    menuEl.hidden = true;
    menuContext = null;
    shadow.querySelectorAll('[data-action="dropdown"]').forEach((el) =>
      el.setAttribute("aria-expanded", "false"),
    );
  }

  function openMenuHtml(html: string, x: number, y: number, minWidth = 0): void {
    if (!html) return;
    menuEl.innerHTML = html;
    menuEl.style.minWidth = minWidth ? `${minWidth}px` : "";
    menuEl.hidden = false;
    // 重启动画（连续打开不同菜单时也有弹出动效）
    menuEl.style.animation = "none";
    void menuEl.offsetWidth;
    menuEl.style.animation = "";
    const rect = menuEl.getBoundingClientRect();
    const placed = clampMenuPosition(
      x, y,
      rect.width || 180, rect.height || 160,
      window.innerWidth, window.innerHeight,
    );
    menuEl.style.left = `${placed.left}px`;
    menuEl.style.top = `${placed.top}px`;
    menuOpenedAt = Date.now();
  }

  function openMenu(items: ContextMenuItem[], x: number, y: number): void {
    if (!items.length) return;
    openMenuHtml(contextMenuHtml(items), x, y);
  }

  function isFavorited(card: any): boolean {
    if (card.categoryId === "cat_quick") return true;
    return store.state.cards.some(
      (c: any) => !c.deletedAt && c.categoryId === "cat_quick" && c.sourceCardId === card.id,
    );
  }

  function toggleFavorite(card: any): void {
    try {
      if (card.categoryId === "cat_quick") {
        store.removeCard(card.id);
        toast(t()("toastFavRemoved"));
      } else if (isFavorited(card)) {
        store.unfavoriteCard(card.id);
        toast(t()("toastFavRemoved"));
      } else {
        store.favoriteCard(card.id);
        toast(t()("toastFavAdded"));
      }
    } catch {
      toast(t()("toastFavFailed"), true);
    }
    render();
  }

  function deleteCard(card: any): void {
    if (!window.confirm(t()("confirmDeleteCard", { title: titleOf(card) }))) {
      render(); // 滑动露出态复位
      return;
    }
    store.removeCard(card.id);
    batchSelected.delete(card.id);
    sheet = { kind: "list" };
    render();
    toast(t()("toastDeleted"));
  }

  async function copyText(text: string, okMessage: string): Promise<void> {
    const copied = await copyTextToClipboard(text, document).catch(() => false);
    toast(copied ? okMessage : t()("toastCopyFailed"), !copied);
  }

  function openCardMenu(card: any, x: number, y: number): void {
    const tr = t();
    menuContext = { kind: "card", cardId: card.id };
    openMenu(
      [
        { id: "preview", label: tr("menuPreview") },
        { id: "edit", label: tr("menuEdit") },
        { id: "copy", label: tr("menuCopyBody") },
        { id: "duplicate", label: tr("menuDuplicate") },
        { id: "move", label: tr("menuMoveTo") },
        { id: "move-up", label: tr("menuMoveUp") },
        { id: "move-down", label: tr("menuMoveDown") },
        { id: "favorite", label: isFavorited(card) ? tr("unfavorite") : tr("favorite") },
        { id: "pin", label: card.pinned ? tr("menuUnpin") : tr("menuPin") },
        { id: "sep", label: "", separator: true },
        { id: "delete", label: tr("menuDelete"), danger: true },
      ],
      x, y,
    );
  }

  function openCategoryMenu(cat: any, x: number, y: number): boolean {
    const tr = t();
    const url = safeCategoryUrl(cat);
    const items: ContextMenuItem[] = [];
    if (url) {
      items.push(
        { id: "open-link", label: tr("menuOpenLink") },
        { id: "copy-url", label: tr("menuCopyUrl") },
        { id: "sep-link", label: "", separator: true },
      );
    }
    items.push({ id: "new-category", label: tr("newCategory") });
    if (!cat.builtin || cat.builtin === "primary") {
      items.push({ id: "new-sub", label: tr("menuNewSubCategory") });
    }
    if (cat.builtin !== "quick" && cat.builtin !== "all" && cat.builtin !== "import") {
      items.push({ id: "edit-category", label: tr("menuEditCategory") });
    }
    if (canReorderCategory(cat)) {
      items.push(
        { id: "move-up", label: tr("menuMoveUp") },
        { id: "move-down", label: tr("menuMoveDown") },
      );
    }
    if (categoryDeletable(cat)) {
      items.push(
        { id: "sep-del", label: "", separator: true },
        { id: "delete-category", label: tr("menuDeleteCategory"), danger: true },
      );
    }
    menuContext = { kind: "category", categoryId: cat.id };
    openMenu(items, x, y);
    return true;
  }

  function openLinkMenu(link: any, x: number, y: number): void {
    const tr = t();
    menuContext = { kind: "link", linkId: link.id };
    openMenu(
      [
        { id: "open-link", label: tr("menuOpenLink") },
        { id: "copy-url", label: tr("menuCopyUrl") },
        { id: "rename-link", label: tr("menuRenameLink") },
        { id: "sep", label: "", separator: true },
        { id: "delete-link", label: tr("menuDeleteLink"), danger: true },
      ],
      x, y,
    );
  }

  function openFolderMenu(folder: any, x: number, y: number): void {
    menuContext = { kind: "folder", folderId: folder.id };
    openMenu([{ id: "delete-folder", label: t()("menuDeleteFolder"), danger: true }], x, y);
  }

  function deleteCategoryFlow(cat: any): void {
    const tr = t();
    const name = cat.name;
    const confirmText =
      cat.builtin === "primary"
        ? tr("confirmDeletePresetCategory", { name })
        : tr("confirmDeleteCategory", { name });
    if (!window.confirm(confirmText)) return;
    try {
      if (cat.builtin === "primary") store.removePresetCategory(cat.id);
      else store.removeCategory(cat.id);
    } catch (e: any) {
      toast(categoryErrorText(String(e?.message || e), locale), true);
      return;
    }
    if (categoryId === cat.id) categoryId = "cat_all";
    sheet = { kind: "list" };
    render();
    toast(tr("toastCategoryDeleted"));
  }

  // ---- 排序落盘（长按拖动与右键上移/下移共用）----
  function visibleCardIds(): string[] {
    return [...shadow.querySelectorAll<HTMLElement>(".pb-card[data-id]")]
      .map((el) => el.dataset.id || "")
      .filter(Boolean);
  }
  function applyCardOrder(ids: string[], sortKey: string): void {
    store.reorderCards(ids);
    // 拖过序的分类切手动顺序，否则列表综合分排序会把结果冲掉
    ui.sortByCategory = { ...(ui.sortByCategory || {}), [sortKey]: "manual" };
    savePrefs();
  }
  function stepCard(cardId: string, delta: -1 | 1): void {
    let ids = visibleCardIds();
    let sortKey = categoryId;
    if (!ids.includes(cardId)) {
      const card = cardById(cardId);
      if (!card) return;
      sortKey = card.categoryId;
      ids = store.state.cards
        .filter((c: any) => !c.deletedAt && c.categoryId === card.categoryId)
        .sort((a: any, b: any) => a.order - b.order)
        .map((c: any) => c.id);
    }
    const next = stepReorderIds(ids, cardId, delta);
    if (next.join("\u0001") === ids.join("\u0001")) return;
    applyCardOrder(next, sortKey);
    render();
    toast(t()("toastReordered"));
  }
  function applyCategoryOrder(ids: string[]): void {
    ids.forEach((id, i) => {
      const cat = store.state.categories.find((c: any) => c.id === id);
      if (cat) cat.order = (i + 1) * 100;
    });
    store.save();
  }
  function stepCategory(catId: string, delta: -1 | 1): void {
    const ids = categorySiblingIds(store.state.categories, catId);
    const next = stepReorderIds(ids, catId, delta);
    if (next.join("\u0001") === ids.join("\u0001")) return;
    applyCategoryOrder(next);
    render();
    toast(t()("toastReordered"));
  }

  function handleMenuAction(action: string): void {
    const ctx = menuContext;
    closeMenu();
    if (!ctx) return;
    const tr = t();
    if (ctx.kind === "category") {
      const cat = store.state.categories.find((c: any) => c.id === ctx.categoryId);
      if (!cat) return;
      const url = safeCategoryUrl(cat);
      switch (action) {
        case "open-link":
          if (url) window.open(url, "_blank", "noopener,noreferrer");
          break;
        case "copy-url":
          if (url) void copyText(url, tr("toastCopiedUrl"));
          break;
        case "new-category":
          openSheet({ kind: "category-editor", catId: null });
          render();
          break;
        case "new-sub":
          openSheet({ kind: "category-editor", catId: null, parentId: cat.id });
          render();
          break;
        case "edit-category":
          openSheet({ kind: "category-editor", catId: cat.id });
          render();
          break;
        case "delete-category":
          deleteCategoryFlow(cat);
          break;
        case "move-up":
          stepCategory(cat.id, -1);
          break;
        case "move-down":
          stepCategory(cat.id, 1);
          break;
      }
      return;
    }
    if (ctx.kind === "link") {
      const link = (store.state.links || []).find((l: any) => l.id === ctx.linkId);
      if (!link) return;
      switch (action) {
        case "open-link":
          window.open(link.url, "_blank", "noopener,noreferrer");
          break;
        case "copy-url":
          void copyText(link.url, tr("toastCopiedUrl"));
          break;
        case "rename-link": {
          const name = window.prompt(tr("renameLinkPrompt"), link.title);
          if (name === null) return;
          try {
            store.renameLink(link.id, name);
            render();
            toast(tr("toastLinkRenamed"));
          } catch (e: any) {
            toast(categoryErrorText(String(e?.message || e), locale), true);
          }
          break;
        }
        case "delete-link":
          store.removeLink(link.id);
          render();
          toast(tr("toastLinkDeleted"));
          break;
      }
      return;
    }
    if (ctx.kind === "folder") {
      const folder = store.state.categories.find((c: any) => c.id === ctx.folderId);
      if (!folder || action !== "delete-folder") return;
      const count = folderLinkCount(store.state, folder.id);
      if (!window.confirm(tr("confirmDeleteFolder", { name: folder.name, count }))) return;
      try {
        const result = store.removeBookmarkFolder(folder.id);
        if (bookmarkFolderId === folder.id) bookmarkFolderId = null;
        render();
        toast(tr("toastFolderDeleted", { folders: result.folders, links: result.links }));
      } catch (e: any) {
        toast(categoryErrorText(String(e?.message || e), locale), true);
      }
      return;
    }
    if (ctx.kind !== "card") return;
    const card = cardById(ctx.cardId);
    if (!card) return;
    switch (action) {
      case "preview":
        openSheet({ kind: "preview", cardId: card.id });
        render();
        break;
      case "edit":
        openSheet({ kind: "editor", cardId: card.id });
        render();
        break;
      case "copy":
        void copyText(promptOf(card), tr("toastCopiedBody"));
        break;
      case "duplicate": {
        const copy = store.duplicateCard(card.id, locale === "en" ? "Copy" : "副本");
        render();
        if (copy) toast(tr("toastDuplicated"));
        break;
      }
      case "move":
        openSheet({ kind: "move", cardId: card.id });
        render();
        break;
      case "move-up":
        stepCard(card.id, -1);
        break;
      case "move-down":
        stepCard(card.id, 1);
        break;
      case "favorite":
        toggleFavorite(card);
        break;
      case "pin":
        // 与 DSH 一致：直接翻 pinned 后 save，不经 updateCard（不标 userModified）
        card.pinned = !card.pinned;
        store.save();
        render();
        toast(card.pinned ? tr("toastPinned") : tr("toastUnpinned"));
        break;
      case "delete":
        deleteCard(card);
        break;
    }
  }

  // ---- 全状态保持：面板实例不销毁、仅隐藏；重开/刷新恢复层级/筛选/搜索/滚动/草稿 ----
  const sheetKey = (value: Sheet): string =>
    value.kind === "preview" || value.kind === "vars" || value.kind === "move"
      ? `${value.kind}:${value.cardId}`
      : value.kind === "editor"
        ? `editor:${value.cardId || "new"}`
        : value.kind === "category-editor"
          ? `category-editor:${value.catId || "new"}`
          : value.kind;
  let lastSheetKey = "";
  let sheetBaseline: Record<string, string> = {};

  function captureDrafts(): Record<string, string> {
    const drafts: Record<string, string> = {};
    shadow
      .querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
        "[data-var], #pb-edit-title, #pb-edit-tags, #pb-edit-prompt, #pb-edit-category, #pb-edit-manual, #pb-cat-name, #pb-cat-parent, #pb-cat-url, #pb-preview-text, #pb-custom-host, #pb-pick-category",
      )
      .forEach((el) => {
        const key = el.dataset.var ? `var:${el.dataset.var}` : `#${el.id}`;
        drafts[key] = el.value;
      });
    return drafts;
  }

  function restoreDrafts(drafts: Record<string, string>): void {
    shadow
      .querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
        "[data-var], #pb-edit-title, #pb-edit-tags, #pb-edit-prompt, #pb-edit-category, #pb-edit-manual, #pb-cat-name, #pb-cat-parent, #pb-cat-url, #pb-preview-text, #pb-custom-host, #pb-pick-category",
      )
      .forEach((el) => {
        const key = el.dataset.var ? `var:${el.dataset.var}` : `#${el.id}`;
        if (key in drafts && el.value !== drafts[key]) el.value = drafts[key];
      });
    syncVarPreview();
  }

  /** 当前 sheet 是否有未保存改动（编辑/分类/预览与进入时基线比对） */
  function sheetDirty(): boolean {
    if (sheet.kind !== "editor" && sheet.kind !== "category-editor" && sheet.kind !== "preview") {
      return false;
    }
    const current = captureDrafts();
    return Object.keys(sheetBaseline).some((key) => (current[key] ?? "") !== sheetBaseline[key]);
  }

  function render(): void {
    if (sheet.kind === "list") sheetStack = [];
    const prevKey = lastSheetKey;
    const drafts = prevKey ? captureDrafts() : {};
    const scrollTop = body.scrollTop;
    renderInner();
    const key = sheetKey(sheet);
    if (pendingSheetRestore && sheetKey(pendingSheetRestore.sheet) === key) {
      restoreDrafts(pendingSheetRestore.drafts);
      sheetBaseline = pendingSheetRestore.baseline;
      pendingSheetRestore = null;
    } else if (key === prevKey && prevKey) {
      // 同一界面刷新/重开：恢复草稿与滚动（全状态保持）
      restoreDrafts(drafts);
      body.scrollTop = scrollTop;
    } else {
      // 进入新界面：记录未保存判定基线，滚动回顶
      sheetBaseline = captureDrafts();
      body.scrollTop = 0;
    }
    lastSheetKey = key;
  }

  /** Esc 逐级（菜单→sheet→面板）；编辑未保存先确认放弃 */
  function handleEscape(): boolean {
    const action = escAction({ menuOpen: !menuEl.hidden, sheetKind: sheet.kind, dirty: sheetDirty() });
    if (action === "close-menu") {
      closeMenu();
      return true;
    }
    if (action === "confirm-discard") {
      if (!window.confirm(t()("confirmDiscard"))) return true; // 取消确认：停留当前界面
      goBackSheet(); // 只退一级（子页→设置→列表），不直接关面板
      render();
      return true;
    }
    if (action === "back") {
      goBackSheet();
      render();
      return true;
    }
    return false; // close-panel：交宿主关闭（状态保留在实例内）
  }

  /**
   * 设置搜索过滤：命中折叠体内项自动展开该区并高亮；清空搜索恢复
   * 用户原折叠状态。判定走 planSettingsSearch 纯逻辑，这里只落 DOM。
   */
  function applySettingsSearch(query: string): void {
    const itemEls = [...shadow.querySelectorAll<HTMLElement>("[data-setting-item]")];
    const groupTitles: Record<string, string> = {};
    shadow.querySelectorAll<HTMLElement>("[data-setting-group]").forEach((groupEl) => {
      groupTitles[groupEl.dataset.settingGroup || ""] =
        groupEl.querySelector("[data-setting-group-title]")?.textContent || "";
    });
    const plan = planSettingsSearch(
      itemEls.map((itemEl, i) => ({
        key: String(i),
        group: itemEl.closest<HTMLElement>("[data-setting-group]")?.dataset.settingGroup || "",
        fold: itemEl.dataset.foldParent || undefined,
        foldHead: itemEl.dataset.foldHead || undefined,
        haystack: `${itemEl.dataset.search || ""} ${itemEl.textContent || ""}`,
      })),
      query,
      groupTitles,
    );
    const visible = new Set(plan.visible);
    const highlighted = new Set(plan.highlighted);
    const searching = Boolean(query.trim());
    itemEls.forEach((itemEl, i) => {
      itemEl.hidden = !visible.has(String(i));
      itemEl.classList.toggle("pb-setting-hit", highlighted.has(String(i)));
    });
    shadow.querySelectorAll<HTMLElement>("[data-fold-body]").forEach((bodyEl) => {
      const id = bodyEl.dataset.foldBody || "";
      bodyEl.hidden = searching ? !plan.expandedFolds.includes(id) : !expandedFolds.has(id);
      const head = shadow.querySelector<HTMLElement>(
        `[data-action="toggle-fold"][data-id="${id}"]`,
      );
      head?.setAttribute("aria-expanded", String(!bodyEl.hidden));
    });
    shadow.querySelectorAll<HTMLElement>("[data-setting-group]").forEach((groupEl) => {
      groupEl.hidden = ![...groupEl.querySelectorAll<HTMLElement>("[data-setting-item]")]
        .some((itemEl) => !itemEl.hidden);
    });
    const emptyEl = shadow.querySelector<HTMLElement>("[data-settings-empty]");
    if (emptyEl) emptyEl.hidden = visible.size > 0 || !searching;
  }

  function renderInner(): void {
    const state: any = store.state;
    syncChrome();
    quickSlot.innerHTML = quickStripHtml(state, { locale });
    rail.innerHTML = categoryRailHtml(state, categoryId, {
      locale,
      collapsedIds: ui.collapsedCategoryIds || [],
      bookmarksHidden: Boolean(ui.bookmarksHidden),
      bookmarksCollapsed: Boolean(ui.bookmarksCollapsed),
      bookmarkFolderId,
      deletedActive: sheet.kind === "recent-deleted",
    });
    if (sheet.kind === "preview") {
      const card = cardById(sheet.cardId);
      if (!card) {
        sheet = { kind: "list" };
        return renderInner();
      }
      body.innerHTML = previewHtml(state, card, insertLabel(), {
        locale,
        lastInsertMode: ui.lastPreviewInsertMode === "append" ? "append" : "replace",
      });
      return;
    }
    if (sheet.kind === "vars") {
      const card = cardById(sheet.cardId);
      if (!card) {
        sheet = { kind: "list" };
        return renderInner();
      }
      const prompt = promptOf(card);
      body.innerHTML = variableFormHtml(
        card,
        promptableVariables(prompt),
        loadVarMemory(varMemoryStorage, card.id),
        prompt,
        { locale, insertLabel: insertLabel(), title: titleOf(card) },
      );
      return;
    }
    if (sheet.kind === "editor") {
      body.innerHTML = editorHtml(state, sheet.cardId ? cardById(sheet.cardId) : null, {
        locale,
        prefill: sheet.prefill,
      });
      return;
    }
    if (sheet.kind === "category-editor") {
      const catId = sheet.catId;
      const cat = catId ? state.categories.find((c: any) => c.id === catId) : null;
      body.innerHTML = categoryEditorHtml(state, cat, { locale, parentId: sheet.parentId });
      return;
    }
    if (sheet.kind === "move") {
      const card = cardById(sheet.cardId);
      body.innerHTML = categoryPickerHtml(state, {
        locale,
        title: t()("moveCardTitle"),
        confirmAction: "move-confirm",
        cardId: sheet.cardId,
        currentCategoryId: card?.categoryId,
      });
      return;
    }
    if (sheet.kind === "batch-move") {
      body.innerHTML = categoryPickerHtml(state, {
        locale,
        title: t()("batchMoveTitle"),
        confirmAction: "batch-move-confirm",
      });
      return;
    }
    if (sheet.kind === "recent-deleted") {
      body.innerHTML = recentDeletedHtml(state, { locale });
      return;
    }
    if (sheet.kind === "settings") {
      body.innerHTML = settingsHtml({
        locale,
        searchQuery: settingsQuery,
        expandedFolds: [...expandedFolds],
        bookmarksHidden: Boolean(ui.bookmarksHidden),
        snapshots: loadSnapshots(prefsStorage).map((s) => ({ id: s.id, at: s.at })),
        closeOnOutside: extPrefs.closeOnOutside,
        entryMode: extPrefs.entryMode,
        sites: SITE_ADAPTERS.map((site) => ({
          id: site.id,
          name: site.name,
          enabled: !extPrefs.disabledSites.includes(site.id),
        })),
        customSites: extPrefs.customSites,
        currentHost: host.currentHost,
        prefillCustomHost: host.prefillCustomHost,
        sync: {
          color: syncStatusColor(syncPrefs),
          message: syncPrefs.lastMessage || (syncPrefs.pairToken ? "已配对，等待同步" : "尚未配对"),
          paired: Boolean(syncPrefs.pairToken),
          dshBaseUrl: syncPrefs.dshBaseUrl,
          githubEnabled: syncPrefs.githubEnabled,
          githubOwner: syncPrefs.githubOwner,
          githubRepo: syncPrefs.githubRepo,
          hasGithubToken: Boolean(syncPrefs.githubToken),
          lastSyncAt: syncPrefs.lastSyncAt,
        },
      });
      if (settingsQuery) applySettingsSearch(settingsQuery);
      return;
    }
    // 列表：下拉刷新指示 + 批量栏 + 标签 chips + 卡片（搜索时链接同出带 🔗）
    const pull = `<div class="pb-pull" data-pull-indicator>${iconSvg("chevronDown", 18)}</div>`;
    if (bookmarkFolderId !== undefined && !query.trim()) {
      body.innerHTML = pull + linkListHtml(linksForBookmarkView(state, bookmarkFolderId), { locale });
      return;
    }
    const cards = visibleCards(
      state,
      {
        categoryId,
        query,
        tag: "",
        tags: [...selectedTags],
      },
      // 长按拖动排序后该分类切手动顺序（ui.sortByCategory），否则综合分会把拖动结果冲掉；
      // 搜索/标签筛选时仍走综合分，手动顺序只在干净分类视图生效
      ui.sortByCategory?.[categoryId] === "manual" && !query.trim() && !selectedTags.size
        ? "manual"
        : "usage",
    );
    const favoriteIds = new Set<string>(
      state.cards
        .filter((c: any) => !c.deletedAt && c.categoryId === "cat_quick" && c.sourceCardId)
        .map((c: any) => c.sourceCardId as string),
    );
    const matchedLinks =
      query.trim() && !ui.bookmarksHidden ? searchLinks(state.links || [], query) : [];
    body.innerHTML =
      pull +
      (batchMode ? batchBarHtml(batchSelected.size, { locale }) : "") +
      tagChipsHtml(tagChipsForDisplay(allTags(state), selectedTags), selectedTags, { locale }) +
      (cards.length || !matchedLinks.length
        ? cardListHtml(state, cards, {
            insertLabel: insertLabel(),
            favoriteIds,
            locale,
            batchMode,
            selectedIds: batchSelected,
          })
        : "") +
      (matchedLinks.length ? linkListHtml(matchedLinks, { locale, search: true }) : "");
  }

  const selectionText = (): string => {
    try {
      return host.selectionText?.() || "";
    } catch {
      return "";
    }
  };
  const macros = (text: string): string => applySystemMacros(text, new Date(), selectionText());

  async function doInsert(card: any, text: string, mode: "replace" | "append"): Promise<void> {
    const outcome = await host.onInsert(text, mode, card);
    toast(outcome.message, !outcome.ok);
    if (outcome.ok) {
      try {
        store.recordUsage(card.id);
      } catch {
        /* 使用计数失败不阻断填入结果 */
      }
      sheet = { kind: "list" };
      render();
      host.onClose?.();
    }
  }

  /** 选中卡片：需要变量填充时先开表单，否则直接填入（系统宏始终自动替换） */
  function selectCard(card: any, mode: "replace" | "append"): boolean {
    const prompt = promptOf(card);
    if (shouldPromptVars({ manualVars: card.manualVars, prompt }) && promptableVariables(prompt).length) {
      openSheet({ kind: "vars", cardId: card.id, mode });
      render();
      return true;
    }
    void doInsert(card, macros(prompt), mode);
    return false;
  }

  /**
   * 预览底部追加/替换：不弹变量填写、原文占位填入（仅系统宏替换）。
   * 正文改动按三选一处置：本次有效不存 / 覆盖保存后填入 / 另存跳编辑器保存后填入。
   */
  function previewInsert(card: any, mode: "replace" | "append"): void {
    ui.lastPreviewInsertMode = mode;
    savePrefs();
    const draft = (shadow.querySelector("#pb-preview-text") as HTMLTextAreaElement)?.value ?? promptOf(card);
    const dirty = draft !== promptOf(card);
    const selected = (
      shadow.querySelector('input[name="pb-preview-save"]:checked') as HTMLInputElement | null
    )?.value as "once" | "overwrite" | "saveAs" | undefined;
    const action = resolvePreviewSaveMode(dirty, selected);
    if (action === "saveAs") {
      openSheet({
        kind: "editor",
        cardId: null,
        prefill: { title: titleOf(card), prompt: draft, categoryId: card.categoryId },
        afterInsertMode: mode,
      });
      render();
      return;
    }
    if (action === "overwrite") {
      try {
        if (locale === "en" && hasLocalizedContent(card)) {
          store.updateCard(card.id, { promptEn: draft });
        } else {
          store.updateCard(card.id, { prompt: draft, promptEn: null });
        }
      } catch {
        toast(t()("toastSaveFailed"), true);
        return;
      }
    }
    void doInsert(card, macros(draft), mode);
  }

  function download(filename: string, text: string, type: string): void {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleImport(file: File): Promise<void> {
    const tr = t();
    try {
      const text = await file.text();
      const parsed = parseImportFile(text);
      if (!parsed.ok) {
        toast(tr("toastImportFailed"), true);
        return;
      }
      const merge = window.confirm(tr("confirmImportMerge", { count: parsed.data.cards.length }));
      let mode: "merge" | "replace" = "merge";
      if (!merge) {
        if (!window.confirm(tr("confirmImportReplace"))) return;
        mode = "replace";
      }
      const result = importIntoStore(store, parsed.data, mode);
      sheet = { kind: "list" };
      render();
      toast(tr("toastImportDone", { added: result.added, skipped: result.skipped.length }));
    } catch {
      toast(tr("toastImportFailedGeneric"), true);
    }
  }

  async function handleBookmarksImport(file: File): Promise<void> {
    const tr = t();
    try {
      const parsed = parseBookmarksHtml(await file.text());
      const state: any = store.state;
      const existingUrls = new Set<string>((state.links || []).map((l: any) => l.url));
      const folderPaths = new Set<string>();
      for (const cat of state.categories) {
        if (cat.kind !== "bookmark-folder") continue;
        const names = [cat.name];
        let cur = cat;
        const seen = new Set([cat.id]);
        while (cur.parentId && !seen.has(cur.parentId)) {
          const parent = state.categories.find((c: any) => c.id === cur.parentId);
          if (!parent) break;
          names.unshift(parent.name);
          seen.add(parent.id);
          cur = parent;
        }
        folderPaths.add(names.join("\u0001"));
      }
      const plan = planBookmarkImport(parsed, existingUrls, folderPaths);
      const ok = window.confirm(
        tr("confirmBookmarksImport", {
          folders: plan.folderCount,
          links: plan.linkCount,
          skipped: plan.skippedCount,
          dup: plan.duplicateCount,
          invalid: plan.invalidCount,
        }),
      );
      if (!ok) return;
      const result = store.importBookmarks(parsed);
      ui.bookmarksHidden = false;
      ui.bookmarksCollapsed = false;
      savePrefs();
      bookmarkFolderId = null;
      sheet = { kind: "list" };
      render();
      toast(
        tr("toastBookmarksImported", {
          folders: result.foldersCreated,
          links: result.linksAdded,
          skipped: result.skipped,
        }),
      );
    } catch {
      toast(tr("toastBookmarksFailed"), true);
    }
  }

  function toggleCollapsed(id: string): void {
    const set = new Set<string>(ui.collapsedCategoryIds || []);
    if (set.has(id)) set.delete(id);
    else set.add(id);
    ui.collapsedCategoryIds = [...set];
    savePrefs();
    render();
  }

  function saveEditor(id: string, card: any): void {
    const tr = t();
    const title = (shadow.querySelector("#pb-edit-title") as HTMLInputElement)?.value.trim();
    if (!title) {
      toast(tr("toastTitleRequired"), true);
      return;
    }
    const category = (shadow.querySelector("#pb-edit-category") as HTMLSelectElement)?.value;
    const tags = ((shadow.querySelector("#pb-edit-tags") as HTMLInputElement)?.value || "")
      .split(/[,，]/)
      .map((x) => x.trim())
      .filter(Boolean);
    const prompt = (shadow.querySelector("#pb-edit-prompt") as HTMLTextAreaElement)?.value || "";
    const manualRaw = (shadow.querySelector("#pb-edit-manual") as HTMLSelectElement)?.value;
    const manualVars = manualRaw === "true" ? true : manualRaw === "false" ? false : undefined;
    const afterInsertMode = sheet.kind === "editor" ? sheet.afterInsertMode : undefined;
    try {
      if (id && card) {
        if (locale === "en" && hasLocalizedContent(card)) {
          // 英文界面编辑预置卡只改英文对应，中文原文保留
          store.updateCard(id, {
            titleEn: title,
            promptEn: prompt,
            tagsEn: tags,
            categoryId: category,
            manualVars: manualVars === undefined ? null : manualVars,
          });
        } else {
          store.updateCard(id, {
            title,
            prompt,
            titleEn: null,
            promptEn: null,
            tagsEn: null,
            categoryId: category,
            tags,
            manualVars: manualVars === undefined ? null : manualVars,
          });
        }
        toast(tr("toastSaved"));
        sheet = { kind: "list" };
        render();
      } else {
        const created = store.addCard({
          title,
          prompt,
          categoryId: category,
          tags,
          manualVars,
          locale,
        });
        toast(tr("toastCreated"));
        if (afterInsertMode) {
          // 预览另存：保存后直接按原追加/替换填入改后正文（先回列表，填入失败不重复建卡）
          sheet = { kind: "list" };
          render();
          void doInsert(created, macros(prompt), afterInsertMode);
        } else {
          sheet = { kind: "list" };
          render();
        }
      }
    } catch {
      toast(tr("toastSaveFailed"), true);
    }
  }

  function saveCategory(id: string): void {
    const tr = t();
    const name = (shadow.querySelector("#pb-cat-name") as HTMLInputElement)?.value.trim() || "";
    const parentId = (shadow.querySelector("#pb-cat-parent") as HTMLSelectElement)?.value || "";
    const url = (shadow.querySelector("#pb-cat-url") as HTMLInputElement)?.value.trim() || "";
    const errorEl = shadow.querySelector("[data-cat-error]") as HTMLElement | null;
    try {
      if (id) {
        const cat = store.state.categories.find((c: any) => c.id === id);
        const patch: any = { name, url: url || null };
        if (cat?.builtin !== "primary") patch.parentId = parentId || null;
        store.updateCategory(id, patch);
        toast(tr("toastCategorySaved"));
      } else {
        const cat = store.addCategory(name, undefined, {
          parentId: parentId || undefined,
          url: url || undefined,
        });
        categoryId = cat.id;
        bookmarkFolderId = undefined;
        toast(tr("toastCategoryCreated"));
      }
      sheet = { kind: "list" };
      render();
    } catch (e: any) {
      const message = categoryErrorText(String(e?.message || e), locale);
      if (errorEl) {
        errorEl.textContent = message;
        errorEl.hidden = false;
      }
      toast(message, true);
    }
  }

  const onClick = (event: Event) => {
    if (Date.now() < suppressClickUntil) {
      // 长按/滑动已处理：吞掉随后的 click，不误填入
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const targetEl = event.target as HTMLElement;
    const dropdownValueEl = targetEl.closest<HTMLElement>("[data-dropdown-value]");
    if (dropdownValueEl && menuContext?.kind === "dropdown") {
      const { select, label } = menuContext;
      const value = dropdownValueEl.dataset.dropdownValue || "";
      closeMenu();
      select.value = value;
      const option = [...select.options].find((o) => o.value === value);
      if (label && option) label.textContent = option.textContent;
      select.dispatchEvent(new Event("input", { bubbles: true }));
      select.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }
    const menuTarget = targetEl.closest<HTMLElement>("[data-menu-action]");
    if (menuTarget) {
      handleMenuAction(menuTarget.dataset.menuAction || "");
      return;
    }
    const target = targetEl.closest<HTMLElement>("[data-action]");
    if (!menuEl.hidden && target?.dataset.action !== "dropdown") closeMenu();
    if (!target) return;
    const action = target.dataset.action || "";
    const id = target.dataset.id || "";
    const card = id ? cardById(id) : undefined;
    const tr = t();
    switch (action) {
      case "close":
      case "close-panel":
        host.onClose?.();
        break;
      case "dropdown": {
        const wrap = target.closest(".pb-dropdown");
        const select = wrap?.querySelector("select") as HTMLSelectElement | null;
        if (!select) break;
        if (menuContext?.kind === "dropdown" && menuContext.select === select && !menuEl.hidden) {
          closeMenu();
          break;
        }
        const options = [...select.options].map((o) => ({
          value: o.value,
          label: o.textContent || o.value,
        }));
        menuContext = {
          kind: "dropdown",
          select,
          label: target.querySelector(".pb-select-label") as HTMLElement | null,
        };
        target.setAttribute("aria-expanded", "true");
        const rect = target.getBoundingClientRect();
        openMenuHtml(dropdownMenuHtml(options, select.value), rect.left, rect.bottom + 4, rect.width);
        break;
      }
      case "settings":
        openSheet({ kind: "settings" });
        render();
        break;
      case "toggle-fold": {
        // 折叠展开不进 sheet 导航栈，Esc 仍逐级退（菜单→子界面→面板）
        const foldId = id;
        const bodyEl = shadow.querySelector<HTMLElement>(`[data-fold-body="${foldId}"]`);
        if (bodyEl) {
          bodyEl.hidden = !bodyEl.hidden;
          if (bodyEl.hidden) expandedFolds.delete(foldId);
          else expandedFolds.add(foldId);
          target.setAttribute("aria-expanded", String(!bodyEl.hidden));
        }
        break;
      }
      case "sync-pair": {
        const baseRaw = (shadow.querySelector("#pb-sync-base") as HTMLInputElement)?.value.trim();
        const code = (shadow.querySelector("#pb-sync-code") as HTMLInputElement)?.value.trim();
        if (baseRaw) {
          const base = validateDshBaseUrl(baseRaw);
          if (!base) { toast(`配对失败：${syncFailureMessage("connect", "BAD_ADDRESS")}`, true); break; }
          syncPrefs.dshBaseUrl = base;
        }
        if (!code) { toast("先在 DSH 设置里生成配对码，再填到这里", true); break; }
        void (async () => {
          try {
            syncPrefs.pairToken = await exchangePairCode({
              prefs: syncPrefs, code, fetchFn: syncFetch,
            });
            syncPrefs.localEnabled = true;
            syncPrefs.lastErrorCode = "";
            syncPrefs.lastErrorStage = "";
            syncPrefs.lastHttpStatus = 0;
            saveSyncPrefs(prefsStorage, syncPrefs);
            toast("配对成功，正在同步…");
            await runSyncRound(true);
          } catch (e: any) {
            // 按真实原因分类文案（连接拒绝/预检/路由/配对码错各异），并记状态供诊断
            const errCode = String(e?.message || "UNKNOWN");
            const message = syncFailureMessage(e?.stage || "auth", errCode);
            syncPrefs.lastStatus = "error";
            syncPrefs.lastMessage = message;
            syncPrefs.lastErrorCode = errCode;
            syncPrefs.lastErrorStage = e?.stage || "auth";
            syncPrefs.lastHttpStatus = Number(e?.httpStatus || 0);
            saveSyncPrefs(prefsStorage, syncPrefs);
            toast(`配对失败：${message}`, true);
            render();
          }
        })();
        break;
      }
      case "sync-unpair": {
        if (!window.confirm(tr("confirmUnpair"))) break;
        syncPrefs.pairToken = "";
        syncPrefs.lastStatus = syncPrefs.githubEnabled ? syncPrefs.lastStatus : "idle";
        syncPrefs.lastMessage = "";
        syncPrefs.lastErrorCode = "";
        syncPrefs.lastErrorStage = "";
        syncPrefs.lastHttpStatus = 0;
        saveSyncPrefs(prefsStorage, syncPrefs);
        toast(tr("toastUnpaired"));
        render();
        break;
      }
      case "sync-copy-diagnostic": {
        void copyText(
          buildSyncDiagnostic(syncPrefs, {
            version: PANEL_VERSION,
            originType: syncOriginType(window.location.protocol),
          }),
          tr("toastDiagnosticCopied"),
        );
        break;
      }
      case "sync-now":
        void runSyncRound(true);
        break;
      case "sync-github-toggle": {
        syncPrefs.githubOwner = (shadow.querySelector("#pb-sync-gh-owner") as HTMLInputElement)?.value.trim() || syncPrefs.githubOwner;
        syncPrefs.githubRepo = (shadow.querySelector("#pb-sync-gh-repo") as HTMLInputElement)?.value.trim() || syncPrefs.githubRepo;
        const ghToken = (shadow.querySelector("#pb-sync-gh-token") as HTMLInputElement)?.value.trim();
        if (ghToken) syncPrefs.githubToken = ghToken;
        syncPrefs.githubEnabled = !syncPrefs.githubEnabled;
        if (!syncPrefs.githubEnabled && /github/i.test(syncPrefs.lastMessage || "")) {
          // 关掉后清掉历史 GitHub 成功文案，状态行不得继续显示已同步假成功
          syncPrefs.lastMessage = "";
          if (!syncPrefs.pairToken) syncPrefs.lastStatus = "idle";
        }
        saveSyncPrefs(prefsStorage, syncPrefs);
        render();
        break;
      }
      case "sync-github-save": {
        syncPrefs.githubOwner = (shadow.querySelector("#pb-sync-gh-owner") as HTMLInputElement)?.value.trim() || "";
        syncPrefs.githubRepo = (shadow.querySelector("#pb-sync-gh-repo") as HTMLInputElement)?.value.trim() || "";
        const ghToken2 = (shadow.querySelector("#pb-sync-gh-token") as HTMLInputElement)?.value.trim();
        if (ghToken2) syncPrefs.githubToken = ghToken2;
        syncPrefs.githubEnabled = true;
        saveSyncPrefs(prefsStorage, syncPrefs);
        void runSyncRound(true);
        break;
      }
      case "set-locale": {
        const next = target.dataset.locale === "en" ? "en" : "zh";
        locale = next;
        ui.locale = next;
        savePrefs();
        render();
        break;
      }
      case "toggle-bookmarks-hidden":
        ui.bookmarksHidden = !ui.bookmarksHidden;
        if (ui.bookmarksHidden) bookmarkFolderId = undefined;
        savePrefs();
        render();
        break;
      case "category":
        categoryId = id;
        bookmarkFolderId = undefined;
        sheet = { kind: "list" };
        render();
        break;
      case "cat-toggle":
      case "folder-toggle":
        event.stopPropagation();
        toggleCollapsed(id);
        break;
      case "cat-link":
        event.stopPropagation(); // 外链跳转不切换分类
        break;
      case "bookmarks-root":
        bookmarkFolderId = null;
        sheet = { kind: "list" };
        render();
        break;
      case "bookmarks-toggle":
        event.stopPropagation();
        ui.bookmarksCollapsed = !ui.bookmarksCollapsed;
        savePrefs();
        render();
        break;
      case "bookmark-folder":
        bookmarkFolderId = id;
        sheet = { kind: "list" };
        render();
        break;
      case "open-link": {
        const url = target.dataset.url || "";
        if (url) window.open(url, "_blank", "noopener,noreferrer");
        break;
      }
      case "recent-deleted":
        bookmarkFolderId = undefined;
        openSheet({ kind: "recent-deleted" });
        render();
        break;
      case "new-category":
        openSheet({ kind: "category-editor", catId: null });
        render();
        break;
      case "cat-save":
        saveCategory(id);
        break;
      case "cat-delete": {
        const cat = store.state.categories.find((c: any) => c.id === id);
        if (cat) deleteCategoryFlow(cat);
        break;
      }
      case "tag": {
        const next = toggleTagSelection([...selectedTags], target.dataset.tag || "");
        selectedTags.clear();
        for (const tag of next) selectedTags.add(tag);
        render();
        break;
      }
      case "tags-clear":
        selectedTags.clear();
        render();
        break;
      case "batch-toggle-mode":
        batchMode = !batchMode;
        if (!batchMode) batchSelected.clear();
        sheet = { kind: "list" };
        render();
        break;
      case "batch-exit":
        batchMode = false;
        batchSelected.clear();
        render();
        break;
      case "batch-toggle":
        if (batchSelected.has(id)) batchSelected.delete(id);
        else batchSelected.add(id);
        render();
        break;
      case "batch-move":
        if (batchSelected.size) {
          openSheet({ kind: "batch-move" });
          render();
        }
        break;
      case "batch-move-confirm": {
        const targetCat = (shadow.querySelector("#pb-pick-category") as HTMLSelectElement)?.value;
        if (targetCat && batchSelected.size) {
          const count = batchSelected.size;
          store.batchMove([...batchSelected], targetCat);
          batchSelected.clear();
          batchMode = false;
          sheet = { kind: "list" };
          render();
          toast(tr("toastBatchMoved", { count }));
        }
        break;
      }
      case "batch-tag": {
        if (!batchSelected.size) break;
        const input = window.prompt(tr("batchTagPrompt"), "");
        if (input === null) break;
        const tags = input.split(/[,，]/).map((x) => x.trim()).filter(Boolean);
        if (!tags.length) break;
        const count = batchSelected.size;
        store.batchTag([...batchSelected], tags);
        batchSelected.clear();
        batchMode = false;
        render();
        toast(tr("toastBatchTagged", { count }));
        break;
      }
      case "batch-delete": {
        if (!batchSelected.size) break;
        if (!window.confirm(tr("confirmBatchDelete", { count: batchSelected.size }))) break;
        const count = batchSelected.size;
        store.batchDelete([...batchSelected]);
        batchSelected.clear();
        batchMode = false;
        render();
        toast(tr("toastBatchDeleted", { count }));
        break;
      }
      case "batch-export": {
        if (!batchSelected.size) break;
        const cards = store.state.cards.filter((c: any) => batchSelected.has(c.id));
        download(
          "promptbox-selected.json",
          exportExtJson({ ...store.state, cards }),
          "application/json",
        );
        toast(tr("toastBatchExported", { count: cards.length }));
        break;
      }
      case "move-confirm": {
        const targetCat = (shadow.querySelector("#pb-pick-category") as HTMLSelectElement)?.value;
        if (card && targetCat) {
          store.moveCard(card.id, targetCat);
          const cat = store.state.categories.find((c: any) => c.id === targetCat);
          sheet = { kind: "list" };
          render();
          toast(tr("toastMoved", { name: cat?.name || targetCat }));
        }
        break;
      }
      case "fill":
        // 单击卡片：有变量进变量界面、无变量直接填入（旧填入/追加按钮已删）
        if (card) selectCard(card, "replace");
        break;
      case "preview":
        openSheet({ kind: "preview", cardId: id });
        render();
        break;
      case "preview-append":
        if (card) previewInsert(card, "append");
        break;
      case "preview-replace":
        if (card) previewInsert(card, "replace");
        break;
      case "edit":
        openSheet({ kind: "editor", cardId: id });
        render();
        break;
      case "new":
        openSheet({ kind: "editor", cardId: null });
        render();
        break;
      case "back":
        if (sheetDirty() && !window.confirm(tr("confirmDiscard"))) break;
        goBackSheet();
        render();
        break;
      case "favorite":
        if (card) toggleFavorite(card);
        break;
      case "polish": {
        const promptEl = shadow.querySelector("#pb-edit-prompt") as HTMLTextAreaElement | null;
        if (promptEl) {
          promptEl.value = polishLocally(promptEl.value, locale).text;
          promptEl.focus();
          toast(tr("polished"));
        }
        break;
      }
      case "fill-raw":
        if (card) {
          void doInsert(
            card,
            macros(promptOf(card)),
            sheet.kind === "vars" ? sheet.mode : "replace",
          );
        }
        break;
      case "vars-fill":
      case "vars-append": {
        if (!card) break;
        const values: Record<string, string> = {};
        shadow.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-var]").forEach((input) => {
          values[input.dataset.var || ""] = input.value;
        });
        saveVarMemory(varMemoryStorage, card.id, values);
        const text = fillVariables(promptOf(card), values, new Date(), selectionText());
        void doInsert(card, text, action === "vars-append" ? "append" : "replace");
        break;
      }
      case "save":
        saveEditor(id, card);
        break;
      case "delete":
        if (card) deleteCard(card);
        break;
      case "restore": {
        const restored = store.restoreCard(id);
        render();
        if (restored) toast(tr("toastRestored"));
        break;
      }
      case "purge": {
        const deleted = store.state.cards.find((c: any) => c.id === id && c.deletedAt);
        if (deleted && window.confirm(tr("confirmPurge", { title: titleOf(deleted) }))) {
          store.purgeCard(id);
          render();
          toast(tr("toastPurged"));
        }
        break;
      }
      case "clear-deleted": {
        const count = store.state.cards.filter((c: any) => c.deletedAt).length;
        if (count && window.confirm(tr("confirmClearDeleted", { count }))) {
          store.clearRecentDeleted();
          render();
          toast(tr("toastClearedDeleted"));
        }
        break;
      }
      case "import":
        fileInput.click();
        break;
      case "import-bookmarks":
        bookmarksFileInput.click();
        break;
      case "export-md":
        download(mdFilename(), exportExtMarkdown(store.state), "text/markdown");
        toast(tr("toastExportedMd"));
        break;
      case "export-json":
        download("promptbox-export.json", exportExtJson(store.state), "application/json");
        toast(tr("toastExportedJson"));
        break;
      case "backup-now": {
        const result = saveSnapshot(prefsStorage, {
          md: exportExtMarkdown(store.state),
          json: exportExtJson(store.state),
        });
        render();
        toast(
          result.saved
            ? tr("toastBackupDone")
            : result.reason === "TOO_LARGE"
              ? tr("toastBackupTooLarge")
              : tr("toastBackupFailed"),
          !result.saved,
        );
        break;
      }
      case "backup-export":
      case "backup-export-json": {
        const snap = loadSnapshots(prefsStorage).find((s) => s.id === id);
        if (snap) {
          if (action === "backup-export") {
            download(mdFilename(snap.at), snap.md, "text/markdown");
          } else {
            download("promptbox-backup.json", snap.json, "application/json");
          }
        }
        break;
      }
      case "backup-delete":
        removeSnapshot(prefsStorage, id);
        render();
        toast(tr("toastBackupDeleted"));
        break;
      case "toggle-close-outside":
        extPrefs = { ...extPrefs, closeOnOutside: !extPrefs.closeOnOutside };
        persistExtPrefs();
        render();
        break;
      case "set-entry-mode": {
        const mode: EntryMode = target.dataset.mode === "icon-only" ? "icon-only" : "icon-text";
        extPrefs = { ...extPrefs, entryMode: mode };
        persistExtPrefs();
        host.onEntryModeChange?.(mode);
        render();
        toast(tr("toastEntryMode"));
        break;
      }
      case "reset-entry-position":
        host.onResetEntryPosition?.();
        toast(tr("toastPositionReset"));
        break;
      case "toggle-site": {
        extPrefs = toggleSiteDisabled(extPrefs, id);
        persistExtPrefs();
        render();
        toast(tr(extPrefs.disabledSites.includes(id) ? "toastSiteOff" : "toastSiteOn"));
        break;
      }
      case "add-current-site":
      case "add-custom-site": {
        const raw =
          action === "add-current-site"
            ? id
            : (shadow.querySelector("#pb-custom-host") as HTMLInputElement | null)?.value || "";
        const hostName = normalizeHostname(raw);
        if (!hostName) {
          toast(tr("toastCustomInvalid"), true);
          break;
        }
        if (SITE_ADAPTERS.some((site) => site.hosts.includes(hostName))) {
          // 默认站点无需授权：确保开关开启即可
          extPrefs = { ...extPrefs, disabledSites: extPrefs.disabledSites.filter((x) => x !== SITE_ADAPTERS.find((site) => site.hosts.includes(hostName))!.id) };
          persistExtPrefs();
          render();
          toast(tr("toastSiteOn"));
          break;
        }
        void (async () => {
          const result = host.requestCustomSite ? await host.requestCustomSite(hostName).catch(() => false) : false;
          if (result === "opened") {
            toast(tr("toastCustomOpened"));
            return;
          }
          if (!result) {
            toast(tr("toastCustomDenied"), true);
            return;
          }
          extPrefs = addCustomSite(extPrefs, hostName);
          persistExtPrefs();
          render();
          toast(tr("toastCustomAdded", { host: hostName }));
        })();
        break;
      }
      case "remove-custom-site":
        void (async () => {
          await host.removeCustomSite?.(id).catch(() => undefined);
          extPrefs = removeCustomSite(extPrefs, id);
          persistExtPrefs();
          render();
          toast(tr("toastCustomRemoved", { host: id }));
        })();
        break;
      case "mail-export": {
        // 邮件导出：先下载 MD+JSON 附件，再 mailto 唤起邮件客户端预填摘要
        download(mdFilename(), exportExtMarkdown(store.state), "text/markdown");
        download("promptbox-export.json", exportExtJson(store.state), "application/json");
        const mailto = buildMailto({
          cardCount: store.state.cards.filter((c: any) => !c.deletedAt).length,
          categoryCount: store.state.categories.length,
          version: PANEL_VERSION,
          locale,
        });
        window.location.href = mailto;
        toast(tr("toastMailExport"));
        break;
      }
      case "clear-user-cards": {
        if (!window.confirm(tr("confirmClearUserCards"))) break;
        const mine = store.state.cards.filter((c: any) => !c.deletedAt && !c.presetId);
        for (const c of mine) store.removeCard(c.id);
        render();
        toast(tr("toastClearedUserCards", { count: mine.length }));
        break;
      }
      case "reset-ext-prefs":
        if (!window.confirm(tr("confirmResetExtPrefs"))) break;
        extPrefs = { entryMode: "icon-text", closeOnOutside: true, disabledSites: [], customSites: extPrefs.customSites };
        persistExtPrefs();
        host.onEntryModeChange?.(extPrefs.entryMode);
        render();
        toast(tr("toastPrefsReset"));
        break;
    }
  };

  // ---- 右键 / 长按菜单触发（卡片、快捷 chips、分类、链接、收藏夹文件夹）----
  type MenuTarget =
    | { card: any }
    | { cat: any }
    | { link: any }
    | { folder: any };
  function menuTargetOf(event: Event): MenuTarget | null {
    const el = event.target as HTMLElement;
    const cardEl = el.closest<HTMLElement>(".pb-card[data-id], .pb-chip[data-id]");
    if (cardEl?.dataset.id) {
      const card = cardById(cardEl.dataset.id);
      if (card) return { card };
    }
    const linkEl = el.closest<HTMLElement>(".pb-link[data-id]");
    if (linkEl?.dataset.id) {
      const link = (store.state.links || []).find((l: any) => l.id === linkEl.dataset.id);
      if (link) return { link };
    }
    const folderEl = el.closest<HTMLElement>(".pb-bookmark-folder[data-id]");
    if (folderEl?.dataset.id) {
      const folder = store.state.categories.find((c: any) => c.id === folderEl.dataset.id);
      if (folder) return { folder };
    }
    const catEl = el.closest<HTMLElement>('.pb-cat[data-action="category"][data-id]');
    if (catEl?.dataset.id) {
      const cat = store.state.categories.find((c: any) => c.id === catEl.dataset.id);
      if (cat) return { cat };
    }
    return null;
  }

  function openMenuFor(target: MenuTarget, x: number, y: number): boolean {
    if ("card" in target) openCardMenu(target.card, x, y);
    else if ("link" in target) openLinkMenu(target.link, x, y);
    else if ("folder" in target) openFolderMenu(target.folder, x, y);
    else return openCategoryMenu(target.cat, x, y);
    return true;
  }

  const onContextMenu = (event: MouseEvent) => {
    if (gesture?.lifted) {
      event.preventDefault(); // 长按抬起/拖动中不弹原生或自绘菜单
      return;
    }
    // 长按刚开过菜单时浏览器可能补发 contextmenu：去重不重开
    if (Date.now() - menuOpenedAt < 600 && !menuEl.hidden) {
      event.preventDefault();
      return;
    }
    const target = menuTargetOf(event);
    if (!target) return; // 非卡片/分类/链接区域保留原生菜单
    if (openMenuFor(target, event.clientX, event.clientY)) {
      event.preventDefault(); // 右键不触发填入/拖动
      event.stopPropagation();
    }
  };

  // ---- 手势：长按菜单/拖动 / 卡片滑动 / sheet 下滑退一级 / 列表下拉刷新 ----
  // 横向位移占优才接管卡片滑动，纵向交给滚动；长按移动超阈值取消；
  // sheet 只认顶部把手/标题下拉；下拉刷新只认列表顶部下拉。
  // 长按卡片/分类先「抬起」：松手未动开右键菜单（原行为），移动则进入拖动——
  // 卡片拖到分类栏落位归类、拖到其他卡片前后排序；分类只在同级内排序不跨级。
  type DropInfo =
    | { kind: "card-category"; catId: string }
    | { kind: "card-reorder"; targetId: string; before: boolean }
    | { kind: "category-reorder"; targetId: string; before: boolean };
  interface Gesture {
    pointerId: number;
    startX: number;
    startY: number;
    mode: "pending" | "swipe" | "sheet" | "pull" | "scroll";
    cardEl: HTMLElement | null;
    cardId: string;
    baseOffset: number;
    sheetEl: HTMLElement | null;
    pullCandidate: boolean;
    longPressTimer: ReturnType<typeof setTimeout> | null;
    longFired: boolean;
    menuTarget: MenuTarget | null;
    dragKind: "card" | "category" | null;
    dragId: string;
    dragEl: HTMLElement | null;
    grabDX: number;
    grabDY: number;
    lifted: boolean;
    dragging: boolean;
    ghost: HTMLElement | null;
    dropEl: HTMLElement | null;
    dropInfo: DropInfo | null;
  }
  let gesture: Gesture | null = null;
  let pullHandledAt = 0;

  function cancelLongPress(g: Gesture | null): void {
    if (g?.longPressTimer) clearTimeout(g.longPressTimer);
    if (g) g.longPressTimer = null;
  }

  function pullIndicator(): HTMLElement | null {
    return shadow.querySelector("[data-pull-indicator]") as HTMLElement | null;
  }

  function setPull(dy: number): void {
    const indicator = pullIndicator();
    if (!indicator) return;
    indicator.style.height = `${Math.min(Math.max(dy, 0) * 0.6, 72)}px`;
    indicator.classList.toggle("ready", pullRefreshShouldTrigger(dy));
  }

  function finishPull(dy: number): void {
    const indicator = pullIndicator();
    if (indicator) {
      indicator.style.height = "0px";
      indicator.classList.remove("ready");
    }
    if (pullRefreshShouldTrigger(dy) && Date.now() - pullHandledAt > 500) {
      pullHandledAt = Date.now();
      render();
      toast(t()("toastRefreshed"));
    }
  }

  function clearDropHighlight(g: Gesture): void {
    g.dropEl?.classList.remove("pb-drop-target", "pb-drop-before", "pb-drop-after");
    g.dropEl = null;
    g.dropInfo = null;
  }

  function cleanupDrag(g: Gesture): void {
    clearDropHighlight(g);
    g.ghost?.remove();
    g.ghost = null;
    if (g.dragEl) {
      g.dragEl.classList.remove("pb-drag-lift", "pb-drag-source");
      g.dragEl.style.touchAction = "";
    }
    g.lifted = false;
    g.dragging = false;
  }

  const pointIn = (rect: DOMRect, x: number, y: number) =>
    x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;

  /** 拖动中命中判定：卡片先看分类栏（归类），再看卡片间隙（排序）；分类只看同级行 */
  function updateDropTarget(g: Gesture, x: number, y: number): void {
    clearDropHighlight(g);
    const catRows = [...rail.querySelectorAll<HTMLElement>('.pb-cat[data-action="category"][data-id]')];
    if (g.dragKind === "card") {
      const card = cardById(g.dragId);
      for (const row of catRows) {
        if (!pointIn(row.getBoundingClientRect(), x, y)) continue;
        const cat = store.state.categories.find((c: any) => c.id === row.dataset.id);
        if (cat && card && canDropCardOnCategory(cat) && cat.id !== card.categoryId) {
          g.dropEl = row;
          g.dropInfo = { kind: "card-category", catId: cat.id };
          row.classList.add("pb-drop-target");
        }
        return; // 指针在分类栏上：不落到卡片排序
      }
      // 搜索/标签筛选下顺序是综合分，拖动排序无意义，只允许拖入分类
      if (query.trim() || selectedTags.size) return;
      for (const el of shadow.querySelectorAll<HTMLElement>(".pb-card[data-id]")) {
        if (el.dataset.id === g.dragId) continue;
        const rect = el.getBoundingClientRect();
        if (!pointIn(rect, x, y)) continue;
        const before = y < rect.top + rect.height / 2;
        g.dropEl = el;
        g.dropInfo = { kind: "card-reorder", targetId: el.dataset.id || "", before };
        el.classList.add(before ? "pb-drop-before" : "pb-drop-after");
        return;
      }
      return;
    }
    if (g.dragKind === "category") {
      const siblings = new Set(categorySiblingIds(store.state.categories, g.dragId));
      for (const row of catRows) {
        const id = row.dataset.id || "";
        if (id === g.dragId || !siblings.has(id)) continue;
        const rect = row.getBoundingClientRect();
        if (!pointIn(rect, x, y)) continue;
        const before = y < rect.top + rect.height / 2;
        g.dropEl = row;
        g.dropInfo = { kind: "category-reorder", targetId: id, before };
        row.classList.add(before ? "pb-drop-before" : "pb-drop-after");
        return;
      }
    }
  }

  /** 拖到列表/分类栏边缘自动滚动（最小版：每 move 步进） */
  function dragAutoScroll(x: number, y: number): void {
    for (const container of [rail, body]) {
      const rect = container.getBoundingClientRect();
      if (x < rect.left || x > rect.right) continue;
      if (y < rect.top + 36) container.scrollTop -= 12;
      else if (y > rect.bottom - 36) container.scrollTop += 12;
    }
  }

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    const el = event.target as HTMLElement;
    const cardEl = el.closest<HTMLElement>(".pb-card[data-id]");
    const sheetGrab = el.closest<HTMLElement>(".pb-sheet-grab, .pb-sheet-title");
    // 标题栏整行是下拉热区，但返回/X 按钮区不触发下拉
    const sheetGrabEl = sheetGrab && !el.closest("button") ? sheetGrab : null;
    const sheetEl = sheetGrabEl?.closest<HTMLElement>(".pb-sheet") || null;
    const menuTarget = menuTargetOf(event);
    // 可拖对象：列表态卡片（批量模式不拖，避免与勾选冲突）、可排序分类行
    // （展开箭头/外链上按下不拖，保留原点按行为）
    let dragKind: Gesture["dragKind"] = null;
    let dragEl: HTMLElement | null = null;
    let dragId = "";
    if (sheet.kind === "list" && !batchMode && cardEl?.dataset.id && !el.closest(".pb-batch-check")) {
      if (cardById(cardEl.dataset.id)) {
        dragKind = "card";
        dragEl = cardEl;
        dragId = cardEl.dataset.id;
      }
    } else {
      const catEl = el.closest<HTMLElement>('.pb-cat[data-action="category"][data-id]');
      const cat = catEl?.dataset.id
        ? store.state.categories.find((c: any) => c.id === catEl.dataset.id)
        : null;
      if (
        catEl && cat && canReorderCategory(cat) &&
        !el.closest('[data-action="cat-toggle"], .pb-cat-link')
      ) {
        dragKind = "category";
        dragEl = catEl;
        dragId = cat.id;
      }
    }
    const dragRect = dragEl?.getBoundingClientRect();
    const g: Gesture = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      mode: "pending",
      cardEl: cardEl && !el.closest(".pb-batch-check") ? cardEl : null,
      cardId: cardEl?.dataset.id || "",
      baseOffset: cardEl ? parseFloat(cardEl.dataset.offset || "0") || 0 : 0,
      sheetEl: sheet.kind !== "list" ? sheetEl : null,
      pullCandidate: sheet.kind === "list" && body.contains(el) && body.scrollTop <= 0,
      longPressTimer: null,
      longFired: false,
      menuTarget,
      dragKind,
      dragId,
      dragEl,
      grabDX: dragRect ? event.clientX - dragRect.left : 0,
      grabDY: dragRect ? event.clientY - dragRect.top : 0,
      lifted: false,
      dragging: false,
      ghost: null,
      dropEl: null,
      dropInfo: null,
    };
    gesture = g;
    if (menuTarget) {
      // 长按约 400ms：可拖对象先抬起（移动=拖动、松手未动=菜单）；
      // 不可拖对象（链接/收藏夹/快捷 chips 等）直接开菜单（原行为）
      g.longPressTimer = setTimeout(() => {
        if (gesture !== g || g.mode !== "pending") return;
        try {
          navigator.vibrate?.(10);
        } catch {
          /* 无振动能力忽略 */
        }
        if (g.dragKind && g.dragEl) {
          g.lifted = true;
          g.dragEl.classList.add("pb-drag-lift");
          g.dragEl.style.touchAction = "none"; // 抬起后纵向移动不再被滚动接管
          return;
        }
        g.longFired = true;
        if (openMenuFor(menuTarget, g.startX, g.startY)) {
          suppressClickUntil = Date.now() + 600;
        }
      }, LONG_PRESS_MS);
    }
  };

  const onPointerMove = (event: PointerEvent) => {
    const g = gesture;
    if (!g || event.pointerId !== g.pointerId || g.longFired) return;
    const dx = event.clientX - g.startX;
    const dy = event.clientY - g.startY;
    if (g.lifted && g.dragEl) {
      if (!g.dragging && Math.hypot(dx, dy) > 8) {
        g.dragging = true;
        const rect = g.dragEl.getBoundingClientRect();
        const ghost = g.dragEl.cloneNode(true) as HTMLElement;
        ghost.classList.remove("pb-drag-lift", "active");
        ghost.classList.add("pb-drag-ghost");
        ghost.style.width = `${rect.width}px`;
        ghost.style.left = `${event.clientX - g.grabDX}px`;
        ghost.style.top = `${event.clientY - g.grabDY}px`;
        ghost.style.transform = "";
        shadow.appendChild(ghost);
        g.ghost = ghost;
        g.dragEl.classList.add("pb-drag-source");
        try {
          g.dragEl.setPointerCapture(event.pointerId);
        } catch {
          /* 捕获失败不影响拖动判定 */
        }
      }
      if (g.dragging && g.ghost) {
        g.ghost.style.left = `${event.clientX - g.grabDX}px`;
        g.ghost.style.top = `${event.clientY - g.grabDY}px`;
        dragAutoScroll(event.clientX, event.clientY);
        updateDropTarget(g, event.clientX, event.clientY);
      }
      return;
    }
    if (g.mode === "pending") {
      if (g.sheetEl && dy > 8 && dy > Math.abs(dx)) {
        g.mode = "sheet";
        cancelLongPress(g);
        g.sheetEl.style.transition = "none";
      } else if (g.cardEl && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        g.mode = "swipe";
        cancelLongPress(g);
        g.cardEl.style.transition = "none";
        try {
          g.cardEl.setPointerCapture(event.pointerId);
        } catch {
          /* 捕获失败不影响滑动判定 */
        }
      } else if (g.pullCandidate && dy > 12 && dy > Math.abs(dx) * 1.5 && body.scrollTop <= 0) {
        g.mode = "pull";
        cancelLongPress(g);
      } else if (longPressCancelled(dx, dy)) {
        cancelLongPress(g);
        if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) g.mode = "scroll";
      }
    }
    if (g.mode === "swipe" && g.cardEl) {
      const offset = Math.max(-180, Math.min(120, g.baseOffset + dx));
      g.cardEl.style.transform = `translateX(${offset}px)`;
    } else if (g.mode === "sheet" && g.sheetEl) {
      g.sheetEl.style.transform = `translateY(${Math.max(0, dy)}px)`;
    } else if (g.mode === "pull") {
      setPull(dy);
    }
  };

  function endGesture(event: PointerEvent, cancelled: boolean): void {
    const g = gesture;
    if (!g || event.pointerId !== g.pointerId) return;
    gesture = null;
    cancelLongPress(g);
    if (g.longFired) return;
    const dx = event.clientX - g.startX;
    const dy = event.clientY - g.startY;
    if (g.lifted) {
      const wasDragging = g.dragging;
      const drop = g.dropInfo;
      cleanupDrag(g);
      suppressClickUntil = Date.now() + 600; // 长按/拖动已处理，吞随后 click 不误填入/切分类
      if (cancelled) return;
      if (!wasDragging) {
        // 长按松手未动：开菜单（与原长按行为一致）
        if (g.menuTarget) openMenuFor(g.menuTarget, g.startX, g.startY);
        return;
      }
      if (!drop) return;
      if (drop.kind === "card-category") {
        const moved = store.moveCard(g.dragId, drop.catId);
        if (moved) {
          const cat = store.state.categories.find((c: any) => c.id === drop.catId);
          render();
          toast(t()("toastMoved", { name: cat?.name || drop.catId }));
        }
      } else if (drop.kind === "card-reorder") {
        const ids = visibleCardIds();
        const next = reorderIds(ids, g.dragId, drop.targetId, drop.before);
        if (next.join("\u0001") !== ids.join("\u0001")) {
          applyCardOrder(next, categoryId);
          render();
          toast(t()("toastReordered"));
        }
      } else {
        const ids = categorySiblingIds(store.state.categories, g.dragId);
        const next = reorderIds(ids, g.dragId, drop.targetId, drop.before);
        if (next.join("\u0001") !== ids.join("\u0001")) {
          applyCategoryOrder(next);
          render();
          toast(t()("toastReordered"));
        }
      }
      return;
    }
    if (g.mode === "swipe" && g.cardEl) {
      const cardEl = g.cardEl;
      cardEl.style.transition = "";
      if (Math.abs(dx) > 8) suppressClickUntil = Date.now() + 400;
      const final = Math.max(-180, Math.min(120, g.baseOffset + dx));
      const outcome = cancelled || Math.abs(dx) <= 8 ? "keep" : swipeOutcome(final);
      const card = cardById(g.cardId);
      if (outcome === "favorite" && card) {
        cardEl.dataset.offset = "0";
        cardEl.style.transform = "";
        toggleFavorite(card);
      } else if (outcome === "delete" && card) {
        cardEl.dataset.offset = "0";
        cardEl.style.transform = "";
        deleteCard(card);
      } else {
        const offset =
          outcome === "reveal-left"
            ? SWIPE_FAV_WIDTH
            : outcome === "reveal-right"
              ? -SWIPE_EDIT_DELETE_WIDTH
              : outcome === "keep"
                ? g.baseOffset
                : 0;
        cardEl.dataset.offset = String(offset);
        cardEl.style.transform = offset ? `translateX(${offset}px)` : "";
      }
    } else if (g.mode === "sheet" && g.sheetEl) {
      g.sheetEl.style.transition = "";
      if (Math.abs(dy) > 8) suppressClickUntil = Date.now() + 400;
      if (!cancelled && sheetDragShouldClose(dy)) {
        if (sheetDirty() && !window.confirm(t()("confirmDiscard"))) {
          g.sheetEl.style.transform = "";
          return;
        }
        goBackSheet(); // 下滑只退一级（子页→设置→列表），不直接关面板
        render();
      } else {
        g.sheetEl.style.transform = "";
      }
    } else if (g.mode === "pull") {
      if (Math.abs(dy) > 8) suppressClickUntil = Date.now() + 400;
      finishPull(cancelled ? 0 : dy);
    }
  }

  const onPointerUp = (event: PointerEvent) => endGesture(event, false);
  const onPointerCancel = (event: PointerEvent) => endGesture(event, true);

  // 触摸下拉刷新：列表顶部下拉时 preventDefault 阻止滚动链，驱动指示器；
  // 其余方向不拦截，纵向滚动照常。（鼠标下拉走上面的 pointer 手势）
  let touchPull: { startX: number; startY: number; active: boolean } | null = null;
  const onTouchStart = (event: TouchEvent) => {
    if (sheet.kind !== "list" || body.scrollTop > 0 || event.touches.length !== 1) {
      touchPull = null;
      return;
    }
    const touch = event.touches[0];
    touchPull = { startX: touch.clientX, startY: touch.clientY, active: false };
  };
  const onTouchMove = (event: TouchEvent) => {
    if (gesture?.lifted) return; // 长按拖动中，下拉刷新不抢手势
    if (!touchPull || event.touches.length !== 1) return;
    const touch = event.touches[0];
    const dx = touch.clientX - touchPull.startX;
    const dy = touch.clientY - touchPull.startY;
    if (dy > 0 && dy > Math.abs(dx) * 1.5 && body.scrollTop <= 0) {
      touchPull.active = true;
      event.preventDefault();
      setPull(dy);
    }
  };
  const onTouchEnd = (event: TouchEvent) => {
    if (!touchPull) return;
    const wasActive = touchPull.active;
    const dy = (event.changedTouches[0]?.clientY ?? touchPull.startY) - touchPull.startY;
    touchPull = null;
    if (wasActive) {
      suppressClickUntil = Date.now() + 400;
      finishPull(dy);
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      // Esc 逐级：菜单→sheet 在面板内处理并阻断冒泡；顶层放行给宿主关面板
      if (handleEscape()) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      const el = event.target as HTMLElement;
      if (el.closest("input, textarea, select, button, a")) return;
      const row = el.closest<HTMLElement>(".pb-cat[data-action], .pb-link[data-action]");
      if (row) {
        event.preventDefault();
        row.click();
      }
    }
  };

  const onDocumentPointerDown = (event: Event) => {
    if (menuEl.hidden) return;
    const path = typeof (event as any).composedPath === "function" ? (event as any).composedPath() : [];
    if (path.includes(menuEl)) return;
    // 点下拉按钮本身由 click 切换，不在这里先关掉
    if (path.some((n: any) => n?.dataset?.action === "dropdown")) return;
    closeMenu(); // 点面板外关闭菜单
  };

  shadow.addEventListener("contextmenu", onContextMenu as EventListener);
  shadow.addEventListener("pointerdown", onPointerDown as EventListener);
  shadow.addEventListener("pointermove", onPointerMove as EventListener);
  shadow.addEventListener("pointerup", onPointerUp as EventListener);
  shadow.addEventListener("pointercancel", onPointerCancel as EventListener);
  shadow.addEventListener("touchstart", onTouchStart as EventListener, { passive: true });
  shadow.addEventListener("touchmove", onTouchMove as EventListener, { passive: false });
  shadow.addEventListener("touchend", onTouchEnd as EventListener);
  shadow.addEventListener("touchcancel", onTouchEnd as EventListener);
  shadow.addEventListener("keydown", onKeyDown as EventListener, true);
  document.addEventListener("pointerdown", onDocumentPointerDown, true);

  shadow.addEventListener("click", onClick);
  const syncVarPreview = () => {
    if (sheet.kind !== "vars") return;
    const card = cardById(sheet.cardId);
    const previewEl = shadow.querySelector("[data-var-preview]");
    if (!card || !previewEl) return;
    const values: Record<string, string> = {};
    shadow.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-var]").forEach((input) => {
      values[input.dataset.var || ""] = input.value;
    });
    previewEl.innerHTML = variablePreviewHtml(promptOf(card), values);
  };
  const syncPreviewDirty = (event: Event) => {
    if ((event.target as HTMLElement).id !== "pb-preview-text" || sheet.kind !== "preview") return;
    const card = cardById(sheet.cardId);
    if (!card) return;
    const draft = (event.target as HTMLTextAreaElement).value;
    const dirty = draft !== promptOf(card);
    const modes = shadow.querySelector("[data-preview-save-modes]") as HTMLElement | null;
    if (modes) modes.hidden = !dirty;
    const dot = shadow.querySelector("[data-preview-dirty]") as HTMLElement | null;
    if (dot) dot.hidden = !dirty;
  };
  const syncSaveModeHighlight = (event: Event) => {
    const el = event.target as HTMLInputElement;
    if (el.name !== "pb-preview-save") return;
    shadow.querySelectorAll(".pb-save-option").forEach((option) => {
      const input = option.querySelector("input") as HTMLInputElement | null;
      option.classList.toggle("is-checked", Boolean(input?.checked));
    });
  };
  const onInput = (event: Event) => {
    const el = event.target as HTMLElement;
    if (el.id === "pb-settings-search") {
      settingsQuery = (el as HTMLInputElement).value;
      applySettingsSearch(settingsQuery);
      return;
    }
    syncVarPreview();
    syncPreviewDirty(event);
  };
  const onChange = (event: Event) => {
    syncVarPreview();
    syncSaveModeHighlight(event);
  };
  shadow.addEventListener("input", onInput);
  shadow.addEventListener("change", onChange);
  searchInput.addEventListener("input", () => {
    query = searchInput.value;
    if (sheet.kind !== "list") sheet = { kind: "list" };
    render(); // 只重渲染列表区，搜索框焦点不丢
  });
  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (file) void handleImport(file);
  });
  bookmarksFileInput.addEventListener("change", () => {
    const file = bookmarksFileInput.files?.[0];
    bookmarksFileInput.value = "";
    if (file) void handleBookmarksImport(file);
  });

  render();
  return {
    element: rootEl,
    refresh: render,
    toast,
    handleEscape,
    shouldCloseOnOutside: () => extPrefs.closeOnOutside,
    quickCards: () =>
      store.state.cards
        .filter((c: any) => !c.deletedAt && c.categoryId === "cat_quick")
        .slice(0, 8)
        .map((c: any) => ({ id: c.id, title: titleOf(c) })),
    fillCardById: (id: string) => {
      const card = cardById(id);
      return card ? selectCard(card, "replace") : false;
    },
    openNew: () => {
      openSheet({ kind: "editor", cardId: null });
      render();
    },
    openSettings: () => {
      openSheet({ kind: "settings" });
      render();
    },
    entryMode: () => extPrefs.entryMode,
    setEntryMode: (mode: EntryMode) => {
      extPrefs = { ...extPrefs, entryMode: mode };
      persistExtPrefs();
      host.onEntryModeChange?.(mode);
      if (sheet.kind === "settings") render();
    },
    destroy: () => {
      if (gesture) {
        cancelLongPress(gesture);
        cleanupDrag(gesture);
      }
      gesture = null;
      closeMenu();
      shadow.removeEventListener("click", onClick);
      shadow.removeEventListener("contextmenu", onContextMenu as EventListener);
      shadow.removeEventListener("pointerdown", onPointerDown as EventListener);
      shadow.removeEventListener("pointermove", onPointerMove as EventListener);
      shadow.removeEventListener("pointerup", onPointerUp as EventListener);
      shadow.removeEventListener("pointercancel", onPointerCancel as EventListener);
      shadow.removeEventListener("touchstart", onTouchStart as EventListener);
      shadow.removeEventListener("touchmove", onTouchMove as EventListener);
      shadow.removeEventListener("touchend", onTouchEnd as EventListener);
      shadow.removeEventListener("touchcancel", onTouchEnd as EventListener);
      shadow.removeEventListener("keydown", onKeyDown as EventListener, true);
      document.removeEventListener("pointerdown", onDocumentPointerDown, true);
      shadow.removeEventListener("input", onInput);
      shadow.removeEventListener("change", onChange);
      rootEl.remove();
    },
  };
}
