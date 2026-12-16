// content.ts — content script 入口：在 7 个 AI 对话页输入框旁注入「💡 提示词」入口。
// - 入口 mousedown 时先快照输入框选区（面板抢焦点前），手动选区只换选区、无选区全量替换；
// - SPA 页面用 MutationObserver 防抖重定位，输入框消失时降级右下角浮层入口；
// - 填入走 inject.attemptInsert（dom.ts 选区/校验逻辑），失败降级剪贴板并如实提示；
// - 任何一步失败都静默降级，绝不向宿主页面抛错或刷屏日志。
import { ENTRY_MARK, composerText, snapshotComposerSelection, type Composer, type ComposerSelection } from "../../src/client/dom.ts";
import { adapterForHost } from "./sites.ts";
import { attemptInsert, decideEntryMode, findAnchor, findSiteComposer, recheckInserted } from "./inject.ts";
import { initExtStore, type ExtStoreHandle } from "./ext-store.ts";
import { createPanel, type Panel } from "./panel.ts";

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
  entry.title = "PromptBox 提示词盒子";
  entry.style.cssText = [
    "display:inline-flex", "align-items:center", "gap:4px", "margin:4px 6px",
    "padding:4px 12px", "border:1px solid rgba(0,0,0,.15)", "border-radius:999px",
    "background:#fff", "color:#1d1d1f", "font-size:13px", "cursor:pointer",
    "box-shadow:0 1px 4px rgba(0,0,0,.12)", "z-index:2147483000",
  ].join(";");

  const panelHost = document.createElement("div");
  panelHost.setAttribute("data-promptbox-panel-host", "1");
  panelHost.style.cssText = [
    "position:fixed", "right:16px", "bottom:72px", "z-index:2147483001", "display:none",
  ].join(";");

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
  }

  // mousedown 先于焦点转移：此刻快照选区，面板打开后选区丢失也能还原替换
  entry.addEventListener("mousedown", (event) => {
    event.preventDefault();
    const composer = findSiteComposer(document, adapter!) || currentComposer;
    currentComposer = composer;
    snapshot = composer ? snapshotComposerSelection(composer) : null;
  });
  entry.addEventListener("click", () => setPanelOpen(!panelOpen));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && panelOpen) setPanelOpen(false);
  });

  /** 把入口放到输入框旁；找不到输入框/锚点时浮层常驻右下角 */
  function placeEntry(): void {
    const composer = findSiteComposer(document, adapter!);
    const anchor = findAnchor(document, adapter!);
    currentComposer = composer;
    const mode = decideEntryMode(composer, anchor);
    if (mode === "floating") {
      entry.style.position = "fixed";
      entry.style.right = "16px";
      entry.style.bottom = "16px";
      if (entry.parentElement !== document.body) document.body.appendChild(entry);
      return;
    }
    entry.style.position = "";
    entry.style.right = "";
    entry.style.bottom = "";
    const target = anchor || composer!.el.parentElement || composer!.el;
    if (entry.parentElement === target.parentElement && entry.nextSibling === target) return;
    if (adapter!.injectPosition === "after") target.after(entry);
    else target.before(entry);
  }

  document.body.appendChild(panelHost);
  placeEntry();

  // SPA 路由/重渲染后输入框会被替换：防抖观察，只在入口脱离文档或位置失效时重放
  let timer: ReturnType<typeof setTimeout> | null = null;
  const observer = new MutationObserver(() => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      try {
        if (!entry.isConnected) placeEntry();
        else if (currentComposer && !currentComposer.el.isConnected) placeEntry();
      } catch {
        /* 宿主 DOM 异常时静默，下轮观察再试 */
      }
    }, 600);
  });
  observer.observe(document.body, { childList: true, subtree: true });
}
