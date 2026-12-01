// styles.ts — 面板样式（一次性注入，随插件卸载移除）
// 用 --pbx-* 变量集中管理尺寸与层级；颜色跟随宿主主题（currentColor + 半透明叠色），
// 不硬编码背景色，避免在浅色/深色主题下出现"白色补丁"。
export const STYLE_ID = "promptbox-style";

export const CSS = `
[data-promptbox-root] {
  --pbx-radius: 12px;
  --pbx-radius-sm: 8px;
  --pbx-gap: 8px;
  --pbx-fs: 13px;
  --pbx-fs-sm: 12px;
  --pbx-z: 2147483000;
  --pbx-border: color-mix(in srgb, currentColor 14%, transparent);
  --pbx-surface: color-mix(in srgb, currentColor 4%, Canvas);
  --pbx-surface-2: color-mix(in srgb, currentColor 8%, Canvas);
  --pbx-muted: color-mix(in srgb, currentColor 62%, transparent);
  --pbx-accent: #3b82f6;
  font-size: var(--pbx-fs);
  color: inherit;
  font-family: inherit;
}
[data-promptbox-root] *, [data-promptbox-root] *::before, [data-promptbox-root] *::after { box-sizing: border-box; }

/* 入口按钮：胶囊形，跟在「AI 控制电脑」右侧；浮层模式贴输入框右上角 */
.pbx-entry {
  display: inline-flex; align-items: center; gap: 6px;
  height: 30px; padding: 0 10px; margin-left: 6px;
  border: 1px solid var(--pbx-border); border-radius: 999px;
  background: var(--pbx-surface); color: inherit; cursor: pointer;
  font-size: var(--pbx-fs-sm); line-height: 1; white-space: nowrap;
  transition: background .15s ease, border-color .15s ease;
}
.pbx-entry:hover { background: var(--pbx-surface-2); border-color: color-mix(in srgb, currentColor 26%, transparent); }
.pbx-entry:focus-visible { outline: 2px solid var(--pbx-accent); outline-offset: 2px; }
.pbx-entry[data-promptbox-anchor="float"] { position: absolute; top: 6px; right: 6px; margin: 0; z-index: 5; }
.pbx-entry svg { width: 14px; height: 14px; }

/* 遮罩 + 面板 */
.pbx-overlay {
  position: fixed; inset: 0; z-index: var(--pbx-z);
  background: color-mix(in srgb, #000 32%, transparent);
  display: flex; align-items: center; justify-content: center; padding: 24px;
}
.pbx-panel {
  width: min(880px, 96vw); height: min(620px, 88vh);
  display: grid; grid-template-rows: auto auto 1fr auto;
  border: 1px solid var(--pbx-border); border-radius: 16px;
  background: Canvas; color: CanvasText;
  box-shadow: 0 24px 64px rgba(0,0,0,.28);
  overflow: hidden;
}
.pbx-panel-header { display: flex; align-items: center; gap: 8px; padding: 12px 14px; border-bottom: 1px solid var(--pbx-border); }
.pbx-title { font-weight: 600; font-size: 14px; }
.pbx-sub { color: var(--pbx-muted); font-size: var(--pbx-fs-sm); }
.pbx-grow { flex: 1; }
.pbx-toolbar { display: flex; gap: 6px; padding: 10px 14px; border-bottom: 1px solid var(--pbx-border); align-items: center; flex-wrap: wrap; }
.pbx-body { display: grid; grid-template-columns: 190px 1fr; min-height: 0; }
.pbx-rail { border-right: 1px solid var(--pbx-border); padding: 8px; overflow: auto; }
.pbx-main { display: flex; flex-direction: column; min-height: 0; }
.pbx-list { flex: 1; overflow: auto; padding: 10px 12px; display: flex; flex-direction: column; gap: 6px; }
.pbx-footer { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-top: 1px solid var(--pbx-border); }

.pbx-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  height: 30px; padding: 0 10px; border-radius: var(--pbx-radius-sm);
  border: 1px solid var(--pbx-border); background: var(--pbx-surface); color: inherit;
  font-size: var(--pbx-fs-sm); cursor: pointer; white-space: nowrap;
}
.pbx-btn:hover { background: var(--pbx-surface-2); }
.pbx-btn:focus-visible { outline: 2px solid var(--pbx-accent); outline-offset: 2px; }
.pbx-btn[disabled] { opacity: .5; cursor: not-allowed; }
.pbx-btn-primary { background: var(--pbx-accent); border-color: transparent; color: #fff; }
.pbx-btn-primary:hover { background: color-mix(in srgb, var(--pbx-accent) 86%, #000); }
.pbx-btn-ghost { border-color: transparent; background: transparent; }
.pbx-btn-ghost:hover { background: var(--pbx-surface-2); }
.pbx-icon-btn { width: 28px; height: 28px; padding: 0; border-radius: var(--pbx-radius-sm); border: 1px solid transparent; background: transparent; color: inherit; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; }
.pbx-icon-btn:hover { background: var(--pbx-surface-2); }
.pbx-icon-btn:focus-visible { outline: 2px solid var(--pbx-accent); outline-offset: 2px; }
.pbx-icon-btn svg { width: 15px; height: 15px; }

.pbx-input, .pbx-textarea, .pbx-select {
  border: 1px solid var(--pbx-border); border-radius: var(--pbx-radius-sm);
  background: var(--pbx-surface); color: inherit; font: inherit; padding: 7px 9px;
}
.pbx-input:focus, .pbx-textarea:focus, .pbx-select:focus { outline: 2px solid var(--pbx-accent); outline-offset: 1px; }
.pbx-search { flex: 1; min-width: 160px; }
.pbx-select-tag { flex: 0 0 auto; max-width: 180px; }
.pbx-backup-list { display: flex; flex-direction: column; gap: 6px; max-height: 360px; overflow: auto; }
.pbx-backup-item {
  display: flex; align-items: center; gap: 8px; padding: 9px 10px;
  border: 1px solid var(--pbx-border); border-radius: var(--pbx-radius);
  background: var(--pbx-surface);
}
.pbx-textarea { min-height: 140px; resize: vertical; line-height: 1.6; }

.pbx-rail-item {
  display: flex; align-items: center; gap: 6px; width: 100%;
  padding: 7px 8px; border: 0; border-radius: var(--pbx-radius-sm);
  background: transparent; color: inherit; cursor: pointer; text-align: left; font-size: var(--pbx-fs-sm);
}
.pbx-rail-item:hover { background: var(--pbx-surface-2); }
.pbx-rail-item[aria-current="true"] { background: color-mix(in srgb, var(--pbx-accent) 16%, transparent); font-weight: 600; }
.pbx-rail-item:focus-visible { outline: 2px solid var(--pbx-accent); outline-offset: -2px; }
.pbx-count { margin-left: auto; color: var(--pbx-muted); font-variant-numeric: tabular-nums; }
.pbx-rail-add { color: var(--pbx-muted); }

.pbx-card {
  display: flex; align-items: flex-start; gap: 8px;
  padding: 9px 10px; border: 1px solid var(--pbx-border); border-radius: var(--pbx-radius);
  background: var(--pbx-surface); cursor: pointer;
}
.pbx-card:hover, .pbx-card[data-active="true"] { background: var(--pbx-surface-2); border-color: color-mix(in srgb, currentColor 24%, transparent); }
.pbx-card:focus-visible { outline: 2px solid var(--pbx-accent); outline-offset: 2px; }
.pbx-card-main { flex: 1; min-width: 0; }
.pbx-card-title { font-weight: 600; font-size: var(--pbx-fs); display: flex; align-items: center; gap: 6px; }
.pbx-card-preview {
  color: var(--pbx-muted); font-size: var(--pbx-fs-sm); margin-top: 3px;
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2;
  overflow: hidden; white-space: pre-wrap; word-break: break-word;
}
.pbx-card-preview[data-expanded="true"] {
  display: block; -webkit-line-clamp: unset; max-height: 320px; overflow: auto;
}
.pbx-link {
  margin-top: 2px; padding: 0; border: 0; background: transparent;
  color: var(--pbx-accent); font-size: 11px; cursor: pointer; align-self: flex-start;
}
.pbx-link:focus-visible { outline: 2px solid var(--pbx-accent); outline-offset: 2px; }
.pbx-card-actions { display: flex; gap: 2px; opacity: .55; }
.pbx-card:hover .pbx-card-actions, .pbx-card:focus-within .pbx-card-actions { opacity: 1; }
/* 徽标：底色比卡片（currentColor 4%）更实，保证与底图区分 */
.pbx-badge {
  font-size: 11px; line-height: 1.6; padding: 0 7px; border-radius: 999px;
  background: color-mix(in srgb, currentColor 16%, Canvas);
  border: 1px solid color-mix(in srgb, currentColor 26%, transparent);
  color: color-mix(in srgb, currentColor 82%, transparent);
  white-space: nowrap;
}
.pbx-badge-new {
  background: color-mix(in srgb, var(--pbx-accent) 24%, Canvas);
  border-color: color-mix(in srgb, var(--pbx-accent) 52%, transparent);
  color: color-mix(in srgb, var(--pbx-accent) 88%, currentColor);
}

.pbx-empty { margin: auto; text-align: center; color: var(--pbx-muted); padding: 32px 12px; }
.pbx-empty-title { font-weight: 600; color: inherit; margin-bottom: 6px; }
.pbx-chips { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.pbx-chip {
  padding: 3px 9px; border-radius: 999px; border: 1px solid var(--pbx-border);
  background: transparent; color: inherit; font-size: var(--pbx-fs-sm); cursor: pointer;
}
.pbx-chip[aria-pressed="true"] { background: color-mix(in srgb, var(--pbx-accent) 18%, transparent); border-color: transparent; color: var(--pbx-accent); }

.pbx-menu {
  position: fixed; z-index: calc(var(--pbx-z) + 1); min-width: 150px; padding: 4px;
  border: 1px solid var(--pbx-border); border-radius: 10px; background: Canvas; color: CanvasText;
  box-shadow: 0 12px 32px rgba(0,0,0,.22);
}
.pbx-menu-item { display: block; width: 100%; text-align: left; padding: 7px 9px; border: 0; border-radius: 6px; background: transparent; color: inherit; font-size: var(--pbx-fs-sm); cursor: pointer; }
.pbx-menu-item:hover { background: var(--pbx-surface-2); }
.pbx-menu-item:focus-visible { outline: 2px solid var(--pbx-accent); outline-offset: -2px; }
.pbx-menu-sep { height: 1px; margin: 4px 6px; background: var(--pbx-border); }

.pbx-dialog {
  width: min(620px, 94vw); max-height: 88vh; display: flex; flex-direction: column;
  border: 1px solid var(--pbx-border); border-radius: 16px; background: Canvas; color: CanvasText;
  box-shadow: 0 24px 64px rgba(0,0,0,.28); overflow: hidden;
}
.pbx-dialog-head { padding: 14px 16px 8px; font-weight: 600; }
.pbx-dialog-body { padding: 0 16px; overflow: auto; display: flex; flex-direction: column; gap: 10px; }
.pbx-dialog-foot { padding: 12px 16px; display: flex; gap: 8px; justify-content: flex-end; align-items: center; }
.pbx-field { display: flex; flex-direction: column; gap: 5px; }
.pbx-label { font-size: var(--pbx-fs-sm); color: var(--pbx-muted); }
.pbx-row { display: flex; gap: 8px; align-items: center; }
.pbx-error { color: #dc2626; font-size: var(--pbx-fs-sm); }

.pbx-toasts { position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%); z-index: calc(var(--pbx-z) + 2); display: flex; flex-direction: column; gap: 8px; align-items: center; }
.pbx-toast {
  display: flex; align-items: center; gap: 10px; max-width: 80vw;
  padding: 9px 12px; border-radius: 10px; font-size: var(--pbx-fs-sm);
  background: #1f2937; color: #f9fafb; box-shadow: 0 10px 28px rgba(0,0,0,.28);
}
.pbx-toast button { border: 0; background: transparent; color: #93c5fd; cursor: pointer; font: inherit; }

.pbx-banner {
  display: flex; align-items: center; gap: 8px; padding: 8px 12px; font-size: var(--pbx-fs-sm);
  background: color-mix(in srgb, #f59e0b 18%, transparent);
}

@media (max-width: 680px) {
  .pbx-body { grid-template-columns: 1fr; }
  .pbx-rail { border-right: 0; border-bottom: 1px solid var(--pbx-border); max-height: 120px; }
}
@media (prefers-reduced-motion: reduce) {
  [data-promptbox-root] * { transition: none !important; animation: none !important; }
}
`;
