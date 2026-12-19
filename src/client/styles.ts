// styles.ts — 面板样式（Apple HIG 视觉：SF 字体阶梯、材质层、hairline、克制的动效）
// 所有颜色用 CSS system colors / color-mix 派生：深色浅色自动适配，不硬编码主题。
export const STYLE_ID = "dsh-promptbox-style";

export const CSS = `
[data-promptbox-root] {
  /* 品牌色：浅色用 Apple Blue 600，深色提亮到 500，保证在两种底色上都有足够对比 */
  --pbx-accent: #0071E3;
  --pbx-accent-contrast: #ffffff;
  --pbx-danger: #D70015;
  --pbx-success: #248A3D;

  --pbx-font: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
  --pbx-font-display: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", "PingFang SC", system-ui, sans-serif;
  --pbx-font-mono: "SF Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;

  /* 圆角阶梯：面板 > 卡片 > 控件 > 标签 */
  --pbx-r-panel: 18px;
  --pbx-r-card: 12px;
  --pbx-r-control: 9px;
  --pbx-r-tag: 6px;
  --pbx-r-pill: 999px;

  /* 字号阶梯：15 / 13 / 12 / 11 / 10 */
  --pbx-fs-title: 15px;
  --pbx-fs: 13px;
  --pbx-fs-sm: 12px;
  --pbx-fs-xs: 11px;
  --pbx-fs-2xs: 10px;

  /* 材质与描边：以 Canvas/CanvasText 为基底派生，跟随宿主明暗 */
  --pbx-hairline: color-mix(in srgb, CanvasText 10%, transparent);
  --pbx-hairline-soft: color-mix(in srgb, CanvasText 6%, transparent);
  --pbx-surface: color-mix(in srgb, CanvasText 4.5%, Canvas);
  --pbx-surface-2: color-mix(in srgb, CanvasText 7.5%, Canvas);
  --pbx-surface-3: color-mix(in srgb, CanvasText 11%, Canvas);
  --pbx-muted: color-mix(in srgb, CanvasText 56%, transparent);
  --pbx-faint: color-mix(in srgb, CanvasText 38%, transparent);
  --pbx-panel-bg: color-mix(in srgb, Canvas 82%, transparent);

  /* 三级投影：接触阴影 + 中景 + 环境光，比单一大阴影更接近系统面板 */
  --pbx-shadow-1: 0 1px 2px rgba(0, 0, 0, 0.06), 0 2px 6px -2px rgba(0, 0, 0, 0.08);
  --pbx-shadow-2: 0 1px 1px rgba(0, 0, 0, 0.05), 0 10px 28px -8px rgba(0, 0, 0, 0.16), 0 32px 64px -28px rgba(0, 0, 0, 0.22);
  --pbx-shadow: var(--pbx-shadow-2);
  --pbx-ring: 0 0 0 3.5px color-mix(in srgb, var(--pbx-accent) 26%, transparent);

  /* z-index 层级表：遮罩 < 下拉/菜单 < Toast（与 ui.ts Z_INDEX 一致） */
  --pbx-z-overlay: 2147483000;
  --pbx-z-dropdown: 2147483600;
  --pbx-z-toast: 2147483700;

  --pbx-spring: cubic-bezier(0.32, 0.72, 0, 1);
  --pbx-ease: cubic-bezier(0.25, 0.1, 0.25, 1);

  color: CanvasText;
  font-family: var(--pbx-font);
  font-size: var(--pbx-fs);
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}
@media (prefers-color-scheme: dark) {
  [data-promptbox-root] {
    --pbx-accent: #0A84FF;
    --pbx-danger: #FF453A;
    --pbx-success: #30D158;
    --pbx-panel-bg: color-mix(in srgb, Canvas 74%, transparent);
    --pbx-shadow-1: 0 1px 2px rgba(0, 0, 0, 0.4), 0 2px 8px -2px rgba(0, 0, 0, 0.5);
    --pbx-shadow-2: 0 1px 1px rgba(0, 0, 0, 0.5), 0 12px 32px -8px rgba(0, 0, 0, 0.62), 0 36px 72px -28px rgba(0, 0, 0, 0.7);
  }
}

[data-promptbox-root] *, [data-promptbox-root] *::before, [data-promptbox-root] *::after { box-sizing: border-box; }
[data-promptbox-root] [hidden] { display: none !important; }
[data-promptbox-root] button { font: inherit; color: inherit; }
[data-promptbox-root] svg { width: 16px; height: 16px; display: block; }
[data-promptbox-root] ::selection { background: color-mix(in srgb, var(--pbx-accent) 22%, transparent); }
[data-promptbox-root] ::-webkit-scrollbar { width: 10px; height: 10px; }
[data-promptbox-root] ::-webkit-scrollbar-thumb {
  background: color-mix(in srgb, CanvasText 18%, transparent);
  border-radius: var(--pbx-r-pill); border: 3px solid transparent; background-clip: content-box;
}
[data-promptbox-root] ::-webkit-scrollbar-thumb:hover { background: color-mix(in srgb, CanvasText 28%, transparent); background-clip: content-box; }
[data-promptbox-root] ::-webkit-scrollbar-track { background: transparent; }
[data-promptbox-root] * { scrollbar-width: thin; }

/* ---------- 入口按钮：胶囊材质，克制的悬浮层次 ---------- */
.pbx-entry {
  display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 12px;
  border-radius: var(--pbx-r-pill); border: 0; outline: none;
  background: var(--pbx-panel-bg); backdrop-filter: blur(20px) saturate(180%); -webkit-backdrop-filter: blur(20px) saturate(180%);
  color: CanvasText; font: inherit; font-size: var(--pbx-fs-sm); font-weight: 500; cursor: pointer;
  box-shadow: var(--pbx-shadow-1);
  transition: background 200ms var(--pbx-ease), box-shadow 200ms var(--pbx-ease), transform 200ms var(--pbx-spring);
}
.pbx-entry:hover { background: color-mix(in srgb, Canvas 88%, transparent); box-shadow: var(--pbx-shadow-2); }
.pbx-entry:active { transform: scale(0.97); }
.pbx-entry-icon { font-size: 13px; line-height: 1; }
.pbx-entry[data-promptbox-anchor="float"] { position: absolute; right: 10px; top: -36px; z-index: 40; }

/* ---------- 浮层 / 面板 ---------- */
.pbx-overlay {
  position: fixed; inset: 0; z-index: var(--pbx-z-overlay);
  display: flex; align-items: center; justify-content: center; padding: 24px;
  background: color-mix(in srgb, CanvasText 22%, transparent);
  backdrop-filter: blur(3px) saturate(120%); -webkit-backdrop-filter: blur(3px) saturate(120%);
  animation: pbx-fade 180ms var(--pbx-ease);
}
.pbx-panel {
  display: grid; grid-template-rows: auto auto auto minmax(0, 1fr);
  width: min(880px, 96vw); height: min(680px, 88vh);
  min-width: 380px; max-width: 96vw; resize: horizontal; overflow: hidden;
  border-radius: var(--pbx-r-panel);
  border: 0.5px solid var(--pbx-hairline);
  background: var(--pbx-panel-bg); box-shadow: var(--pbx-shadow);
  backdrop-filter: blur(36px) saturate(190%); -webkit-backdrop-filter: blur(36px) saturate(190%);
  animation: pbx-in 240ms var(--pbx-spring);
}
@keyframes pbx-in { from { opacity: 0; transform: translateY(10px) scale(0.99); } to { opacity: 1; transform: none; } }
@keyframes pbx-fade { from { opacity: 0; } to { opacity: 1; } }

/* 头部：48pt 高度、15px 半粗标题、无分隔线（结构交给工具栏） */
.pbx-panel-header {
  display: flex; align-items: center; gap: 8px; padding: 0 14px 0 18px; min-height: 50px;
}
.pbx-title-icon { font-size: 15px; line-height: 1; }
.pbx-title {
  font-family: var(--pbx-font-display); font-size: var(--pbx-fs-title); font-weight: 600;
  letter-spacing: -0.015em;
}
.pbx-version {
  font-size: var(--pbx-fs-2xs); line-height: 1; padding: 3px 6px; border-radius: var(--pbx-r-pill);
  color: var(--pbx-muted); background: var(--pbx-surface); font-variant-numeric: tabular-nums;
}
.pbx-sub { font-size: var(--pbx-fs-sm); color: var(--pbx-muted); letter-spacing: -0.005em; }
.pbx-update {
  display: inline-flex; align-items: center; height: 21px; padding: 0 8px;
  border: 0; border-radius: var(--pbx-r-pill);
  background: color-mix(in srgb, var(--pbx-accent) 12%, transparent);
  color: var(--pbx-accent); font: inherit; font-size: var(--pbx-fs-2xs); font-weight: 500; line-height: 1; cursor: pointer;
  white-space: nowrap;
  transition: background 160ms var(--pbx-ease);
}
.pbx-update[hidden] { display: none; }
.pbx-update:hover { background: color-mix(in srgb, var(--pbx-accent) 20%, transparent); }
.pbx-help-row { display: flex; align-items: center; gap: 12px; padding: 6px 0; font-size: var(--pbx-fs-sm); }
.pbx-help-key { flex: 0 0 92px; color: var(--pbx-muted); }
.pbx-help-meta {
  display: flex; flex-direction: column; gap: 8px; padding: 10px 12px;
  border-radius: var(--pbx-r-card); background: var(--pbx-surface);
}
.pbx-help-meta[hidden] { display: none; }
.pbx-code {
  display: block; padding: 8px 10px; border-radius: var(--pbx-r-control);
  background: var(--pbx-surface-2); font-family: var(--pbx-font-mono); font-size: var(--pbx-fs-xs);
  white-space: pre-wrap; word-break: break-all;
}
a.pbx-link { text-decoration: none; }
a.pbx-link:hover { text-decoration: underline; }
.pbx-kbd {
  flex: 0 0 auto; min-width: 92px; padding: 3px 8px; border-radius: var(--pbx-r-tag);
  background: var(--pbx-surface-2); box-shadow: inset 0 -1px 0 var(--pbx-hairline); text-align: center;
  font: inherit; font-size: var(--pbx-fs-2xs); color: var(--pbx-muted); font-variant-numeric: tabular-nums;
}
.pbx-grow { flex: 1; }
.pbx-banner {
  display: flex; align-items: center; gap: 8px; margin: 4px 16px 8px; padding: 9px 12px;
  border-radius: var(--pbx-r-card); border: 0; background: color-mix(in srgb, var(--pbx-accent) 9%, transparent);
  font-size: var(--pbx-fs-sm); color: color-mix(in srgb, CanvasText 88%, transparent);
}

/* ---------- 按钮：32pt 高、9px 圆角、实心主按钮 ---------- */
.pbx-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  min-height: 34px; padding: 0 13px; border-radius: var(--pbx-r-control);
  border: 0; background: var(--pbx-surface); cursor: pointer;
  font-size: var(--pbx-fs-sm); font-weight: 500; letter-spacing: -0.005em; white-space: nowrap;
  transition: background 100ms var(--pbx-ease), box-shadow 100ms var(--pbx-ease), transform 100ms var(--pbx-spring);
}
.pbx-btn:hover { background: var(--pbx-surface-2); }
.pbx-btn:active { transform: scale(0.975); }
.pbx-btn:disabled { opacity: 0.42; cursor: default; transform: none; }
.pbx-btn-ghost { background: transparent; color: var(--pbx-muted); }
.pbx-btn-ghost:hover { background: var(--pbx-surface-2); color: CanvasText; }
.pbx-btn-primary {
  background: var(--pbx-accent); color: var(--pbx-accent-contrast);
  box-shadow: 0 1px 2px color-mix(in srgb, var(--pbx-accent) 34%, transparent);
}
.pbx-btn-primary:hover { background: color-mix(in srgb, var(--pbx-accent) 90%, CanvasText); }
.pbx-icon-btn {
  display: inline-flex; align-items: center; justify-content: center;
  width: 32px; height: 32px; border-radius: var(--pbx-r-control);
  border: 0; background: transparent; color: var(--pbx-muted); cursor: pointer;
  transition: background 100ms var(--pbx-ease), color 100ms var(--pbx-ease), transform 100ms var(--pbx-spring);
}
.pbx-icon-btn:hover { background: var(--pbx-surface-2); color: CanvasText; }
.pbx-icon-btn:active { transform: scale(0.94); }
.pbx-link {
  margin-top: 2px; padding: 0; border: 0; background: transparent;
  color: var(--pbx-accent); font-size: var(--pbx-fs-xs); cursor: pointer; align-self: flex-start;
}
.pbx-link:hover { text-decoration: underline; }
.pbx-btn:focus-visible, .pbx-icon-btn:focus-visible, .pbx-link:focus-visible,
.pbx-rail-item:focus-visible, .pbx-card:focus-visible, .pbx-compact-card:focus-visible,
.pbx-tag-option:focus-visible, .pbx-tag-group:focus-visible, .pbx-tag-color-chip:focus-visible,
.pbx-pin:focus-visible, .pbx-badge:focus-visible, .pbx-tag-trigger:focus-visible,
.pbx-quick-empty:focus-visible, .pbx-update:focus-visible {
  outline: none; box-shadow: var(--pbx-ring);
}

/* ---------- 工具栏与输入：系统搜索框质感 ---------- */
.pbx-toolbar {
  display: flex; align-items: center; gap: 10px; padding: 2px 16px 12px;
  color: var(--pbx-muted);
}
.pbx-toolbar > svg { flex: 0 0 auto; opacity: 0.7; }
.pbx-input, .pbx-select, .pbx-textarea {
  font: inherit; color: CanvasText; background: var(--pbx-surface);
  border: 0; border-radius: var(--pbx-r-control);
  padding: 7px 11px; outline: none;
  box-shadow: inset 0 0 0 0.5px var(--pbx-hairline-soft);
  transition: box-shadow 160ms var(--pbx-ease), background 160ms var(--pbx-ease);
}
.pbx-input:hover, .pbx-select:hover, .pbx-textarea:hover { background: var(--pbx-surface-2); }
.pbx-input:focus, .pbx-select:focus, .pbx-textarea:focus {
  background: color-mix(in srgb, Canvas 92%, transparent);
  box-shadow: inset 0 0 0 1px var(--pbx-accent), var(--pbx-ring);
}
.pbx-input::placeholder, .pbx-textarea::placeholder { color: var(--pbx-faint); }
.pbx-search { flex: 1; min-width: 120px; height: 34px; }
.pbx-select-tag { flex: 0 0 auto; max-width: 190px; height: 34px; color: CanvasText; }
.pbx-tag-filter { position: relative; flex: 0 0 auto; max-width: 210px; }
.pbx-tag-trigger { display: flex; align-items: center; gap: 6px; width: 100%; height: 34px; cursor: pointer; }
.pbx-tag-current { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; }
.pbx-tag-menu {
  position: fixed; z-index: var(--pbx-z-dropdown); width: 248px;
  max-height: min(340px, calc(100dvh - 16px)); overflow: auto;
  padding: 5px; border: 0.5px solid var(--pbx-hairline); border-radius: var(--pbx-r-card);
  background: var(--pbx-panel-bg); box-shadow: var(--pbx-shadow-2);
  backdrop-filter: blur(30px) saturate(190%); -webkit-backdrop-filter: blur(30px) saturate(190%);
  animation: pbx-in 160ms var(--pbx-spring);
}
.pbx-tag-group, .pbx-tag-option {
  display: flex; align-items: center; gap: 6px; width: 100%; min-height: 32px; padding: 5px 9px;
  border: 0; border-radius: var(--pbx-r-tag); background: transparent; color: CanvasText; text-align: left; cursor: pointer;
  transition: background 120ms var(--pbx-ease);
}
.pbx-tag-group { font-weight: 600; }
.pbx-tag-group svg { width: 13px; height: 13px; color: var(--pbx-muted); transition: transform 160ms var(--pbx-spring); }
.pbx-tag-group[aria-expanded="true"] svg { transform: rotate(90deg); }
.pbx-tag-section { display: flex; flex-direction: column; }
.pbx-tag-children { padding-left: 14px; }
.pbx-tag-option:hover, .pbx-tag-group:hover { background: var(--pbx-surface-2); }
.pbx-tag-empty { display: block; padding: 12px 10px; }
.pbx-textarea { width: 100%; resize: vertical; min-height: 150px; font-family: var(--pbx-font-mono); font-size: var(--pbx-fs-sm); line-height: 1.55; }

/* ---------- 主体：侧栏 + 列表 ---------- */
.pbx-body { display: grid; grid-template-columns: 188px minmax(0, 1fr); min-height: 0; }
.pbx-rail {
  display: flex; flex-direction: column; gap: 1px; padding: 2px 10px 10px;
  border-right: 0.5px solid var(--pbx-hairline-soft); overflow: auto; min-height: 0;
}
.pbx-rail-item {
  display: flex; align-items: center; gap: 7px; min-height: 32px; padding: 5px 8px;
  border: 0; border-radius: var(--pbx-r-control); background: transparent;
  font-size: var(--pbx-fs-sm); text-align: left; cursor: pointer; color: CanvasText;
  transition: background 90ms var(--pbx-ease), color 90ms var(--pbx-ease);
}
.pbx-rail-item:hover { background: var(--pbx-surface); }
.pbx-rail-item[aria-current="true"] {
  background: color-mix(in srgb, var(--pbx-accent) 13%, transparent);
  color: color-mix(in srgb, var(--pbx-accent) 72%, CanvasText);
  font-weight: 600;
}
.pbx-rail-item svg { width: 15px; height: 15px; color: var(--pbx-muted); flex: 0 0 auto; }
.pbx-rail-item[aria-current="true"] svg { color: inherit; }
.pbx-rail-label { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pbx-count {
  font-size: var(--pbx-fs-2xs); color: var(--pbx-faint); font-variant-numeric: tabular-nums;
  min-width: 18px; text-align: right;
}
.pbx-rail-add { color: var(--pbx-muted); }
.pbx-pin {
  display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto;
  width: 22px; height: 24px; border-radius: var(--pbx-r-tag); border: 0; background: transparent;
  color: var(--pbx-faint); opacity: 0.8; cursor: pointer;
  transition: opacity 140ms var(--pbx-ease), color 140ms var(--pbx-ease);
}
/* 选中只换实心图标 + 强调色，不加底色 */
.pbx-pin:hover { opacity: 1; color: color-mix(in srgb, var(--pbx-accent) 80%, CanvasText); }
.pbx-pin.is-pinned { opacity: 1; color: var(--pbx-accent); background: transparent; }
.pbx-pin svg { width: 13px; height: 13px; }
.pbx-menu-sep { height: 0.5px; margin: 5px 6px; background: var(--pbx-hairline); }
.pbx-rail-item.pbx-drop-tab { background: color-mix(in srgb, var(--pbx-accent) 18%, transparent); }

.pbx-main { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.pbx-list { flex: 1; overflow: auto; padding: 0 14px 14px; display: flex; flex-direction: column; gap: 2px; }

/* ---------- 卡片：列表式，无边框，悬浮浮起 ---------- */
.pbx-card {
  position: relative; display: flex; align-items: flex-start; gap: 10px;
  padding: 10px 12px; border-radius: var(--pbx-r-card);
  border: 0; background: transparent;
  cursor: pointer;
  transition: background 100ms var(--pbx-ease), box-shadow 100ms var(--pbx-ease);
}
.pbx-card:hover { background: var(--pbx-surface); box-shadow: var(--pbx-shadow-1); }
.pbx-card[data-active="true"] { background: var(--pbx-surface-2); box-shadow: var(--pbx-ring); }
.pbx-card.is-selected {
  background: color-mix(in srgb, var(--pbx-accent) 11%, transparent);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--pbx-accent) 34%, transparent);
}
.pbx-card.is-fav::before {
  content: ""; position: absolute; left: 3px; top: 12px; bottom: 12px; width: 3px;
  border-radius: var(--pbx-r-pill); background: var(--pbx-accent);
}
.pbx-card.is-dragging { opacity: 0.5; }
.pbx-drag-ghost { position: fixed; z-index: 9999; pointer-events: none; opacity: 0.85; box-shadow: 0 8px 24px rgba(0,0,0,.18); }
.pbx-rail-item.is-dragging { opacity: 0.5; }
.pbx-toggle-state { color: var(--pbx-muted, #6e6e73); font-size: 13px; margin-right: 8px; }
.pbx-settings-search { margin-bottom: 12px; }
.pbx-card-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.pbx-card-title {
  display: flex; align-items: center; gap: 6px;
  font-size: var(--pbx-fs); font-weight: 600; letter-spacing: -0.01em;
}
.pbx-card-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pbx-conflict-dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: #f59e0b; margin-right: 6px; align-self: center; }
.pbx-dot { width: 6px; height: 6px; border-radius: var(--pbx-r-pill); background: var(--pbx-accent); flex: 0 0 auto; }

.pbx-badges { display: flex; flex-wrap: wrap; gap: 4px; }
.pbx-badge {
  display: inline-flex; align-items: center; gap: 3px;
  padding: 1px 7px; border-radius: var(--pbx-r-pill); font-size: var(--pbx-fs-2xs); font-weight: 500; line-height: 1.6;
  background: color-mix(in srgb, currentColor 12%, Canvas);
  border: 0; color: color-mix(in srgb, currentColor 78%, transparent);
  max-width: 160px; overflow: hidden; white-space: nowrap;
}
.pbx-badge svg { width: 11px; height: 11px; opacity: 0.85; }
.pbx-badge[role="button"] { cursor: pointer; transition: background 140ms var(--pbx-ease); }
.pbx-badge[role="button"]:hover { background: color-mix(in srgb, currentColor 20%, Canvas); }
.pbx-badge-new {
  background: color-mix(in srgb, var(--pbx-accent) 18%, Canvas);
  color: color-mix(in srgb, var(--pbx-accent) 82%, CanvasText);
}

.pbx-card-preview {
  position: relative; color: var(--pbx-muted); font-size: var(--pbx-fs-sm); line-height: 1.5;
  max-height: 3.1em; overflow: hidden; transition: max-height 260ms var(--pbx-spring);
}
.pbx-card-preview[data-expanded="true"] { max-height: 320px; overflow: auto; }
.pbx-md { display: flex; flex-direction: column; gap: 2px; }
.pbx-md-p { margin: 0; }
.pbx-md-li { padding-left: 2px; }
.pbx-md-h { font-weight: 600; color: color-mix(in srgb, CanvasText 82%, transparent); }
.pbx-md-code {
  font-family: var(--pbx-font-mono); font-size: var(--pbx-fs-xs); background: var(--pbx-surface-2);
  border-radius: var(--pbx-r-tag); padding: 3px 7px; white-space: pre-wrap;
}
.pbx-mark { background: color-mix(in srgb, var(--pbx-accent) 26%, transparent); color: inherit; border-radius: 3px; padding: 0 1px; }

.pbx-card-actions { display: flex; align-items: center; gap: 1px; opacity: 0; transition: opacity 90ms var(--pbx-ease); }
.pbx-card:hover .pbx-card-actions, .pbx-card:focus-within .pbx-card-actions { opacity: 1; }

/* ---------- 底部 / 空态 ---------- */
.pbx-footer {
  display: flex; align-items: center; gap: 8px; padding: 6px 14px;
  border-top: 0.5px solid var(--pbx-hairline-soft); min-height: 46px;
}
.pbx-empty {
  margin: auto; text-align: center; color: var(--pbx-muted); font-size: var(--pbx-fs-sm);
  display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 28px;
}
.pbx-empty-title { color: CanvasText; font-weight: 600; font-size: var(--pbx-fs); letter-spacing: -0.01em; }
.pbx-row { display: flex; align-items: center; gap: 8px; }

/* ---------- 弹窗 ---------- */
.pbx-dialog {
  width: min(640px, 94vw); max-height: 86vh; overflow: hidden; display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  border-radius: var(--pbx-r-panel); border: 0.5px solid var(--pbx-hairline);
  background: var(--pbx-panel-bg); box-shadow: var(--pbx-shadow);
  backdrop-filter: blur(36px) saturate(190%); -webkit-backdrop-filter: blur(36px) saturate(190%);
  animation: pbx-in 220ms var(--pbx-spring);
}
.pbx-dialog-head {
  display: flex; align-items: center; gap: 8px;
  padding: 13px 14px 11px 20px; font-family: var(--pbx-font-display);
  font-size: var(--pbx-fs-title); font-weight: 600; letter-spacing: -0.015em;
  border-bottom: 0.5px solid var(--pbx-hairline-soft);
}
.pbx-dialog-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pbx-dialog-close {
  display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto;
  width: 28px; height: 28px; border-radius: var(--pbx-r-pill); border: 0;
  background: var(--pbx-surface-2); color: var(--pbx-muted); cursor: pointer;
  transition: background 120ms var(--pbx-ease), color 120ms var(--pbx-ease), transform 120ms var(--pbx-spring);
}
.pbx-dialog-close svg { width: 13px; height: 13px; }
.pbx-dialog-close:hover { background: var(--pbx-surface-3); color: CanvasText; }
.pbx-dialog-close:active { transform: scale(0.92); }
.pbx-dialog-close:focus-visible { outline: none; box-shadow: var(--pbx-ring); }
.pbx-dialog-body { padding: 16px 20px; overflow: auto; display: flex; flex-direction: column; gap: 12px; }
.pbx-dialog-foot {
  display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; padding: 12px 20px;
  border-top: 0.5px solid var(--pbx-hairline-soft);
  background: color-mix(in srgb, Canvas 40%, transparent);
}
.pbx-field { display: flex; flex-direction: column; gap: 5px; }
.pbx-label { font-size: var(--pbx-fs-xs); font-weight: 500; color: var(--pbx-muted); }
.pbx-error { color: var(--pbx-danger); font-size: var(--pbx-fs-sm); min-height: 16px; }
.pbx-backup-list { display: flex; flex-direction: column; gap: 6px; max-height: 360px; overflow: auto; }
.pbx-backup-item {
  display: flex; align-items: center; gap: 8px; padding: 10px 12px;
  border: 0; border-radius: var(--pbx-r-card); background: var(--pbx-surface);
}

/* ---------- 菜单 / Toast ---------- */
.pbx-menu {
  position: fixed; z-index: var(--pbx-z-dropdown); min-width: 176px; padding: 5px;
  border-radius: var(--pbx-r-card); border: 0.5px solid var(--pbx-hairline);
  background: var(--pbx-panel-bg); box-shadow: var(--pbx-shadow-2);
  backdrop-filter: blur(32px) saturate(190%); -webkit-backdrop-filter: blur(32px) saturate(190%);
  animation: pbx-in 150ms var(--pbx-spring);
  max-height: calc(100dvh - 16px); overflow-y: auto;
}
.pbx-menu-item {
  display: flex; align-items: center; gap: 6px; width: 100%; min-height: 34px; text-align: left; padding: 6px 10px;
  border: 0; border-radius: var(--pbx-r-tag); background: transparent; cursor: pointer;
  font-size: var(--pbx-fs-sm);
  transition: background 120ms var(--pbx-ease);
}
.pbx-menu-item:hover, .pbx-menu-item:focus-visible {
  background: color-mix(in srgb, var(--pbx-accent) 14%, transparent); outline: none;
}
.pbx-toasts {
  position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%); z-index: var(--pbx-z-toast);
  display: flex; flex-direction: column; gap: 6px; align-items: center;
}
.pbx-toast {
  display: flex; align-items: center; gap: 10px; padding: 9px 16px; border-radius: var(--pbx-r-pill);
  background: color-mix(in srgb, CanvasText 86%, transparent); color: Canvas;
  font-size: var(--pbx-fs-sm); font-weight: 500; box-shadow: var(--pbx-shadow-2);
  backdrop-filter: blur(20px) saturate(180%); -webkit-backdrop-filter: blur(20px) saturate(180%);
  animation: pbx-in 200ms var(--pbx-spring);
}
.pbx-toast button {
  border: 0; background: transparent; color: color-mix(in srgb, var(--pbx-accent) 62%, #fff);
  cursor: pointer; font: inherit; font-weight: 600;
}
/* ---------- 拖拽插入线 ---------- */
.pbx-drop-line { height: 2px; margin: 2px 0; border-radius: var(--pbx-r-pill); background: var(--pbx-accent); }

/* ---------- 输入区快捷卡片条：悬浮胶囊，贴合主输入框 ---------- */
.pbx-quickstrip {
  position: relative; z-index: 20; display: flex; align-items: center; gap: 4px;
  margin: 8px auto 0; padding: 4px; overflow: hidden;
  border-radius: var(--pbx-r-pill); border: 0.5px solid var(--pbx-hairline);
  background: var(--pbx-panel-bg); box-shadow: var(--pbx-shadow-1);
  backdrop-filter: blur(28px) saturate(190%); -webkit-backdrop-filter: blur(28px) saturate(190%);
  animation: pbx-fade 200ms var(--pbx-ease);
}
.pbx-quick-viewport {
  flex: 1; min-width: 0; display: flex; gap: 4px; overflow-x: auto; overflow-y: hidden;
  scroll-behavior: smooth; scrollbar-width: none;
}
.pbx-quick-viewport::-webkit-scrollbar { display: none; }
.pbx-quick-arrow { flex: 0 0 28px; width: 28px; height: 28px; min-height: 0; border-radius: var(--pbx-r-pill); }
.pbx-quick-arrow:first-child svg { transform: rotate(180deg); }
.pbx-quick-create { flex: 0 0 28px; width: 28px; height: 28px; min-height: 0; border-radius: var(--pbx-r-pill); }
.pbx-quick-empty {
  flex: 1 1 auto; height: 28px; padding: 0 12px; border: 0; border-radius: var(--pbx-r-pill);
  background: transparent; color: var(--pbx-muted); font: inherit; font-size: var(--pbx-fs-xs);
  text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer;
  transition: background 150ms var(--pbx-ease), color 150ms var(--pbx-ease);
}
.pbx-quick-empty:hover { background: color-mix(in srgb, var(--pbx-accent) 10%, transparent); color: CanvasText; }
.pbx-compact-card {
  flex: 0 0 auto; display: flex; flex-direction: row; align-items: center; gap: 6px;
  width: 168px; height: 28px; padding: 0 9px; border-radius: var(--pbx-r-pill);
  border: 0; background: transparent;
  cursor: pointer; text-align: left; font: inherit;
  transition: background 100ms var(--pbx-ease), box-shadow 100ms var(--pbx-ease);
}
.pbx-compact-card:hover { background: var(--pbx-surface); }
.pbx-compact-card:focus-visible {
  background: color-mix(in srgb, var(--pbx-accent) 12%, transparent);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--pbx-accent) 55%, transparent), var(--pbx-ring);
}
.pbx-compact-title {
  flex: 1 1 auto; min-width: 0; font-size: var(--pbx-fs-xs); font-weight: 600; letter-spacing: -0.005em;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.pbx-compact-badges { flex: 0 0 auto; display: flex; gap: 3px; max-width: 76px; overflow: hidden; }
.pbx-compact-badges:empty { display: none; }
.pbx-compact-badge {
  max-width: 72px; padding: 0 5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  border: 0; border-radius: var(--pbx-r-pill); background: var(--pbx-surface);
  color: var(--pbx-muted); font-size: 9px; line-height: 15px;
}

/* ---------- 标签颜色 ---------- */
.pbx-tag-colors { display: flex; flex-wrap: wrap; gap: 6px; }
.pbx-tag-color-chip {
  display: inline-flex; align-items: center; gap: 6px; min-height: 30px; padding: 3px 8px;
  border: 0; border-radius: var(--pbx-r-pill); background: var(--pbx-surface); cursor: pointer;
  transition: background 140ms var(--pbx-ease);
}
.pbx-tag-color-chip:hover { background: var(--pbx-surface-2); }
.pbx-color-swatch { width: 14px; height: 14px; border-radius: var(--pbx-r-pill); background: var(--pbx-surface-3); box-shadow: inset 0 0 0 0.5px var(--pbx-hairline); }
.pbx-color-panel {
  display: flex; flex-direction: column; gap: 10px; padding: 12px;
  border: 0; border-radius: var(--pbx-r-card); background: var(--pbx-surface);
}
.pbx-color-panel[hidden] { display: none; }
.pbx-color-presets { display: flex; flex-wrap: wrap; gap: 8px; }
.pbx-color-preset {
  width: 26px; height: 26px; border: 0; border-radius: var(--pbx-r-pill); cursor: pointer;
  box-shadow: inset 0 0 0 0.5px rgba(0, 0, 0, 0.12), 0 1px 2px rgba(0, 0, 0, 0.1);
  transition: transform 140ms var(--pbx-spring);
}
.pbx-color-preset:hover { transform: scale(1.08); }
.pbx-color-native { width: 36px; height: 34px; padding: 2px; border: 0; border-radius: var(--pbx-r-control); background: var(--pbx-surface-2); }
.pbx-color-hex { width: 112px; font-family: var(--pbx-font-mono); text-transform: uppercase; }

/* ---------- 发送邮箱 ---------- */
.pbx-mail-grid { align-items: flex-start; }
.pbx-mail-grid .pbx-field:first-child { flex: 1 1 auto; }
.pbx-mail-grid .pbx-field:last-child { flex: 0 0 96px; }
.pbx-check { display: flex; align-items: center; gap: 8px; min-height: 28px; padding: 2px 0; font-size: var(--pbx-fs-sm); }
.pbx-check input { width: 15px; height: 15px; accent-color: var(--pbx-accent); }

/* ---------- 窄紧凑模式：只压缩留白与文字，不动色值与圆角 ---------- */
.pbx-panel.pbx-compact { grid-template-rows: auto auto auto minmax(0, 1fr); }
.pbx-compact .pbx-panel-header { padding: 0 8px 0 12px; gap: 4px; min-height: 44px; }
.pbx-compact .pbx-btn-label, .pbx-compact .pbx-hide-compact { display: none; }
.pbx-compact .pbx-btn { padding: 0 8px; min-height: 32px; }
.pbx-compact .pbx-toolbar { padding: 0 10px 8px; }
.pbx-compact .pbx-body { grid-template-columns: 132px minmax(0, 1fr); }
.pbx-compact .pbx-rail { padding: 0 6px 8px; }
.pbx-compact .pbx-rail-item { padding: 5px 6px; font-size: var(--pbx-fs-xs); }
.pbx-compact .pbx-count, .pbx-compact .pbx-badges, .pbx-compact .pbx-card-preview, .pbx-compact .pbx-link { display: none; }
.pbx-compact .pbx-list { padding: 0 8px 10px; }
.pbx-compact .pbx-card { padding: 8px 9px; }
.pbx-compact .pbx-footer { padding: 4px 8px; min-height: 38px; }
.pbx-compact .pbx-card-actions { opacity: 1; }


/* ---------- 苹果下拉 / 开关 / 菜单对勾（2.8） ---------- */
.pbx-apple-select {
  display: flex; align-items: center; gap: 6px; width: 100%; min-height: 36px;
  cursor: pointer; text-align: left;
}
.pbx-apple-select svg { width: 14px; height: 14px; color: var(--pbx-muted); flex: 0 0 auto; }
.pbx-select-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pbx-apple-select:disabled { opacity: 0.42; cursor: default; }
.pbx-menu-check {
  display: inline-flex; align-items: center; justify-content: center; flex: 0 0 16px;
  width: 16px; color: var(--pbx-accent);
}
.pbx-menu-check svg { width: 13px; height: 13px; }
.pbx-menu-label { flex: 1; min-width: 0; }
.pbx-menu-item.is-danger { color: var(--pbx-danger); }
.pbx-menu-item.is-danger:hover, .pbx-menu-item.is-danger:focus-visible {
  background: color-mix(in srgb, var(--pbx-danger) 10%, transparent);
}
.pbx-toggle-row {
  display: flex; align-items: center; gap: 9px; min-height: 36px; padding: 4px 0;
  border: 0; background: transparent; cursor: pointer; text-align: left; font-size: var(--pbx-fs-sm);
}
.pbx-toggle-track {
  position: relative; flex: 0 0 auto; width: 46px; height: 28px; border-radius: var(--pbx-r-pill);
  background: var(--pbx-surface-3);
  transition: background 220ms var(--pbx-ease);
}
.pbx-toggle-knob {
  position: absolute; left: 2px; top: 2px; width: 24px; height: 24px; border-radius: var(--pbx-r-pill);
  background: #fff; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.22), 0 0 0 0.5px rgba(0, 0, 0, 0.05);
  transition: transform 260ms var(--pbx-spring);
}
.pbx-toggle-row.is-on .pbx-toggle-track { background: #34C759; }
.pbx-toggle-row.is-on .pbx-toggle-knob { transform: translateX(18px); }
.pbx-toggle-row:focus-visible { outline: none; box-shadow: var(--pbx-ring); border-radius: var(--pbx-r-control); }
.pbx-toggle-label { flex: 1; }

.pbx-tag-option .pbx-menu-check { flex-basis: 16px; }
.pbx-tag-option.is-selected { font-weight: 600; color: color-mix(in srgb, var(--pbx-accent) 78%, CanvasText); }
.pbx-deleted-remaining { color: var(--pbx-faint); font-size: var(--pbx-fs-xs); }
.pbx-var-field { display: flex; flex-direction: column; gap: 5px; }

/* ---------- 变量说明「？」/ 估算小字（2.9） ---------- */
.pbx-title-icon, .pbx-entry-icon { font-size: 15px; line-height: 1; }
.pbx-label-row { display: flex; align-items: center; gap: 6px; }
.pbx-var-help-btn {
  display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto;
  width: 20px; height: 20px; padding: 0; border-radius: var(--pbx-r-pill);
  border: 0.5px solid var(--pbx-hairline); background: var(--pbx-surface);
  color: var(--pbx-accent); font-size: var(--pbx-fs-xs); font-weight: 600; line-height: 1; cursor: pointer;
  transition: background 120ms var(--pbx-ease), transform 120ms var(--pbx-spring);
}
.pbx-var-help-btn:hover { background: color-mix(in srgb, var(--pbx-accent) 12%, transparent); }
.pbx-var-help-btn:active { transform: scale(0.92); }
.pbx-var-help-btn:focus-visible { outline: none; box-shadow: var(--pbx-ring); }
.pbx-var-help-btn[aria-expanded="true"] {
  background: var(--pbx-accent); color: var(--pbx-accent-contrast); border-color: transparent;
}
.pbx-var-help-pop {
  position: fixed; z-index: var(--pbx-z-dropdown); width: min(320px, calc(100vw - 16px));
  padding: 14px 16px; border-radius: var(--pbx-r-card);
  border: 0.5px solid var(--pbx-hairline); background: var(--pbx-panel-bg);
  box-shadow: var(--pbx-shadow-2);
  backdrop-filter: blur(32px) saturate(190%); -webkit-backdrop-filter: blur(32px) saturate(190%);
  animation: pbx-in 150ms var(--pbx-spring);
}
.pbx-var-help-title { font-size: var(--pbx-fs); font-weight: 600; margin-bottom: 6px; }
.pbx-var-help-body { margin: 0 0 10px; font-size: var(--pbx-fs-sm); color: var(--pbx-muted); line-height: 1.6; }
.pbx-var-help-example {
  padding: 10px 12px; border-radius: var(--pbx-r-control); background: var(--pbx-surface);
  font-family: var(--pbx-font-mono); font-size: var(--pbx-fs-sm); line-height: 1.7;
  white-space: pre-wrap; word-break: break-word;
}
.pbx-var-help-example strong { font-weight: 600; color: var(--pbx-accent); }
.pbx-token-estimate {
  font-size: var(--pbx-fs-xs); color: var(--pbx-faint); text-align: right;
  font-variant-numeric: tabular-nums;
}


/* ---------- 预览浏览界面 / 邮件状态（3.0） ---------- */
.pbx-preview-btn {
  display: inline-flex; align-items: center; justify-content: center;
  min-height: 32px; padding: 0 10px; border-radius: var(--pbx-r-control);
  width: 32px; padding: 0;
  border: 0; background: transparent; color: var(--pbx-faint); cursor: pointer; white-space: nowrap;
  transition: background 100ms var(--pbx-ease), transform 100ms var(--pbx-spring);
}
.pbx-preview-btn svg { width: 17px; height: 17px; }
.pbx-preview-btn:hover { background: var(--pbx-surface-2); color: CanvasText; }
.pbx-preview-btn:active { transform: scale(0.96); }
.pbx-preview-btn:focus-visible { outline: none; box-shadow: var(--pbx-ring); }
.pbx-preview-dialog { width: min(720px, 94vw); }
.pbx-preview-tags:empty { display: none; }
.pbx-preview-text { min-height: 260px; }
.pbx-unsaved-dot {
  width: 8px; height: 8px; border-radius: var(--pbx-r-pill);
  background: var(--pbx-danger); flex: 0 0 auto;
}
.pbx-preview-save {
  display: flex; gap: 2px; padding: 2px; border-radius: var(--pbx-r-control);
  background: var(--pbx-surface-2); align-self: flex-start; max-width: 100%;
}
.pbx-preview-save[hidden] { display: none; }
.pbx-segmented-btn {
  min-height: 32px; padding: 0 12px; border: 0; border-radius: calc(var(--pbx-r-control) - 2px);
  background: transparent; color: var(--pbx-muted); cursor: pointer;
  font-size: var(--pbx-fs-sm); font-weight: 500; white-space: nowrap;
  transition: background 140ms var(--pbx-ease), color 140ms var(--pbx-ease), box-shadow 140ms var(--pbx-ease);
}
.pbx-segmented-btn.is-active {
  background: Canvas; color: CanvasText; box-shadow: var(--pbx-shadow-1);
}
.pbx-segmented-btn:focus-visible { outline: none; box-shadow: var(--pbx-ring); }
.pbx-mail-status { font-size: var(--pbx-fs-sm); min-height: 18px; margin: 0; }
.pbx-mail-status.is-success { color: var(--pbx-success); font-weight: 600; }
.pbx-mail-status.is-error { color: var(--pbx-danger); font-weight: 500; }
.pbx-mail-status.is-info { color: var(--pbx-accent); }

/* ---------- 设置页：苹果分组列表（语言/数据/关于） ---------- */
.pbx-settings-body { gap: 18px; }
.pbx-settings-group { display: flex; flex-direction: column; gap: 6px; }
.pbx-settings-group-title {
  font-size: var(--pbx-fs-xs); font-weight: 500; color: var(--pbx-muted);
  padding: 0 4px; letter-spacing: 0.02em;
}
.pbx-settings-card {
  border-radius: var(--pbx-r-card); background: var(--pbx-surface);
  overflow: hidden;
}
.pbx-settings-row {
  display: flex; align-items: center; gap: 8px; width: 100%;
  min-height: 44px; padding: 6px 14px; border: 0; background: transparent;
  cursor: pointer; text-align: left; font-size: var(--pbx-fs-sm);
  transition: background 100ms var(--pbx-ease);
}
.pbx-settings-row + .pbx-settings-row { box-shadow: inset 0 0.5px 0 var(--pbx-hairline-soft); }
.pbx-settings-row:hover { background: var(--pbx-surface-2); }
.pbx-settings-row:active { background: var(--pbx-surface-3); }
.pbx-settings-row:focus-visible { outline: none; box-shadow: var(--pbx-ring); }
.pbx-settings-row svg { width: 14px; height: 14px; color: var(--pbx-accent); flex: 0 0 auto; }
.pbx-settings-row-value { color: var(--pbx-muted); font-variant-numeric: tabular-nums; }
.pbx-settings-row-main { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.pbx-settings-row-sub { color: var(--pbx-muted); font-size: var(--pbx-fs-xs); line-height: 1.4; }
.pbx-settings-row[aria-checked="true"] .pbx-settings-row-label { font-weight: 600; }

/* ---------- 备份查看简化 / 变量实时预览 ---------- */
.pbx-backup-status { margin: 0; }
.pbx-backup-date { font-size: var(--pbx-fs-sm); font-variant-numeric: tabular-nums; }
.pbx-backup-item .pbx-icon-btn { color: var(--pbx-faint); }
.pbx-var-preview {
  padding: 10px 12px; border-radius: var(--pbx-r-card); background: var(--pbx-surface);
  font-size: var(--pbx-fs-sm); line-height: 1.6; white-space: pre-wrap; word-break: break-word;
  max-height: 180px; overflow: auto;
}

/* ---------- v3.2 多级分类 / 外链 / 收藏夹 ---------- */
.pbx-top-layer { position: fixed; inset: 0; z-index: var(--pbx-z-dropdown); pointer-events: none; }
.pbx-top-layer > * { pointer-events: auto; }
.pbx-rail-expand {
  display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto;
  width: 18px; height: 24px; margin-left: -4px; border-radius: var(--pbx-r-tag);
  color: var(--pbx-faint); cursor: pointer;
}
.pbx-rail-expand svg { width: 12px; height: 12px; transition: transform 160ms var(--pbx-spring); }
.pbx-rail-expand[aria-expanded="true"] svg { transform: rotate(90deg); }
.pbx-rail-expand.is-leaf { visibility: hidden; }
.pbx-rail-item .pbx-ext { width: 12px; height: 12px; color: var(--pbx-faint); }
.pbx-rail-external { color: var(--pbx-muted); }
.pbx-bookmark-root { font-weight: 600; }
.pbx-link-row {
  display: flex; align-items: center; gap: 10px; padding: 9px 12px;
  border-radius: var(--pbx-r-card); cursor: pointer; text-align: left; width: 100%;
  border: 0; background: transparent; color: CanvasText;
  transition: background 100ms var(--pbx-ease);
}
.pbx-link-row:hover { background: var(--pbx-surface); }
.pbx-link-row:focus-visible { outline: none; box-shadow: var(--pbx-ring); }
.pbx-link-row > svg, .pbx-link-row > span > svg { width: 16px; height: 16px; color: var(--pbx-muted); flex: 0 0 auto; }
.pbx-link-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.pbx-link-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--pbx-fs); font-weight: 500; }
.pbx-link-domain { font-size: var(--pbx-fs-xs); color: var(--pbx-faint); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pbx-link-mark { font-size: var(--pbx-fs-xs); flex: 0 0 auto; }
.pbx-settings-toggle-row { cursor: pointer; }

@media (prefers-reduced-motion: reduce) {
  [data-promptbox-root] *, [data-promptbox-root] *::before, [data-promptbox-root] *::after {
    animation: none !important; transition: none !important;
  }
}
`;
