// popup.ts — 扩展弹窗/授权页入口：与 content script 共用同一面板组件。
// 弹窗里没有站点输入框，主操作为「复制」到剪贴板。
// 带 ?site=host 打开时为自定义站点授权页：直达设置站点组并预填域名，
// 用户点「添加并授权」在扩展页手势下完成 permissions.request + 动态注册。
import { copyTextToClipboard } from "../../src/client/dom.ts";
import { initExtStore } from "./ext-store.ts";
import { createPanel } from "./panel.ts";
import { removeCustomSitePermission, requestAndRegisterCustomSite } from "./site-permissions.ts";
import { normalizeHostname } from "./ext-prefs.ts";

void (async () => {
  const mount = document.getElementById("app");
  if (!mount) return;
  try {
    const handle = await initExtStore();
    const params = new URLSearchParams(location.search);
    const authHost = normalizeHostname(params.get("site") || "") || undefined;
    const panel = createPanel(
      handle.store,
      {
        insertLabel: "复制",
        currentHost: authHost,
        prefillCustomHost: authHost,
        onClose: () => window.close(),
        onInsert: async (text) => {
          const copied = await copyTextToClipboard(text, document);
          return copied
            ? { via: "clipboard", ok: true, degraded: false, message: "已复制到剪贴板，到对话页粘贴即可" }
            : { via: "none", ok: false, degraded: true, message: "复制失败，请在对话页用 💡 入口填入" };
        },
        requestCustomSite: async (host) => requestAndRegisterCustomSite(host),
        removeCustomSite: async (host) => removeCustomSitePermission(host),
      },
      handle.mirror,
    );
    handle.mirror.onError = (message) => panel.toast(`数据保存失败：${message}`, true);
    handle.onExternalReload(() => panel.refresh());
    mount.appendChild(panel.element);
    if (authHost) panel.openSettings();
  } catch {
    mount.textContent = "PromptBox 初始化失败：扩展存储不可用。";
  }
})();
