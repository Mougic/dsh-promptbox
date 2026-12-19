// content.ts — content script 入口：在默认 7 站点（可逐个关）与用户授权的
// 自定义站点注入可拖动的「💡 提示词」入口（图标+文字 / 仅图标两种形态）。
// - 入口固定浮层：拖动任意放置、松手靠左右边吸附、位置全局持久化；
//   单击开关面板、长按拖动、右键出快捷菜单（快捷区直填/新增/设置/形态切换）；
// - 面板跟随入口展开（子界面面板内切换、不居中）；点击面板外空白关闭且
//   全状态保持（实例不销毁、仅隐藏）；Esc 逐级（菜单→sheet→面板）；
//   Alt+Shift+P 唤起/关闭；{{$selection}} 带页面选中文本填入；
// - 未授权站点零注入：默认站点被关掉不注入，自定义站点不在授权列表不注入；
// - 任何一步失败都静默降级，绝不向宿主页面抛错或刷屏日志。
import { ENTRY_MARK, composerText, snapshotComposerSelection, type Composer, type ComposerSelection } from "../../src/client/dom.ts";
import { adapterForHost, genericAdapter, type SiteAdapter } from "./sites.ts";
import { attemptInsert, findSiteComposer, recheckInserted } from "./inject.ts";
import { initExtStore, type ExtStoreHandle } from "./ext-store.ts";
import { createPanel, type Panel } from "./panel.ts";
import { LONG_PRESS_MS, clampMenuPosition, longPressCancelled } from "./context-menu.ts";
import {
  buildQuickMenu,
  isToggleShortcut,
  loadExtPrefs,
  shouldCloseOnOutside,
  shouldInject,
  type EntryMode,
} from "./ext-prefs.ts";
import { extNamespace } from "./site-permissions.ts";
import {
  detectInlineTrigger, pickerStep, type InlineTriggerHit,
} from "../../src/core/prompt-features.ts";
import {
  ENTRY_POSITION_KEY,
  clampEntryPosition,
  defaultEntryPosition,
  isDragMovement,
  panelPlacement,
  parseEntryPosition,
  serializeEntryPosition,
  snapEntryPosition,
  type EntryPosition,
} from "./entry-position.ts";

const staticAdapter = adapterForHost(location.hostname);
if (!(window as any).__promptboxExtInjected) {
  (window as any).__promptboxExtInjected = true;
  void main().catch(() => {
    /* 初始化失败静默：不打扰宿主页面，弹窗入口仍可用 */
  });
}

async function main(): Promise<void> {
  const handle: ExtStoreHandle = await initExtStore();
  const prefs = loadExtPrefs(handle.mirror);
  // 站点开关/授权判定：默认站点被关或自定义站点未授权 → 零注入
  if (
    !shouldInject({
      hostname: location.hostname,
      adapterId: staticAdapter?.id ?? null,
      prefs,
    })
  ) {
    return;
  }
  const adapter: SiteAdapter = staticAdapter || genericAdapter(location.hostname);

  let panel: Panel | null = null;
  let panelOpen = false;
  let snapshot: ComposerSelection | null = null;
  let currentComposer: Composer | null = null;
  let entryMode: EntryMode = prefs.entryMode;

  const entry = document.createElement("button");
  entry.type = "button";
  entry.setAttribute(ENTRY_MARK, "1");
  entry.title = "PromptBox 提示词盒子（单击开关，长按拖动，右键快捷菜单）";
  entry.style.cssText = [
    "position:fixed", "display:inline-flex", "align-items:center", "justify-content:center", "gap:4px",
    "padding:4px 12px", "border:1px solid rgba(0,0,0,.15)", "border-radius:999px",
    "background:#fff", "color:#1d1d1f", "font-size:13px", "cursor:grab",
    "box-shadow:0 1px 4px rgba(0,0,0,.12)", "z-index:2147483000",
    "touch-action:none", "user-select:none", "-webkit-user-select:none",
    "margin:0", "white-space:nowrap",
  ].join(";");

  const panelHost = document.createElement("div");
  panelHost.setAttribute("data-promptbox-panel-host", "1");
  panelHost.style.cssText = ["position:fixed", "z-index:2147483001", "display:none"].join(";");

  // 入口右键快捷菜单（独立浮层，不进面板 Shadow DOM）
  const quickMenu = document.createElement("div");
  quickMenu.setAttribute("data-promptbox-quick-menu", "1");
  quickMenu.style.cssText = [
    "position:fixed", "z-index:2147483002", "display:none", "min-width:190px",
    "max-height:70vh", "overflow-y:auto", "padding:5px",
    "background:rgba(255,255,255,.95)", "backdrop-filter:blur(18px) saturate(1.6)",
    "border:1px solid rgba(0,0,0,.08)", "border-radius:12px",
    "box-shadow:0 10px 32px rgba(0,0,0,.24)", "color:#1d1d1f", "font-size:13px",
    "font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif",
  ].join(";");

  const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });
  const entrySize = () => {
    const rect = entry.getBoundingClientRect();
    return { width: rect.width || 96, height: rect.height || 32 };
  };

  let position: EntryPosition =
    parseEntryPosition(handle.mirror.getItem(ENTRY_POSITION_KEY)) ||
    defaultEntryPosition({ width: 96, height: 32 }, viewport());

  function applyEntryMode(mode: EntryMode): void {
    entryMode = mode;
    if (mode === "icon-only") {
      entry.textContent = "💡";
      entry.style.width = "40px";
      entry.style.height = "40px";
      entry.style.padding = "0";
      entry.style.borderRadius = "50%";
      entry.style.fontSize = "18px";
    } else {
      entry.textContent = "💡 提示词";
      entry.style.width = "";
      entry.style.height = "";
      entry.style.padding = "4px 12px";
      entry.style.borderRadius = "999px";
      entry.style.fontSize = "13px";
    }
    // 形态切换后按新尺寸重算吸附（拖动热区随形态变化）
    position = snapEntryPosition(position, entrySize(), viewport());
    applyPosition(false);
    savePosition();
  }

  function applyPosition(animate = false): void {
    entry.style.transition = animate ? "left .22s ease, top .22s ease" : "none";
    entry.style.left = `${position.left}px`;
    entry.style.top = `${position.top}px`;
    entry.style.right = "auto";
    entry.style.bottom = "auto";
    if (panelOpen) placePanel();
  }

  function savePosition(): void {
    try {
      handle.mirror.setItem(ENTRY_POSITION_KEY, serializeEntryPosition(position));
    } catch {
      /* 持久化失败不影响本次使用 */
    }
  }

  function placePanel(): void {
    const size = entrySize();
    const rect = panelHost.getBoundingClientRect();
    const panelSize = {
      width: rect.width || Math.min(680, window.innerWidth * 0.94),
      height: rect.height || Math.min(640, window.innerHeight * 0.88),
    };
    const placed = panelPlacement({ ...position, ...size }, panelSize, viewport());
    panelHost.style.left = `${placed.left}px`;
    panelHost.style.top = `${placed.top}px`;
    panelHost.style.right = "auto";
    panelHost.style.bottom = "auto";
  }

  function snapshotSelection(): void {
    const composer = findSiteComposer(document, adapter) || currentComposer;
    currentComposer = composer;
    snapshot = composer ? snapshotComposerSelection(composer) : null;
  }

  function ensurePanel(): Panel {
    if (panel) return panel;
    panel = createPanel(
      handle.store,
      {
        insertLabel: "填入",
        currentHost: location.hostname,
        selectionText: () => {
          const pageSelection = window.getSelection?.()?.toString() || "";
          if (pageSelection) return pageSelection;
          // 输入框内选区：用 pointerdown 时的快照还原选中文本
          if (snapshot && currentComposer) {
            const text = composerText(currentComposer);
            if (snapshot.end > snapshot.start) return text.slice(snapshot.start, snapshot.end);
          }
          return "";
        },
        onInsert: async (text, mode, _card, cursorOffset) => {
          const composer = findSiteComposer(document, adapter) || currentComposer;
          const existingBefore = composer ? composerText(composer) : undefined;
          // 内联唤起选中：只替换触发词+查询串，草稿其余部分原样保留（B1）
          if (pendingInline && composer) {
            const { hit, trigger } = pendingInline;
            pendingInline = null;
            const draft = composerText(composer);
            const end = hit.start + trigger.length + hit.query.length;
            const inlineSnapshot: ComposerSelection = {
              el: composer.el, kind: composer.kind, manual: true,
              start: hit.start, end, textLength: draft.length, range: null,
              selectedText: draft.slice(hit.start, end),
            };
            const outcome = await attemptInsert({
              composer, text, mode: "replace", snapshot: inlineSnapshot, cursorOffset, doc: document,
            });
            return outcome;
          }
          pendingInline = null;
          const outcome = await attemptInsert({ composer, text, mode, snapshot, cursorOffset, doc: document });
          if (outcome.via === "composer" && composer) {
            setTimeout(() => {
              void recheckInserted({ composer, text, existingBefore, doc: document }).then((late) => {
                if (late) panel?.toast(late.message, !late.ok);
              });
            }, 400);
          }
          return outcome;
        },
        onClose: () => setPanelOpen(false),
        onEntryModeChange: (mode) => applyEntryMode(mode),
        onResetEntryPosition: () => {
          position = defaultEntryPosition(entrySize(), viewport());
          applyPosition(true);
          savePosition();
        },
        requestCustomSite: async (host) => {
          // permissions.request 需扩展页手势：请 background 打开授权页完成确认
          const ns = extNamespace();
          if (!ns?.runtime?.sendMessage) return false;
          try {
            await ns.runtime.sendMessage({ type: "promptbox:open-auth-page", host });
            return "opened";
          } catch {
            return false;
          }
        },
        removeCustomSite: async (host) => {
          const ns = extNamespace();
          try {
            await ns?.runtime?.sendMessage?.({ type: "promptbox:remove-custom-site", host });
          } catch {
            /* background 不可用时本地列表已移除，content 按列表零注入 */
          }
        },
      },
      handle.mirror,
    );
    panelHost.appendChild(panel.element);
    handle.mirror.onError = (message) => panel?.toast(`数据保存失败：${message}`, true);
    handle.onExternalReload(() => panel?.refresh());
    return panel;
  }

  function setPanelOpen(open: boolean): void {
    panelOpen = open;
    if (open) ensurePanel().refresh(); // refresh 恢复全状态（层级/筛选/搜索/滚动/草稿）
    panelHost.style.display = open ? "block" : "none";
    if (open) placePanel();
    if (!open) hideQuickMenu();
  }

  // ---- 入口右键快捷菜单：快捷区直填 / 新增 / 设置 / 形态切换 ----
  function hideQuickMenu(): void {
    quickMenu.style.display = "none";
  }

  function showQuickMenu(x: number, y: number): void {
    const p = ensurePanel();
    const items = buildQuickMenu({ quickCards: p.quickCards(), entryMode });
    quickMenu.innerHTML = items
      .map((item) =>
        item.kind === "separator"
          ? `<div style="height:1px;background:rgba(0,0,0,.1);margin:4px 8px"></div>`
          : `<button data-quick="${item.id}" style="display:block;width:100%;text-align:left;border:0;background:none;cursor:pointer;padding:7px 10px;border-radius:7px;font-size:13px;color:inherit;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${item.label.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]!)}</button>`,
      )
      .join("");
    quickMenu.style.display = "block";
    const rect = quickMenu.getBoundingClientRect();
    const placed = clampMenuPosition(x, y, rect.width || 200, rect.height || 180, window.innerWidth, window.innerHeight);
    quickMenu.style.left = `${placed.left}px`;
    quickMenu.style.top = `${placed.top}px`;
  }

  quickMenu.addEventListener("click", (event) => {
    const btn = (event.target as HTMLElement).closest<HTMLElement>("[data-quick]");
    if (!btn) return;
    const id = btn.dataset.quick || "";
    hideQuickMenu();
    snapshotSelection();
    const p = ensurePanel();
    if (id.startsWith("card:")) {
      // 快捷区直填：有变量开面板进变量界面，无变量直接填入不开面板
      if (p.fillCardById(id.slice(5))) setPanelOpen(true);
    } else if (id === "new") {
      p.openNew();
      setPanelOpen(true);
    } else if (id === "settings") {
      p.openSettings();
      setPanelOpen(true);
    } else if (id === "toggle-entry-mode") {
      p.setEntryMode(entryMode === "icon-only" ? "icon-text" : "icon-only");
    }
  });

  // ---- 拖动：长按拖动不变，单击开关，右键快捷菜单 ----
  let drag: {
    pointerId: number;
    startX: number;
    startY: number;
    originLeft: number;
    originTop: number;
    moved: boolean;
    longPressTimer: ReturnType<typeof setTimeout> | null;
    longPressMode: boolean;
  } | null = null;
  let suppressClickUntil = 0;

  function setDragVisual(active: boolean): void {
    entry.style.transform = active ? "scale(1.12)" : "";
    entry.style.boxShadow = active ? "0 6px 20px rgba(0,113,227,.45)" : "0 1px 4px rgba(0,0,0,.12)";
    entry.style.borderColor = active ? "#0071e3" : "rgba(0,0,0,.15)";
  }

  entry.addEventListener("pointerdown", (event) => {
    if (event.button === 2) return; // 右键走 contextmenu 快捷菜单，不进拖动
    snapshotSelection();
    drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originLeft: position.left,
      originTop: position.top,
      moved: false,
      longPressMode: false,
      longPressTimer: setTimeout(() => {
        if (!drag || drag.pointerId !== event.pointerId || drag.moved) return;
        drag.longPressMode = true;
        setDragVisual(true);
        try {
          navigator.vibrate?.(10);
        } catch {
          /* 无振动能力忽略 */
        }
      }, LONG_PRESS_MS),
    };
    try {
      entry.setPointerCapture(event.pointerId);
    } catch {
      /* 捕获失败仍可拖动 */
    }
    entry.style.cursor = "grabbing";
    event.preventDefault();
  });

  entry.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && !drag.longPressMode) {
      if (longPressCancelled(dx, dy) && drag.longPressTimer) {
        clearTimeout(drag.longPressTimer);
        drag.longPressTimer = null;
      }
      if (!isDragMovement(dx, dy)) return;
    }
    if (!drag.moved) {
      drag.moved = true;
      if (drag.longPressTimer) clearTimeout(drag.longPressTimer);
      drag.longPressTimer = null;
      setDragVisual(true);
      hideQuickMenu();
    }
    const clamped = clampEntryPosition(
      { left: drag.originLeft + dx, top: drag.originTop + dy },
      entrySize(),
      viewport(),
    );
    position = { ...position, ...clamped };
    applyPosition(false);
    event.preventDefault();
  });

  function endDrag(event: PointerEvent): void {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const wasDrag = drag.moved;
    const wasLongPress = drag.longPressMode;
    if (drag.longPressTimer) clearTimeout(drag.longPressTimer);
    drag = null;
    entry.style.cursor = "grab";
    setDragVisual(false);
    if (!wasDrag && !wasLongPress) return;
    position = snapEntryPosition(position, entrySize(), viewport());
    applyPosition(true);
    savePosition();
    suppressClickUntil = Date.now() + 350;
    event.preventDefault();
  }
  entry.addEventListener("pointerup", endDrag);
  entry.addEventListener("pointercancel", endDrag);

  entry.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    event.stopPropagation();
    snapshotSelection();
    showQuickMenu(event.clientX, event.clientY);
  });
  entry.addEventListener("click", (event) => {
    if (Date.now() < suppressClickUntil) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    hideQuickMenu();
    setPanelOpen(!panelOpen);
  });

  // 点击外部关闭（不拦截网页自身点击）+ 快捷菜单外部关闭
  document.addEventListener(
    "pointerdown",
    (event) => {
      const path = typeof (event as any).composedPath === "function" ? (event as any).composedPath() : [];
      const marks: string[] = [];
      if (path.includes(entry)) marks.push("entry");
      if (path.includes(panelHost)) marks.push("panel");
      if (path.includes(quickMenu)) marks.push("menu");
      if (quickMenu.style.display !== "none" && !marks.includes("menu") && !marks.includes("entry")) {
        hideQuickMenu();
      }
      if (inlineState && !path.includes(inlinePicker)) hideInline();
      if (
        shouldCloseOnOutside({
          panelOpen,
          closeOnOutside: panel ? panel.shouldCloseOnOutside() : prefs.closeOnOutside,
          pathMarks: marks,
        })
      ) {
        setPanelOpen(false); // 仅隐藏，状态保持
      }
    },
    true,
  );

  document.addEventListener("keydown", (event) => {
    if (isToggleShortcut(event)) {
      event.preventDefault();
      snapshotSelection();
      setPanelOpen(!panelOpen);
      return;
    }
    if (event.key === "Escape") {
      if (quickMenu.style.display !== "none") {
        hideQuickMenu();
        return;
      }
      if (!panelOpen) return;
      // Esc 逐级：面板内先处理菜单/sheet，顶层才关整个面板
      if (panel && panel.handleEscape()) return;
      setPanelOpen(false);
    }
  });

  // manifest commands Alt+Shift+P 经 background 转发（页面内监听的补充路径）
  try {
    extNamespace()?.runtime?.onMessage?.addListener((message: any) => {
      if (message?.type === "promptbox:toggle-panel") {
        snapshotSelection();
        setPanelOpen(!panelOpen);
      }
    });
  } catch {
    /* 消息通道不可用时页面内快捷键仍生效 */
  }

  let resizeTimer: ReturnType<typeof setTimeout> | null = null;
  window.addEventListener("resize", () => {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeTimer = null;
      position = snapEntryPosition(position, entrySize(), viewport());
      applyPosition(false);
      savePosition();
    }, 120);
  });

  // ---- B1 输入框内联唤起：触发词（默认 //）→ picker 选卡 → 只替换触发段 ----
  const inlinePicker = document.createElement("div");
  inlinePicker.setAttribute("data-promptbox-inline", "1");
  inlinePicker.style.cssText = [
    "position:fixed", "z-index:2147483002", "display:none", "min-width:280px", "max-width:min(440px,92vw)",
    "max-height:46vh", "overflow-y:auto", "padding:5px",
    "background:rgba(255,255,255,.96)", "backdrop-filter:blur(18px) saturate(1.6)",
    "border:1px solid rgba(0,0,0,.08)", "border-radius:12px",
    "box-shadow:0 10px 32px rgba(0,0,0,.24)", "color:#1d1d1f", "font-size:13px",
    "font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif",
  ].join(";");
  let inlineState: {
    hit: InlineTriggerHit;
    trigger: string;
    candidates: Array<{ id: string; title: string; preview: string }>;
    index: number;
  } | null = null;
  let pendingInline: { hit: InlineTriggerHit; trigger: string } | null = null;

  const escapeInline = (text: string) =>
    text.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]!);

  function hideInline(): void {
    inlineState = null;
    inlinePicker.style.display = "none";
  }

  function renderInline(): void {
    if (!inlineState) return;
    const { candidates, index } = inlineState;
    inlinePicker.innerHTML = candidates.length
      ? candidates.map((c, i) =>
          `<button data-inline-id="${escapeInline(c.id)}" style="display:block;width:100%;text-align:left;border:0;cursor:pointer;padding:7px 10px;border-radius:8px;font-size:13px;color:inherit;background:${i === index ? "#e8f2fd" : "transparent"}">` +
          `<span style="font-weight:600">${escapeInline(c.title)}</span>` +
          `<span style="display:block;color:#6e6e73;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeInline(c.preview)}</span></button>`,
        ).join("")
      : `<div style="padding:9px 10px;color:#86868b">没有匹配的提示词卡片</div>`;
    inlinePicker.style.display = "block";
    const composer = currentComposer || findSiteComposer(document, adapter);
    const rect = composer?.el.getBoundingClientRect();
    if (rect) {
      inlinePicker.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 300))}px`;
      const pickerHeight = inlinePicker.getBoundingClientRect().height || 220;
      inlinePicker.style.top = rect.top - pickerHeight - 8 > 8
        ? `${rect.top - pickerHeight - 8}px`
        : `${Math.min(rect.bottom + 8, window.innerHeight - pickerHeight - 8)}px`;
    }
  }

  function chooseInline(id: string): void {
    if (!inlineState) return;
    pendingInline = { hit: inlineState.hit, trigger: inlineState.trigger };
    hideInline();
    snapshotSelection();
    const p = ensurePanel();
    // 有变量进面板变量界面（填入时 onInsert 按 pendingInline 只替换触发段）；
    // 无变量直接内联填入，不开面板、草稿不丢
    if (p.fillCardById(id)) setPanelOpen(true);
  }

  inlinePicker.addEventListener("pointerdown", (event) => {
    const btn = (event.target as HTMLElement).closest<HTMLElement>("[data-inline-id]");
    if (!btn) return;
    event.preventDefault();
    chooseInline(btn.dataset.inlineId || "");
  });

  function composerCursor(composer: Composer): { text: string; cursor: number } {
    const text = composerText(composer);
    const el = composer.el as any;
    if (composer.kind === "textarea") {
      return { text, cursor: typeof el.selectionStart === "number" ? el.selectionStart : text.length };
    }
    try {
      const sel = window.getSelection();
      if (sel && sel.rangeCount) {
        const range = sel.getRangeAt(0);
        const pre = document.createRange();
        pre.selectNodeContents(el);
        pre.setEnd(range.startContainer, range.startOffset);
        return { text, cursor: pre.toString().length };
      }
    } catch { /* 落到文末 */ }
    return { text, cursor: text.length };
  }

  document.addEventListener("input", (event) => {
    try {
      if ((event as InputEvent).isComposing) return;
      const livePrefs = loadExtPrefs(handle.mirror);
      if (!livePrefs.inlineEnabled) { hideInline(); return; }
      const composer = findSiteComposer(document, adapter);
      if (!composer || !(event.target instanceof Node) || !composer.el.contains(event.target as Node)) {
        if (inlineState && event.target !== inlinePicker) hideInline();
        return;
      }
      currentComposer = composer;
      const { text, cursor } = composerCursor(composer);
      const hit = detectInlineTrigger(text.slice(0, cursor), livePrefs.inlineTrigger);
      if (!hit) { hideInline(); return; }
      const candidates = ensurePanel().inlineCandidates(hit.query);
      inlineState = {
        hit,
        trigger: livePrefs.inlineTrigger,
        candidates,
        index: candidates.length ? 0 : -1,
      };
      renderInline();
    } catch {
      hideInline();
    }
  }, true);

  document.addEventListener("keydown", (event) => {
    if (!inlineState) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      inlineState.index = pickerStep(
        inlineState.index, inlineState.candidates.length, event.key === "ArrowDown" ? 1 : -1,
      );
      renderInline();
    } else if (event.key === "Enter" && inlineState.index >= 0) {
      event.preventDefault();
      event.stopPropagation();
      chooseInline(inlineState.candidates[inlineState.index].id);
    } else if (event.key === "Escape") {
      // Esc 只关 picker，草稿（含触发词）原样保留
      event.preventDefault();
      event.stopPropagation();
      hideInline();
    }
  }, true);

  document.body.appendChild(entry);
  document.body.appendChild(panelHost);
  document.body.appendChild(quickMenu);
  document.body.appendChild(inlinePicker);
  applyEntryMode(entryMode);
  position = snapEntryPosition(position, entrySize(), viewport());
  applyPosition(false);
  currentComposer = findSiteComposer(document, adapter);

  let timer: ReturnType<typeof setTimeout> | null = null;
  const observer = new MutationObserver(() => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      try {
        if (!entry.isConnected) {
          document.body.appendChild(entry);
          applyPosition(false);
        }
        if (!panelHost.isConnected) document.body.appendChild(panelHost);
        if (!quickMenu.isConnected) document.body.appendChild(quickMenu);
        if (!inlinePicker.isConnected) document.body.appendChild(inlinePicker);
        if (currentComposer && !currentComposer.el.isConnected) {
          currentComposer = findSiteComposer(document, adapter);
        }
      } catch {
        /* 宿主 DOM 异常时静默 */
      }
    }, 600);
  });
  observer.observe(document.body, { childList: true, subtree: true });
}
