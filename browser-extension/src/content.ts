// content.ts — content script 入口：在 7 个 AI 对话页注入可拖动的「💡 提示词」入口。
// - 入口固定浮层：鼠标/触摸拖动任意放置，松手靠左右边吸附，位置全局持久化
//   （chrome.storage.local，不按站点区分）；轻点（位移≤阈值）打开/关闭面板；
// - 面板跟随入口展开（靠左向右、靠右向左，不越界，小屏钳制）；
// - pointerdown 时先快照输入框选区（面板抢焦点前），手动选区只换选区、无选区全量替换；
// - SPA 页面用 MutationObserver 防抖重定位，入口脱离文档时重新挂回（位置保留）；
// - 填入走 inject.attemptInsert（dom.ts 选区/校验逻辑），失败降级剪贴板并如实提示；
// - 任何一步失败都静默降级，绝不向宿主页面抛错或刷屏日志。
import { ENTRY_MARK, composerText, snapshotComposerSelection, type Composer, type ComposerSelection } from "../../src/client/dom.ts";
import { adapterForHost } from "./sites.ts";
import { attemptInsert, findSiteComposer, recheckInserted } from "./inject.ts";
import { initExtStore, type ExtStoreHandle } from "./ext-store.ts";
import { createPanel, type Panel } from "./panel.ts";
import { LONG_PRESS_MS, longPressCancelled } from "./context-menu.ts";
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

const adapter = adapterForHost(location.hostname);
if (adapter && !(window as any).__promptboxExtInjected) {
  (window as any).__promptboxExtInjected = true;
  void main().catch(() => {
    /* 初始化失败静默：不打扰宿主页面，弹窗入口仍可用 */
  });
}

async function main(): Promise<void> {
  if (!adapter) return;
  const handle: ExtStoreHandle = await initExtStore();

  let panel: Panel | null = null;
  let panelOpen = false;
  let snapshot: ComposerSelection | null = null;
  let currentComposer: Composer | null = null;

  const entry = document.createElement("button");
  entry.type = "button";
  entry.setAttribute(ENTRY_MARK, "1");
  entry.textContent = "💡 提示词";
  entry.title = "PromptBox 提示词盒子（可拖动放置，松手靠边吸附）";
  entry.style.cssText = [
    "position:fixed", "display:inline-flex", "align-items:center", "gap:4px",
    "padding:4px 12px", "border:1px solid rgba(0,0,0,.15)", "border-radius:999px",
    "background:#fff", "color:#1d1d1f", "font-size:13px", "cursor:grab",
    "box-shadow:0 1px 4px rgba(0,0,0,.12)", "z-index:2147483000",
    "touch-action:none", "user-select:none", "-webkit-user-select:none",
    "margin:0", "white-space:nowrap",
  ].join(";");

  const panelHost = document.createElement("div");
  panelHost.setAttribute("data-promptbox-panel-host", "1");
  panelHost.style.cssText = ["position:fixed", "z-index:2147483001", "display:none"].join(";");

  const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });
  const entrySize = () => {
    const rect = entry.getBoundingClientRect();
    return { width: rect.width || 96, height: rect.height || 32 };
  };

  // 全局位置：优先读持久化，损坏/无记录用右下角默认
  let position: EntryPosition =
    parseEntryPosition(handle.mirror.getItem(ENTRY_POSITION_KEY)) ||
    defaultEntryPosition({ width: 96, height: 32 }, viewport());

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

  /** 面板跟随入口：靠左向右展开、靠右向左展开，钳制不越界 */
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

  function ensurePanel(): Panel {
    if (panel) return panel;
    panel = createPanel(
      handle.store,
      {
        insertLabel: "填入",
        onInsert: async (text, mode) => {
          const composer = findSiteComposer(document, adapter!) || currentComposer;
          const existingBefore = composer ? composerText(composer) : undefined;
          const outcome = await attemptInsert({
            composer,
            text,
            mode,
            snapshot,
            doc: document,
          });
          if (outcome.via === "composer" && composer) {
            // 框架异步回滚复检：被还原则补剪贴板并 Toast，如实在场则无事发生
            setTimeout(() => {
              void recheckInserted({ composer, text, existingBefore, doc: document }).then((late) => {
                if (late) panel?.toast(late.message, !late.ok);
              });
            }, 400);
          }
          return outcome;
        },
        onClose: () => setPanelOpen(false),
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
    if (open) ensurePanel().refresh();
    panelHost.style.display = open ? "block" : "none";
    if (open) placePanel();
  }

  // ---- 拖动：pointer 事件统一鼠标/触摸；阈值内算点击，超阈值算拖动 ----
  // 长按（约 400ms）进入拖动模式：放大+阴影视觉反馈，之后移动即拖动、
  // 松手靠边吸附；长按不误开面板。与直接拖动兼容（先移动则取消长按计时）。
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
    entry.style.boxShadow = active
      ? "0 6px 20px rgba(0,113,227,.45)"
      : "0 1px 4px rgba(0,0,0,.12)";
    entry.style.borderColor = active ? "#0071e3" : "rgba(0,0,0,.15)";
  }

  entry.addEventListener("pointerdown", (event) => {
    // 先于焦点转移快照选区，面板打开后选区丢失也能还原替换
    const composer = findSiteComposer(document, adapter!) || currentComposer;
    currentComposer = composer;
    snapshot = composer ? snapshotComposerSelection(composer) : null;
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
      /* 捕获失败仍可拖动，只是移出元素会丢事件 */
    }
    entry.style.cursor = "grabbing";
    event.preventDefault(); // 防文本选择与页面滚动干扰
  });

  entry.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && !drag.longPressMode) {
      // 长按到点前先移动超阈值：取消长按计时，走直接拖动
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
    if (!wasDrag && !wasLongPress) return; // 轻点：交给 click 开关面板
    // 拖动或长按松手：靠边吸附并保存，不误开面板
    position = snapEntryPosition(position, entrySize(), viewport());
    applyPosition(true); // 吸附动画
    savePosition();
    suppressClickUntil = Date.now() + 350;
    event.preventDefault();
  }
  entry.addEventListener("pointerup", endDrag);
  entry.addEventListener("pointercancel", endDrag);

  entry.addEventListener("contextmenu", (event) => {
    event.preventDefault(); // 长按拖动不弹系统菜单
  });
  entry.addEventListener("click", (event) => {
    if (Date.now() < suppressClickUntil) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    setPanelOpen(!panelOpen);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && panelOpen) setPanelOpen(false);
  });

  // 窗口尺寸变化：入口钳制回可视区并保持吸附侧，面板跟随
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

  document.body.appendChild(entry);
  document.body.appendChild(panelHost);
  // 挂载后按真实尺寸钳制/吸附一次（持久化位置可能来自不同窗口尺寸）
  position = snapEntryPosition(position, entrySize(), viewport());
  applyPosition(false);
  currentComposer = findSiteComposer(document, adapter!);

  // SPA 路由/重渲染后入口可能被清掉：防抖观察，脱离文档时挂回原位置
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
        if (currentComposer && !currentComposer.el.isConnected) {
          currentComposer = findSiteComposer(document, adapter!);
        }
      } catch {
        /* 宿主 DOM 异常时静默，下轮观察再试 */
      }
    }, 600);
  });
  observer.observe(document.body, { childList: true, subtree: true });
}
