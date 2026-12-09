// styles.ts — 面板样式（macOS HIG · 磨砂毛玻璃 · 跟随宿主明暗主题）
// 所有颜色用 CSS system colors / color-mix 派生：深色浅色自动适配，不硬编码主题。
export const STYLE_ID = "dsh-promptbox-style";

export const CSS = `
[data-promptbox-root] {
  --pbx-accent: #0071E3;
  --pbx-font: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
  --pbx-font-display: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", "PingFang SC", system-ui, sans-serif;
  --pbx-font-mono: "SF Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  --pbx-r-panel: 12px;
  --pbx-r-card: 8px;
  --pbx-r-tag: 6px;
  --pbx-fs: 13px;
  --pbx-fs-sm: 12px;
  --pbx-fs-xs: 11px;
  --pbx-hairline: color-mix(in srgb, currentColor 13%, transparent);
  --pbx-hairline-soft: color-mix(in srgb, currentColor 8%, transparent);
  --pbx-surface: color-mix(in srgb, currentColor 5%, Canvas);
  --pbx-surface-2: color-mix(in srgb, currentColor 9%, Canvas);
  --pbx-surface-3: color-mix(in srgb, currentColor 14%, Canvas);
  --pbx-muted: color-mix(in srgb, currentColor 58%, transparent);
  --pbx-panel-bg: color-mix(in srgb, Canvas 76%, transparent);
  --pbx-shadow: 0 18px 48px rgba(0, 0, 0, 0.16), 0 1px 2px rgba(0, 0, 0, 0.06);
  --pbx-spring: cubic-bezier(0.32, 0.72, 0, 1);
  color: CanvasText;
  font-family: var(--pbx-font);
  font-size: var(--pbx-fs);
  line-height: 1.55;
  -webkit-font-smoothing: antialiased;
}
@media (prefers-color-scheme: dark) {
  [data-promptbox-root] {
    --pbx-panel-bg: color-mix(in srgb, Canvas 72%, transparent);
    --pbx-shadow: 0 18px 48px rgba(0, 0, 0, 0.5), 0 1px 2px rgba(0, 0, 0, 0.4);
  }
}
[data-promptbox-root] *, [data-promptbox-root] *::before, [data-promptbox-root] *::after { box-sizing: border-box; }
[data-promptbox-root] [hidden] { display: none !important; }
[data-promptbox-root] button { font: inherit; color: inherit; }
[data-promptbox-root] svg { width: 16px; height: 16px; display: block; }
[data-promptbox-root] ::-webkit-scrollbar { width: 8px; height: 8px; }
[data-promptbox-root] ::-webkit-scrollbar-thumb {
  background: color-mix(in srgb, currentColor 22%, transparent);
  border-radius: 999px; border: 2px solid transparent; background-clip: content-box;
}
[data-promptbox-root] ::-webkit-scrollbar-track { background: transparent; }
[data-promptbox-root] * { scrollbar-width: thin; }

/* ---------- 入口按钮 ---------- */
.pbx-entry {
  display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 10px;
  border-radius: 999px; border: 0; outline: none;
  background: var(--pbx-panel-bg); backdrop-filter: blur(20px) saturate(180%);
  color: CanvasText; font: inherit; font-size: var(--pbx-fs-sm); cursor: pointer;
  transition: background 180ms var(--pbx-spring);
}
.pbx-entry:hover { background: var(--pbx-surface-2); }
.pbx-entry[data-promptbox-anchor="float"] { position: absolute; right: 10px; top: -36px; z-index: 40; }

/* ---------- 浮层 / 面板 ---------- */
.pbx-overlay {
  position: fixed; inset: 0; z-index: 2147483000;
  display: flex; align-items: center; justify-content: center; padding: 24px;
  background: color-mix(in srgb, CanvasText 26%, transparent);
  backdrop-filter: blur(2px);
}
.pbx-panel {
  display: grid; grid-template-rows: auto auto auto minmax(0, 1fr);
  width: min(880px, 96vw); height: min(680px, 88vh);
  min-width: 380px; max-width: 96vw; resize: horizontal; overflow: hidden;
  border-radius: var(--pbx-r-panel); border: 1px solid var(--pbx-hairline);
  background: var(--pbx-panel-bg); box-shadow: var(--pbx-shadow);
  backdrop-filter: blur(30px) saturate(180%); -webkit-backdrop-filter: blur(30px) saturate(180%);
  animation: pbx-in 220ms var(--pbx-spring);
}
@keyframes pbx-in { from { opacity: 0; transform: translateY(8px) scale(0.995); } to { opacity: 1; transform: none; } }

.pbx-panel-header {
  display: flex; align-items: center; gap: 8px; padding: 12px 16px;
  border-bottom: 0.5px solid var(--pbx-hairline);
}
.pbx-title { font-family: var(--pbx-font-display); font-size: 14px; font-weight: 600; letter-spacing: -0.01em; }
.pbx-version {
  font-size: 10px; line-height: 1; padding: 3px 5px; border-radius: var(--pbx-r-tag);
  color: var(--pbx-muted); border: 0.5px solid var(--pbx-hairline); font-variant-numeric: tabular-nums;
}
.pbx-sub { font-size: var(--pbx-fs-sm); color: var(--pbx-muted); }
.pbx-update {
  display: inline-flex; align-items: center; height: 20px; padding: 0 7px;
  border: 0.5px solid color-mix(in srgb, var(--pbx-accent) 45%, transparent);
  border-radius: var(--pbx-r-tag); background: color-mix(in srgb, var(--pbx-accent) 12%, transparent);
  color: var(--pbx-accent); font: inherit; font-size: 10px; line-height: 1; cursor: pointer;
  white-space: nowrap;
}
.pbx-update[hidden] { display: none; }
.pbx-update:hover { background: color-mix(in srgb, var(--pbx-accent) 20%, transparent); }
.pbx-help-row { display: flex; align-items: center; gap: 10px; padding: 5px 0; font-size: var(--pbx-fs-sm); }
.pbx-kbd {
  flex: 0 0 auto; min-width: 88px; padding: 2px 6px; border-radius: var(--pbx-r-tag);
  border: 0.5px solid var(--pbx-hairline); background: var(--pbx-surface); text-align: center;
  font: inherit; font-size: 10px; color: var(--pbx-muted); font-variant-numeric: tabular-nums;
}
.pbx-grow { flex: 1; }
.pbx-banner {
  display: flex; align-items: center; gap: 8px; margin: 8px 16px 0; padding: 8px 10px;
  border-radius: var(--pbx-r-card); border: 0.5px solid var(--pbx-hairline);
  background: color-mix(in srgb, var(--pbx-accent) 8%, transparent); font-size: var(--pbx-fs-sm);
}

/* ---------- 按钮 ---------- */
.pbx-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  min-height: 36px; padding: 0 10px; border-radius: var(--pbx-r-card);
  border: 0.5px solid var(--pbx-hairline); background: var(--pbx-surface);
  cursor: pointer; font-size: var(--pbx-fs-sm); white-space: nowrap;
  transition: background 160ms var(--pbx-spring), border-color 160ms var(--pbx-spring), opacity 160ms;
}
.pbx-btn:hover { background: var(--pbx-surface-2); }
.pbx-btn:active { background: var(--pbx-surface-3); }
.pbx-btn:disabled { opacity: 0.45; cursor: default; }
.pbx-btn-ghost { border-color: transparent; background: transparent; }
.pbx-btn-ghost:hover { background: var(--pbx-surface-2); }
.pbx-btn-primary { background: var(--pbx-accent); border-color: transparent; color: #fff; }
.pbx-btn-primary:hover { background: color-mix(in srgb, var(--pbx-accent) 88%, #000); }
.pbx-icon-btn {
  display: inline-flex; align-items: center; justify-content: center;
  width: 36px; height: 36px; border-radius: var(--pbx-r-tag);
  border: 0; background: transparent; color: var(--pbx-muted); cursor: pointer;
  transition: background 150ms var(--pbx-spring), color 150ms;
}
.pbx-icon-btn:hover { background: var(--pbx-surface-2); color: CanvasText; }
.pbx-link {
  margin-top: 2px; padding: 0; border: 0; background: transparent;
  color: var(--pbx-accent); font-size: var(--pbx-fs-xs); cursor: pointer; align-self: flex-start;
}
.pbx-btn:focus-visible, .pbx-icon-btn:focus-visible, .pbx-link:focus-visible,
.pbx-rail-item:focus-visible, .pbx-card:focus-visible, .pbx-compact-card:focus-visible,
.pbx-tag-option:focus-visible, .pbx-tag-group:focus-visible, .pbx-tag-color-chip:focus-visible,
.pbx-pin:focus-visible, .pbx-badge:focus-visible, .pbx-tag-trigger:focus-visible {
  outline: 2px solid var(--pbx-accent); outline-offset: 2px;
}

/* ---------- 搜索栏 ---------- */
.pbx-toolbar {
  display: flex; align-items: center; gap: 8px; padding: 10px 16px;
  border-bottom: 0.5px solid var(--pbx-hairline);
  color: var(--pbx-muted);
}
.pbx-input, .pbx-select, .pbx-textarea {
  font: inherit; color: CanvasText; background: var(--pbx-surface);
  border: 0.5px solid var(--pbx-hairline); border-radius: var(--pbx-r-card);
  padding: 6px 10px; outline: none;
  transition: border-color 160ms var(--pbx-spring), background 160ms var(--pbx-spring);
}
.pbx-input:focus, .pbx-select:focus, .pbx-textarea:focus {
  border-color: var(--pbx-accent);
  background: color-mix(in srgb, Canvas 92%, transparent);
}
.pbx-search { flex: 1; min-width: 120px; height: 36px; }
.pbx-select-tag { flex: 0 0 auto; max-width: 190px; height: 36px; color: CanvasText; }
.pbx-tag-filter { position: relative; flex: 0 0 auto; max-width: 210px; }
.pbx-tag-trigger { display: flex; align-items: center; gap: 6px; width: 100%; cursor: pointer; }
.pbx-tag-current { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; }
.pbx-tag-menu {
  position: absolute; right: 0; top: calc(100% + 6px); z-index: 30; width: 240px; max-height: 340px; overflow: auto;
  padding: 5px; border: 0.5px solid var(--pbx-hairline); border-radius: var(--pbx-r-card);
  background: var(--pbx-panel-bg); box-shadow: var(--pbx-shadow); backdrop-filter: blur(24px) saturate(180%);
}
.pbx-tag-group, .pbx-tag-option {
  display: flex; align-items: center; gap: 6px; width: 100%; min-height: 32px; padding: 5px 9px;
  border: 0; border-radius: var(--pbx-r-tag); background: transparent; color: CanvasText; text-align: left; cursor: pointer;
}
.pbx-tag-group { font-weight: 600; }
.pbx-tag-group svg { transition: transform 150ms var(--pbx-spring); }
.pbx-tag-group[aria-expanded="true"] svg { transform: rotate(90deg); }
.pbx-tag-children { padding-left: 14px; }
.pbx-tag-option:hover, .pbx-tag-group:hover { background: var(--pbx-surface-2); }
.pbx-tag-empty { display: block; padding: 10px; }
.pbx-textarea { width: 100%; resize: vertical; min-height: 140px; font-family: var(--pbx-font-mono); font-size: var(--pbx-fs-sm); line-height: 1.5; }

/* ---------- 主体：侧栏 + 列表 ---------- */
.pbx-body { display: grid; grid-template-columns: 184px minmax(0, 1fr); min-height: 0; }
.pbx-rail {
  display: flex; flex-direction: column; gap: 1px; padding: 8px;
  border-right: 0.5px solid var(--pbx-hairline); overflow: auto;
}
.pbx-rail-item {
  display: flex; align-items: center; gap: 6px; min-height: 36px; padding: 4px 8px;
  border: 0; border-radius: var(--pbx-r-tag); background: transparent;
  font-size: var(--pbx-fs-sm); text-align: left; cursor: pointer; color: CanvasText;
  transition: background 150ms var(--pbx-spring);
}
.pbx-rail-item:hover { background: var(--pbx-surface-2); }
.pbx-rail-item[aria-current="true"] {
  background: color-mix(in srgb, var(--pbx-accent) 14%, transparent);
  color: color-mix(in srgb, var(--pbx-accent) 80%, CanvasText); font-weight: 500;
}
.pbx-rail-item svg { width: 14px; height: 14px; color: var(--pbx-muted); flex: 0 0 auto; }
.pbx-rail-label { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pbx-count { font-size: var(--pbx-fs-xs); color: var(--pbx-muted); font-variant-numeric: tabular-nums; }
.pbx-rail-add { color: var(--pbx-muted); }
.pbx-pin {
  display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto;
  width: 24px; height: 28px; border-radius: var(--pbx-r-tag); color: var(--pbx-muted); opacity: 0.55; cursor: pointer;
}
.pbx-pin:hover, .pbx-pin.is-pinned { opacity: 1; color: var(--pbx-accent); background: var(--pbx-surface-2); }
.pbx-pin svg { width: 13px; height: 13px; }
.pbx-menu-sep { height: 0.5px; margin: 6px 4px; background: var(--pbx-hairline); }
.pbx-rail-item.pbx-drop-tab { background: color-mix(in srgb, var(--pbx-accent) 18%, transparent); }

.pbx-main { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.pbx-list { flex: 1; overflow: auto; padding: 8px 12px; display: flex; flex-direction: column; gap: 6px; }

/* ---------- 卡片 ---------- */
.pbx-card {
  position: relative; display: flex; align-items: flex-start; gap: 8px;
  padding: 10px 12px; border-radius: var(--pbx-r-card);
  border: 0.5px solid var(--pbx-hairline-soft); background: var(--pbx-surface);
  cursor: pointer; transition: background 160ms var(--pbx-spring), border-color 160ms var(--pbx-spring);
}
.pbx-card:hover { background: var(--pbx-surface-2); border-color: var(--pbx-hairline); }
.pbx-card[data-active="true"] { border-color: color-mix(in srgb, var(--pbx-accent) 55%, transparent); }
.pbx-card.is-selected {
  background: color-mix(in srgb, var(--pbx-accent) 12%, transparent);
  border-color: color-mix(in srgb, var(--pbx-accent) 45%, transparent);
}
.pbx-card.is-fav::before {
  content: ""; position: absolute; left: 0; top: 8px; bottom: 8px; width: 2px;
  border-radius: 999px; background: var(--pbx-accent);
}
.pbx-card.is-fav { background: color-mix(in srgb, var(--pbx-accent) 6%, var(--pbx-surface)); }
.pbx-card.is-dragging { opacity: 0.55; }
.pbx-card-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.pbx-card-title {
  display: flex; align-items: center; gap: 6px;
  font-size: var(--pbx-fs); font-weight: 600; letter-spacing: -0.005em;
}
.pbx-card-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pbx-dot { width: 6px; height: 6px; border-radius: 999px; background: var(--pbx-accent); flex: 0 0 auto; }

/* #2 徽标独立一行，字号更小、颜色区别于底图 */
.pbx-badges { display: flex; flex-wrap: wrap; gap: 4px; }
.pbx-badge {
  display: inline-flex; align-items: center; gap: 3px;
  padding: 0 6px; border-radius: var(--pbx-r-tag); font-size: var(--pbx-fs-xs); line-height: 1.6;
  background: color-mix(in srgb, currentColor 15%, Canvas);
  border: 0.5px solid color-mix(in srgb, currentColor 26%, transparent);
  color: color-mix(in srgb, currentColor 82%, transparent);
  max-width: 160px; overflow: hidden; white-space: nowrap;
}
.pbx-badge svg { width: 11px; height: 11px; opacity: 0.85; }
.pbx-badge[role="button"] { cursor: pointer; }
.pbx-badge[role="button"]:hover { background: color-mix(in srgb, currentColor 22%, Canvas); }
.pbx-badge-new {
  background: color-mix(in srgb, var(--pbx-accent) 22%, Canvas);
  border-color: color-mix(in srgb, var(--pbx-accent) 48%, transparent);
  color: color-mix(in srgb, var(--pbx-accent) 88%, currentColor);
}

/* #5/#6 正文：Markdown 分段 + 折叠 */
.pbx-card-preview {
  position: relative; color: var(--pbx-muted); font-size: var(--pbx-fs-sm);
  max-height: 3.35em; overflow: hidden; transition: max-height 240ms var(--pbx-spring);
}
.pbx-card-preview[data-expanded="true"] { max-height: 320px; overflow: auto; }
.pbx-md { display: flex; flex-direction: column; gap: 2px; }
.pbx-md-p { margin: 0; }
.pbx-md-li { padding-left: 2px; }
.pbx-md-h { font-weight: 600; color: color-mix(in srgb, currentColor 80%, transparent); }
.pbx-md-code { font-family: var(--pbx-font-mono); font-size: var(--pbx-fs-xs); background: var(--pbx-surface-2); border-radius: var(--pbx-r-tag); padding: 2px 6px; white-space: pre-wrap; }
.pbx-mark { background: color-mix(in srgb, var(--pbx-accent) 30%, transparent); color: inherit; border-radius: 3px; padding: 0 1px; }

.pbx-card-actions { display: flex; align-items: center; gap: 2px; opacity: 0.55; transition: opacity 160ms; }
.pbx-card:hover .pbx-card-actions, .pbx-card:focus-within .pbx-card-actions { opacity: 1; }

/* ---------- 底部 / 空态 ---------- */
.pbx-footer {
  display: flex; align-items: center; gap: 8px; padding: 8px 12px;
  border-top: 0.5px solid var(--pbx-hairline); min-height: 52px;
}
.pbx-empty {
  margin: auto; text-align: center; color: var(--pbx-muted); font-size: var(--pbx-fs-sm);
  display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 24px;
}
.pbx-empty-title { color: CanvasText; font-weight: 600; font-size: var(--pbx-fs); }
.pbx-row { display: flex; align-items: center; gap: 8px; }

/* ---------- 弹窗 ---------- */
.pbx-dialog {
  width: min(620px, 94vw); max-height: 86vh; overflow: hidden; display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  border-radius: var(--pbx-r-panel); border: 0.5px solid var(--pbx-hairline);
  background: var(--pbx-panel-bg); box-shadow: var(--pbx-shadow);
  backdrop-filter: blur(30px) saturate(180%); -webkit-backdrop-filter: blur(30px) saturate(180%);
  animation: pbx-in 200ms var(--pbx-spring);
}
.pbx-dialog-head { padding: 12px 16px; font-weight: 600; border-bottom: 0.5px solid var(--pbx-hairline); }
.pbx-dialog-body { padding: 12px 16px; overflow: auto; display: flex; flex-direction: column; gap: 10px; }
.pbx-dialog-foot {
  display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; padding: 10px 16px;
  border-top: 0.5px solid var(--pbx-hairline);
}
.pbx-field { display: flex; flex-direction: column; gap: 4px; }
.pbx-label { font-size: var(--pbx-fs-xs); color: var(--pbx-muted); }
.pbx-error { color: #d7443e; font-size: var(--pbx-fs-sm); min-height: 16px; }
.pbx-backup-list { display: flex; flex-direction: column; gap: 6px; max-height: 360px; overflow: auto; }
.pbx-backup-item {
  display: flex; align-items: center; gap: 8px; padding: 8px 10px;
  border: 0.5px solid var(--pbx-hairline); border-radius: var(--pbx-r-card); background: var(--pbx-surface);
}

/* ---------- 菜单 / Toast / 悬浮预览 ---------- */
.pbx-menu {
  position: fixed; z-index: 2147483600; min-width: 168px; padding: 4px;
  border-radius: var(--pbx-r-card); border: 0.5px solid var(--pbx-hairline);
  background: var(--pbx-panel-bg); box-shadow: var(--pbx-shadow);
  backdrop-filter: blur(28px) saturate(180%); -webkit-backdrop-filter: blur(28px) saturate(180%);
  animation: pbx-in 140ms var(--pbx-spring);
}
.pbx-menu-item {
  display: block; width: 100%; text-align: left; padding: 5px 10px;
  border: 0; border-radius: var(--pbx-r-tag); background: transparent; cursor: pointer;
  font-size: var(--pbx-fs-sm);
}
.pbx-menu-item:hover, .pbx-menu-item:focus-visible { background: color-mix(in srgb, var(--pbx-accent) 14%, transparent); outline: none; }
.pbx-toasts { position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); z-index: 2147483700; display: flex; flex-direction: column; gap: 6px; align-items: center; }
.pbx-toast {
  display: flex; align-items: center; gap: 10px; padding: 8px 14px; border-radius: 999px;
  background: color-mix(in srgb, CanvasText 88%, transparent); color: Canvas;
  font-size: var(--pbx-fs-sm); box-shadow: var(--pbx-shadow); backdrop-filter: blur(16px);
}
.pbx-toast button { border: 0; background: transparent; color: color-mix(in srgb, var(--pbx-accent) 70%, #fff); cursor: pointer; font: inherit; }
.pbx-hover-preview {
  position: fixed; z-index: 2147483500; width: min(400px, 86vw); max-height: 320px; overflow: auto;
  padding: 10px 12px; border-radius: var(--pbx-r-card);
  border: 0.5px solid var(--pbx-hairline); background: var(--pbx-panel-bg);
  box-shadow: var(--pbx-shadow); backdrop-filter: blur(24px) saturate(180%);
  font-size: var(--pbx-fs-sm); color: CanvasText; pointer-events: auto;
  animation: pbx-in 140ms var(--pbx-spring);
}
.pbx-hover-title { font-weight: 600; margin-bottom: 4px; }

/* ---------- 拖拽插入线 ---------- */
.pbx-drop-line { height: 2px; margin: 1px 0; border-radius: 999px; background: var(--pbx-accent); }

/* ---------- 输入区快捷卡片条（插入输入控件组之后，不遮挡宿主功能） ---------- */
.pbx-quickstrip {
  position: relative; z-index: 20; display: flex; align-items: center; gap: 4px;
  margin: 6px auto 0; padding: 3px 4px; overflow: hidden;
  border-radius: var(--pbx-r-card); border: 0.5px solid var(--pbx-hairline);
  background: var(--pbx-panel-bg); box-shadow: 0 4px 16px rgba(0, 0, 0, 0.06);
  backdrop-filter: blur(24px) saturate(180%); -webkit-backdrop-filter: blur(24px) saturate(180%);
}
.pbx-quick-viewport {
  flex: 1; min-width: 0; display: flex; gap: 5px; overflow-x: auto; overflow-y: hidden;
  scroll-behavior: smooth; scrollbar-width: none;
}
.pbx-quick-viewport::-webkit-scrollbar { display: none; }
.pbx-quick-arrow { flex: 0 0 28px; width: 28px; height: 28px; min-height: 0; }
.pbx-quick-arrow:first-child svg { transform: rotate(180deg); }
.pbx-quick-create { flex: 0 0 28px; width: 28px; height: 28px; min-height: 0; }
.pbx-quick-empty {
  flex: 1 1 auto; height: 28px; padding: 0 10px; border: 0; border-radius: var(--pbx-r-tag);
  background: transparent; color: var(--pbx-muted); font: inherit; font-size: var(--pbx-fs-xs);
  text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer;
}
.pbx-quick-empty:hover, .pbx-quick-empty:focus-visible {
  background: color-mix(in srgb, var(--pbx-accent) 10%, transparent); color: var(--pbx-text); outline: none;
}
.pbx-compact-card {
  flex: 0 0 auto; display: flex; flex-direction: row; align-items: center; gap: 6px;
  width: 168px; height: 28px; padding: 0 7px; border-radius: var(--pbx-r-tag);
  border: 0.5px solid var(--pbx-hairline); background: var(--pbx-surface);
  cursor: pointer; text-align: left; font: inherit;
  transition: background 150ms var(--pbx-spring), border-color 150ms var(--pbx-spring);
}
.pbx-compact-card:hover, .pbx-compact-card:focus-visible {
  background: color-mix(in srgb, var(--pbx-accent) 12%, transparent);
  border-color: color-mix(in srgb, var(--pbx-accent) 55%, transparent);
  outline: none;
}
.pbx-compact-title { flex: 1 1 auto; min-width: 0; font-size: var(--pbx-fs-xs); font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pbx-compact-badges { flex: 0 0 auto; display: flex; gap: 3px; max-width: 76px; overflow: hidden; }
.pbx-compact-badges:empty { display: none; }
.pbx-compact-badge {
  max-width: 72px; padding: 0 4px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  border: 0.5px solid var(--pbx-hairline); border-radius: var(--pbx-r-tag); color: var(--pbx-muted); font-size: 9px;
  line-height: 14px;
}

/* ---------- 标签颜色 ---------- */
.pbx-tag-colors { display: flex; flex-wrap: wrap; gap: 5px; }
.pbx-tag-color-chip {
  display: inline-flex; align-items: center; gap: 5px; min-height: 30px; padding: 3px 7px;
  border: 0.5px solid var(--pbx-hairline); border-radius: var(--pbx-r-tag); background: var(--pbx-surface); cursor: pointer;
}
.pbx-color-swatch { width: 14px; height: 14px; border-radius: 50%; background: var(--pbx-surface-3); border: 0.5px solid var(--pbx-hairline); }
.pbx-color-panel { display: flex; flex-direction: column; gap: 10px; padding: 10px; border: 0.5px solid var(--pbx-hairline); border-radius: var(--pbx-r-card); background: var(--pbx-surface); }
.pbx-color-panel[hidden] { display: none; }
.pbx-color-presets { display: flex; flex-wrap: wrap; gap: 8px; }
.pbx-color-preset { width: 28px; height: 28px; border: 1px solid var(--pbx-hairline); border-radius: 50%; cursor: pointer; }
.pbx-color-native { width: 36px; height: 36px; padding: 2px; border: 0.5px solid var(--pbx-hairline); border-radius: var(--pbx-r-tag); background: var(--pbx-surface); }
.pbx-color-hex { width: 110px; font-family: var(--pbx-font-mono); text-transform: uppercase; }

/* ---------- 发送邮箱 ---------- */
.pbx-mail-grid { align-items: flex-start; }
.pbx-mail-grid .pbx-field:first-child { flex: 1 1 auto; }
.pbx-mail-grid .pbx-field:last-child { flex: 0 0 96px; }
.pbx-check { display: flex; align-items: center; gap: 8px; min-height: 30px; padding: 2px 0; }
.pbx-check input { width: 16px; height: 16px; accent-color: var(--pbx-accent); }

/* ---------- 窄紧凑模式（#16）：只压缩留白与文字，不动色值/圆角/材质 ---------- */
.pbx-panel.pbx-compact { grid-template-rows: auto auto auto minmax(0, 1fr); }
.pbx-compact .pbx-panel-header { padding: 8px 10px; gap: 4px; }
.pbx-compact .pbx-btn-label, .pbx-compact .pbx-hide-compact { display: none; }
.pbx-compact .pbx-btn { padding: 0 7px; min-height: 36px; }
.pbx-compact .pbx-toolbar { padding: 6px 10px; }
.pbx-compact .pbx-body { grid-template-columns: 132px minmax(0, 1fr); }
.pbx-compact .pbx-rail { padding: 6px 4px; }
.pbx-compact .pbx-rail-item { padding: 4px 6px; font-size: var(--pbx-fs-xs); }
.pbx-compact .pbx-count, .pbx-compact .pbx-badges, .pbx-compact .pbx-card-preview, .pbx-compact .pbx-link { display: none; }
.pbx-compact .pbx-list { padding: 6px 8px; gap: 4px; }
.pbx-compact .pbx-card { padding: 7px 8px; }
.pbx-compact .pbx-footer { padding: 6px 8px; min-height: 36px; }
.pbx-compact .pbx-card-actions { opacity: 1; }

@media (prefers-reduced-motion: reduce) {
  [data-promptbox-root] *, [data-promptbox-root] *::before, [data-promptbox-root] *::after {
    animation: none !important; transition: none !important;
  }
}
`;
