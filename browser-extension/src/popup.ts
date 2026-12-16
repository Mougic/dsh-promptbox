// popup.ts — 扩展弹窗入口：与 content script 共用同一面板组件。
// 弹窗里没有站点输入框，主操作为「复制」到剪贴板（追加在弹窗语境下同样复制，
// 并在提示中说明）；导入/导出/新建/编辑与页面内面板完全一致。
import { copyTextToClipboard } from "../../src/client/dom.ts";
import { initExtStore } from "./ext-store.ts";
import { createPanel } from "./panel.ts";

void (async () => {
  const mount = document.getElementById("app");
  if (!mount) return;
  try {
    const handle = await initExtStore();
    const panel = createPanel(
      handle.store,
      {
        insertLabel: "复制",
        onInsert: async (text) => {
          const copied = await copyTextToClipboard(text, document);
          return copied
            ? { via: "clipboard", ok: true, degraded: false, message: "已复制到剪贴板，到对话页粘贴即可" }
            : { via: "none", ok: false, degraded: true, message: "复制失败，请在对话页用 💡 入口填入" };
        },
      },
      handle.mirror,
    );
    handle.mirror.onError = (message) => panel.toast(`数据保存失败：${message}`, true);
    handle.onExternalReload(() => panel.refresh());
    mount.appendChild(panel.element);
  } catch {
    mount.textContent = "PromptBox 初始化失败：扩展存储不可用。";
  }
})();
