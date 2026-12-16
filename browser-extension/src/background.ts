// background.ts — 最小 background（Chrome service worker / Firefox event page）。
//
// 唯一职责：注册浏览器页面右键菜单「存为提示词卡片」（选中文本时出现），
// 点击后把选区存入扩展本地卡片库（分类「新导入」），下次开面板可见。
// 选区文本由浏览器经菜单事件直接给出，本脚本不读页面内容、不联网、
// 不常驻监听页面；其余功能仍在 content script / popup 内完成。
// 取舍：chrome.contextMenus 只能在 background 注册与处理点击，为此引入
// 最小 background；存卡复用 initExtStore 同一数据层，落盘 await flush
// 防 service worker 提前休眠丢写。面板已打开时经 storage.onChanged
// 外部变更同步刷新（revision 口径与跨标签页一致）。
import { contextMenusApi, initContextMenus } from "./context-menu.ts";
import { initExtStore } from "./ext-store.ts";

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
