// background.ts — 最小 background（Chrome service worker / Firefox event page）。
//
// 职责（v3.3）：
// 1. 页面右键「存为提示词卡片」（contextMenus 只能在 background 注册）；
// 2. 自定义站点动态注册同步：启动/安装/权限变化时把 scripting 注册表
//    与授权列表对齐（未授权零注入）；
// 3. 消息中转：content 请求打开授权页（permissions.request 需扩展页手势）、
//    移除自定义站点（撤销权限+注销）、键盘命令 Alt+Shift+P 转发到当前标签页；
// 4. 同步网络中转（v3.5.1）：配对/本地同步/GitHub fetch 在 background 执行
//    （扩展 Origin + host_permissions），面板 content script 不直发——直发时
//    Origin 是网页域名，会被 DSH host 白名单拒。只中转白名单目标
//    （loopback 同步路由 / api.github.com contents），见 sync-bridge.ts。
// 不读页面内容；选区文本由浏览器经菜单事件直接给出。
import { contextMenusApi, initContextMenus } from "./context-menu.ts";
import { initExtStore } from "./ext-store.ts";
import { loadExtPrefs } from "./ext-prefs.ts";
import {
  extNamespace,
  removeCustomSitePermission,
  syncCustomScripts,
} from "./site-permissions.ts";
import { SYNC_FETCH_MESSAGE, handleSyncFetch } from "./sync-bridge.ts";

const api = contextMenusApi();
if (api) {
  initContextMenus(api, {
    saveCard: async (draft) => {
      const handle = await initExtStore();
      handle.store.addCard({ ...draft, tags: [] });
      await handle.mirror.flush();
    },
  });
}

const ns = extNamespace();

async function syncFromStorage(): Promise<void> {
  try {
    const handle = await initExtStore();
    await syncCustomScripts(loadExtPrefs(handle.mirror).customSites);
  } catch {
    /* 存储不可用时静默，默认 7 站点静态注入不受影响 */
  }
}

if (ns) {
  try {
    ns.runtime?.onInstalled?.addListener(() => void syncFromStorage());
    ns.runtime?.onStartup?.addListener(() => void syncFromStorage());
    ns.permissions?.onAdded?.addListener(() => void syncFromStorage());
    ns.permissions?.onRemoved?.addListener(() => void syncFromStorage());
  } catch {
    /* 事件不可用时靠每次启动的下方同步兜底 */
  }
  void syncFromStorage();

  // 键盘命令（manifest commands Alt+Shift+P，可在浏览器扩展快捷键页改绑）：
  // 转发给当前标签页 content script 开关面板；页面未注入时静默。
  try {
    ns.commands?.onCommand?.addListener(async (command: string) => {
      if (command !== "toggle-panel") return;
      try {
        const tabs = await ns.tabs?.query?.({ active: true, currentWindow: true });
        const tabId = tabs?.[0]?.id;
        if (typeof tabId === "number") {
          await ns.tabs.sendMessage(tabId, { type: "promptbox:toggle-panel" }).catch(() => undefined);
        }
      } catch {
        /* 当前页未注入/无标签页时静默 */
      }
    });
  } catch {
    /* commands 不可用时 content 内 Alt+Shift+P 监听仍生效 */
  }

  try {
    ns.runtime?.onMessage?.addListener((message: any, _sender: any, sendResponse: any) => {
      if (message?.type === "promptbox:open-auth-page" && typeof message.host === "string") {
        // 打开扩展授权页（popup.html 带 host 参数），用户在该页手势下完成权限确认
        const url = ns.runtime.getURL(`popup.html?site=${encodeURIComponent(message.host)}`);
        const created = ns.tabs?.create?.({ url });
        if (created?.catch) created.catch(() => undefined);
        sendResponse?.({ ok: true });
        return false;
      }
      if (message?.type === "promptbox:remove-custom-site" && typeof message.host === "string") {
        void removeCustomSitePermission(message.host).then(() => sendResponse?.({ ok: true }));
        return true; // 异步响应
      }
      if (message?.type === SYNC_FETCH_MESSAGE && message.request) {
        void handleSyncFetch(message.request).then(
          (response) => sendResponse?.(response),
          () => sendResponse?.({ ok: false, code: "BACKGROUND_UNAVAILABLE" }),
        );
        return true; // 异步响应
      }
      if (message?.type === "promptbox:sync-custom-sites") {
        void syncFromStorage().then(() => sendResponse?.({ ok: true }));
        return true;
      }
      return false;
    });
  } catch {
    /* 消息通道不可用时 content 侧有降级提示 */
  }
}
