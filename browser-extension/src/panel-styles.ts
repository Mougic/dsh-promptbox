// panel-styles.ts — 面板 Shadow DOM 样式（C3 从 panel.ts 抽出，纯字符串无逻辑）。
// 苹果风视觉：浅灰 #F5F5F7 / 白卡 / 系统蓝 #0071e3 / 语义色小面积点缀；
// 变量驱动，深色模式只换变量值，全部新元素自动适配。
export const PANEL_CSS = `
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
.pb-conflict-dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: #f59e0b; align-self: center; }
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
.pb-card.is-active { outline: 2px solid var(--pb-accent); outline-offset: -2px; }
.pb-window-more { color: var(--pb-faint); text-align: center; padding: 10px; font-size: 12px; }
.pb-char-count { color: var(--pb-faint); font-size: 11px; margin-top: 4px; display: block; }
.pb-required { color: var(--pb-red); font-weight: 700; }
.pb-help-row { display: flex; gap: 12px; padding: 7px 0; border-bottom: 1px solid var(--pb-border); }
.pb-help-key { flex: 0 0 110px; font-weight: 600; color: var(--pb-muted); }
@media (prefers-reduced-motion: reduce) {
  .pb-root, .pb-sheet, .pb-menu, .pb-batch-bar, .pb-save-modes { animation: none; }
  .pb-card, .pb-cat-expand, .pb-switch-knob { transition: none; }
}
`;

