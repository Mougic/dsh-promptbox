// context-menu.ts — 右键/长按菜单纯逻辑 + 浏览器页面右键「存为提示词卡片」。
//
// 两层菜单：
// 1. 面板内右键/长按菜单（卡片/分类链接）：菜单项生成、定位钳制为纯函数，
//    渲染与事件分发在 panel.ts；预置卡编辑/删除口径与 DSH 插件一致
//    （可编辑，编辑后 userModified 不再跟随升级；可删除，删除记入
//    dismissedPresetIds 不复活——均由 core Store 既有逻辑保证）。
// 2. 浏览器页面右键菜单：选中文本 → 存为提示词卡片。chrome.contextMenus
//    必须由 background（Chrome service worker / Firefox event page）注册与
//    处理点击，这是本扩展新增最小 background 的唯一原因；它只做这一件事，
//    不常驻、不联网、不读页面内容（选区文本由浏览器经菜单事件直接给出）。
import { BUILTIN_IDS } from "../../src/core/store.ts";

export const SAVE_SELECTION_MENU_ID = "promptbox-save-selection";
export const SAVE_SELECTION_MENU_TITLE = "存为提示词卡片";
/** 长按触发毫秒（入口拖动模式与卡片菜单共用口径） */
export const LONG_PRESS_MS = 400;
/** 长按期间移动超过此像素视为滚动/拖动意图，取消长按 */
export const LONG_PRESS_CANCEL_PX = 10;

export interface ContextMenuItem {
  id: string;
  label: string;
  danger?: boolean;
  separator?: boolean;
}

/** 卡片右键/长按菜单项（与 DSH 插件卡片菜单口径对齐，扩展面板已有功能子集） */
export function cardMenuItems(
  card: { pinned?: boolean },
  opts: { favorited: boolean },
): ContextMenuItem[] {
  return [
    { id: "preview", label: "预览" },
    { id: "edit", label: "编辑" },
    { id: "copy", label: "复制正文" },
    { id: "favorite", label: opts.favorited ? "取消收藏" : "收藏到快捷区" },
    { id: "pin", label: card.pinned ? "取消固定" : "固定" },
    { id: "sep", label: "", separator: true },
    { id: "delete", label: "删除", danger: true },
  ];
}

/** 分类/链接项右键菜单：仅挂了合法链接的分类有打开/复制，无链接返回空（不拦截原生菜单） */
export function categoryMenuItems(url: string | null): ContextMenuItem[] {
  if (!url) return [];
  return [
    { id: "open-link", label: "打开链接" },
    { id: "copy-url", label: "复制网址" },
  ];
}

/** 菜单定位钳制：以指针为左上角，越界时向左/上翻，始终完整落在视口内 */
export function clampMenuPosition(
  x: number,
  y: number,
  menuWidth: number,
  menuHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  margin = 8,
): { left: number; top: number } {
  const maxLeft = Math.max(margin, viewportWidth - menuWidth - margin);
  const maxTop = Math.max(margin, viewportHeight - menuHeight - margin);
  return {
    left: Math.min(Math.max(x, margin), maxLeft),
    top: Math.min(Math.max(y, margin), maxTop),
  };
}

/** 长按是否已被移动取消（位移超阈值 = 滚动/直接拖动意图） */
export function longPressCancelled(dx: number, dy: number, threshold = LONG_PRESS_CANCEL_PX): boolean {
  return Math.hypot(dx, dy) > threshold;
}

/** 长按计时是否到点 */
export function longPressElapsed(startedAt: number, now: number, ms = LONG_PRESS_MS): boolean {
  return now - startedAt >= ms;
}

/**
 * 选区文本 → 新卡片草稿：标题取首个非空行截断，正文为选区全文，
 * 分类落「新导入」（与导入/悬空卡校正口径一致）。空选区返回 null。
 */
export function selectionCardDraft(
  selectionText: string,
): { title: string; prompt: string; categoryId: string } | null {
  const prompt = String(selectionText || "").trim();
  if (!prompt) return null;
  const firstLine =
    prompt
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean) || prompt;
  const title = firstLine.length > 40 ? `${firstLine.slice(0, 40)}…` : firstLine;
  return { title, prompt, categoryId: BUILTIN_IDS.import };
}

/** 归一化后的右键菜单 API（Chrome contextMenus / Firefox menus 差异在此抹平） */
export interface ContextMenusApi {
  create(props: Record<string, any>): Promise<void> | void;
  removeAll(): Promise<void> | void;
  onClicked(cb: (info: any, tab?: any) => void): void;
  onInstalled(cb: () => void): void;
}

/**
 * 从全局命名空间取菜单 API：
 * - Chrome/Edge：chrome.contextMenus（回调式，重复 id 经 runtime.lastError 报错）
 * - Firefox：browser.menus（Promise 式）优先，browser.contextMenus 为其别名
 */
export function contextMenusApi(g: any = globalThis as any): ContextMenusApi | null {
  const ns = g.browser?.menus || g.browser?.contextMenus ? g.browser : g.chrome?.contextMenus ? g.chrome : null;
  if (!ns) return null;
  const menus = ns.menus || ns.contextMenus;
  if (!menus?.create || !menus?.onClicked) return null;
  const call = (fn: (...args: any[]) => any, ...args: any[]): Promise<void> =>
    new Promise((resolve, reject) => {
      try {
        const maybePromise = fn.call(menus, ...args, () => {
          const err = ns.runtime?.lastError;
          // 重复注册同 id 不是失败：菜单已存在即可用
          if (err && !/duplicate/i.test(String(err.message || err))) reject(new Error(err.message || "CONTEXT_MENU_ERROR"));
          else resolve();
        });
        if (maybePromise && typeof maybePromise.then === "function") {
          maybePromise.then(
            () => resolve(),
            (e: any) => (/duplicate/i.test(String(e?.message || e)) ? resolve() : reject(e)),
          );
        }
      } catch (e: any) {
        if (/duplicate/i.test(String(e?.message || e))) resolve();
        else reject(e);
      }
    });
  return {
    create: (props) => call(menus.create, props),
    removeAll: () => (menus.removeAll ? call(menus.removeAll) : Promise.resolve()),
    onClicked: (cb) => menus.onClicked.addListener(cb),
    onInstalled: (cb) => ns.runtime?.onInstalled?.addListener?.(cb),
  };
}

/** 注册「存为提示词卡片」菜单：仅选中文本时出现（contexts: selection） */
export async function registerSaveSelectionMenu(api: ContextMenusApi): Promise<void> {
  await api.removeAll();
  await api.create({
    id: SAVE_SELECTION_MENU_ID,
    title: SAVE_SELECTION_MENU_TITLE,
    contexts: ["selection"],
  });
}

export interface SaveSelectionDeps {
  /** 把草稿写入卡片库并落盘（background 注入 initExtStore 实现） */
  saveCard(draft: { title: string; prompt: string; categoryId: string }): Promise<void>;
}

/** 菜单点击处理：只认本扩展菜单项 + 非空选区，其余忽略。返回是否已存卡 */
export async function handleSaveSelectionClick(
  info: any,
  deps: SaveSelectionDeps,
): Promise<boolean> {
  if (!info || info.menuItemId !== SAVE_SELECTION_MENU_ID) return false;
  const draft = selectionCardDraft(info.selectionText || "");
  if (!draft) return false;
  await deps.saveCard(draft);
  return true;
}

/**
 * background 装配：注册菜单（安装/更新时 + 启动时各一次，removeAll 后重建防重复），
 * 点击时存卡。saveCard 由 background 入口注入，避免本文件耦合存储装配细节。
 */
export function initContextMenus(api: ContextMenusApi, deps: SaveSelectionDeps): void {
  const register = () => {
    void registerSaveSelectionMenu(api).catch(() => {
      /* 注册失败静默：面板内功能不受影响，下次安装/启动再试 */
    });
  };
  api.onInstalled(register);
  register();
  api.onClicked((info) => {
    void handleSaveSelectionClick(info, deps).catch(() => {
      /* 存卡失败静默：不向页面抛错，用户开面板未见新卡可重试 */
    });
  });
}
