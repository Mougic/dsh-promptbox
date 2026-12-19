// ext-prefs.ts — v3.3 扩展偏好与交互判定纯函数（无 DOM / 无 chrome API，可单测）。
// 覆盖：设置迁移、站点开关与自定义域名、入口形态、点击外部判定、Esc 层级栈、
// 键盘快捷键、{{$selection}} 宏、邮件导出 mailto 构建、快捷菜单模型。
import { normalizeInlineTrigger } from "../../src/core/prompt-features.ts";

// 持久化键独立于 core UI prefs：旧设置（语言/隐藏收藏夹/位置）原样保留不迁移丢失，
// 新偏好缺失时用默认值（迁移 = 默认值合并，见 migrateExtPrefs）。

export const EXT_PREFS_KEY = "dsh.promptbox.ext.prefs.v1";

export type EntryMode = "icon-text" | "icon-only";

export interface ExtPrefs {
  /** 入口形态：图标+文字 / 仅图标 */
  entryMode: EntryMode;
  /** 点击面板外空白关闭（默认开） */
  closeOnOutside: boolean;
  /** 被用户关掉的默认 7 站点 id */
  disabledSites: string[];
  /** 用户授权的自定义站点主机名（已归一化小写、无协议/路径） */
  customSites: string[];
  /** 输入框内联唤起开关（B1，默认开，设置可关） */
  inlineEnabled: boolean;
  /** 内联唤起触发词（默认 //，可配置） */
  inlineTrigger: string;
  /** 全局 Profile 前缀开关（C7，默认关不打扰） */
  profileEnabled: boolean;
  profilePrefix: string;
  /** 重复卡检测开关（C7，默认关） */
  duplicateCheck: boolean;
}

export function defaultExtPrefs(): ExtPrefs {
  return {
    entryMode: "icon-text", closeOnOutside: true, disabledSites: [], customSites: [],
    inlineEnabled: true, inlineTrigger: "//",
    profileEnabled: false, profilePrefix: "", duplicateCheck: false,
  };
}

function cleanStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === "string" && item && !out.includes(item)) out.push(item);
  }
  return out;
}

/**
 * 旧设置迁移：任意历史/损坏数据 → 合法 ExtPrefs。
 * 旧版本没有此键（null）→ 全默认；字段类型不对逐项回退，不整包丢弃。
 * customSites 逐项归一化，非法域名丢弃（防把任意字符串当 host 注入）。
 */
export function migrateExtPrefs(raw: unknown): ExtPrefs {
  const base = defaultExtPrefs();
  let data: any = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch {
      return base;
    }
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return base;
  return {
    entryMode: data.entryMode === "icon-only" ? "icon-only" : "icon-text",
    closeOnOutside: data.closeOnOutside === false ? false : true,
    inlineEnabled: data.inlineEnabled === false ? false : true,
    inlineTrigger: normalizeInlineTrigger(data.inlineTrigger),
    profileEnabled: data.profileEnabled === true,
    profilePrefix: typeof data.profilePrefix === "string" ? data.profilePrefix.slice(0, 2000) : "",
    duplicateCheck: data.duplicateCheck === true,
    disabledSites: cleanStringList(data.disabledSites),
    customSites: [
      ...new Set(
        cleanStringList(data.customSites)
          .map((h) => normalizeHostname(h))
          .filter((h): h is string => Boolean(h)),
      ),
    ],
  };
}

export function loadExtPrefs(storage: { getItem(k: string): string | null }): ExtPrefs {
  try {
    return migrateExtPrefs(storage.getItem(EXT_PREFS_KEY));
  } catch {
    return defaultExtPrefs();
  }
}

export function saveExtPrefs(
  storage: { setItem(k: string, v: string): void },
  prefs: ExtPrefs,
): void {
  try {
    storage.setItem(EXT_PREFS_KEY, JSON.stringify(migrateExtPrefs(prefs)));
  } catch {
    /* 写失败不阻塞 UI */
  }
}

// ---------- 站点开关 / 自定义域名 ----------

/**
 * 归一化用户输入为纯主机名：接受 example.com、https://example.com/path、
 * *.example.com、example.com:8443。拒绝空、含空格/通配符残留、无点（除 localhost）、
 * IP 以外的非法字符。返回 null 表示非法（上层提示，不申请权限）。
 */
export function normalizeHostname(input: unknown): string | null {
  let text = String(input ?? "").trim().toLowerCase();
  if (!text) return null;
  text = text.replace(/^[a-z][a-z0-9+.-]*:\/\//, ""); // 去协议
  text = text.split(/[/?#]/)[0]; // 去路径/查询
  text = text.replace(/^\*\./, ""); // 去通配前缀
  text = text.replace(/:\d+$/, ""); // 去端口
  text = text.replace(/\.$/, ""); // 去尾点
  if (!text || text.includes("*") || /\s/.test(text)) return null;
  if (text === "localhost") return text;
  if (!text.includes(".")) return null;
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(text)) return null;
  if (text.length > 253) return null;
  return text;
}

/** 自定义站点 origin match pattern（https only，与 optional_host_permissions 口径一致） */
export function customSitePattern(host: string): string {
  return `https://${host}/*`;
}

/** 主机名是否命中自定义站点（含子域名，与默认站点后缀匹配口径一致） */
export function isCustomSiteHost(hostname: string, customSites: string[]): boolean {
  const host = String(hostname || "").toLowerCase();
  if (!host) return false;
  return customSites.some((site) => host === site || host.endsWith("." + site));
}

/**
 * 是否应在该主机注入入口（INV：未授权零注入）。
 * 默认站点：适配器命中且未被关掉；自定义站点：已在授权列表内。
 * 两者都不命中 → 不注入。
 */
export function shouldInject(args: {
  hostname: string;
  adapterId: string | null;
  prefs: ExtPrefs;
}): boolean {
  if (args.adapterId) return !args.prefs.disabledSites.includes(args.adapterId);
  return isCustomSiteHost(args.hostname, args.prefs.customSites);
}

export function toggleSiteDisabled(prefs: ExtPrefs, siteId: string): ExtPrefs {
  const disabled = prefs.disabledSites.includes(siteId)
    ? prefs.disabledSites.filter((id) => id !== siteId)
    : [...prefs.disabledSites, siteId];
  return { ...prefs, disabledSites: disabled };
}

export function addCustomSite(prefs: ExtPrefs, host: string): ExtPrefs {
  const normalized = normalizeHostname(host);
  if (!normalized || prefs.customSites.includes(normalized)) return prefs;
  return { ...prefs, customSites: [...prefs.customSites, normalized] };
}

export function removeCustomSite(prefs: ExtPrefs, host: string): ExtPrefs {
  return { ...prefs, customSites: prefs.customSites.filter((h) => h !== host) };
}

/** 动态注册 content script 的稳定 id（同一 host 恒定，防重复注册） */
export function customScriptId(host: string): string {
  let hash = 0;
  for (let i = 0; i < host.length; i++) hash = (hash * 31 + host.charCodeAt(i)) >>> 0;
  return `pb-custom-${hash.toString(36)}`;
}

// ---------- 点击外部关闭判定 ----------

/**
 * 点击外部判定（INV：面板/入口/菜单内点击不误关，外部点击才关）。
 * path 为事件 composedPath 的节点标识集合（上层把 entry/panelHost/menu 映射为标记），
 * 这里只做纯判定：路径含任一内部标记 → 不关；开关关闭 → 不关；面板未开 → 不关。
 */
export function shouldCloseOnOutside(args: {
  panelOpen: boolean;
  closeOnOutside: boolean;
  pathMarks: string[];
}): boolean {
  if (!args.panelOpen || !args.closeOnOutside) return false;
  const internal = ["entry", "panel", "menu"];
  return !args.pathMarks.some((mark) => internal.includes(mark));
}

// ---------- Esc 逐级层级栈 ----------

export type EscLayer = "menu" | "sheet" | "panel" | "none";

/**
 * Esc 逐级：菜单/下拉开着先关菜单；否则有 sheet 子界面退回列表；
 * 否则关整个面板。编辑未保存时 sheet 层先走放弃确认（confirm-discard），
 * 用户取消确认则停留在当前界面（不连带关面板）。
 */
export function escAction(args: {
  menuOpen: boolean;
  sheetKind: string;
  dirty: boolean;
}): "close-menu" | "confirm-discard" | "back" | "close-panel" {
  if (args.menuOpen) return "close-menu";
  if (args.sheetKind !== "list") return args.dirty ? "confirm-discard" : "back";
  return "close-panel";
}

// ---------- 键盘快捷键 Alt+Shift+P ----------

export function isToggleShortcut(event: {
  key?: string;
  altKey?: boolean;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
}): boolean {
  return Boolean(
    event.altKey &&
      event.shiftKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      String(event.key || "").toLowerCase() === "p",
  );
}

// ---------- 邮件导出（mailto + 下载附件） ----------

export const MAILTO_BODY_LIMIT = 1500;

/**
 * 构建 mailto 链接：主题 + 正文摘要（卡片数/分类数/说明附上刚下载文件）。
 * 正文截断到上限防 URL 过长唤起失败；完整数据在下载的 MD/JSON 附件里，不塞正文。
 */
export function buildMailto(args: {
  cardCount: number;
  categoryCount: number;
  version: string;
  locale?: "zh" | "en";
  bodyLimit?: number;
}): string {
  const en = args.locale === "en";
  const subject = en
    ? `PromptBox export v${args.version} (${args.cardCount} cards)`
    : `PromptBox 导出 v${args.version}（${args.cardCount} 张卡片）`;
  let body = en
    ? `PromptBox prompt library export.\nCards: ${args.cardCount}, categories: ${args.categoryCount}.\nThe full Markdown and JSON files were just downloaded — please attach them to this email before sending.`
    : `PromptBox 提示词库导出。\n卡片 ${args.cardCount} 张，分类 ${args.categoryCount} 个。\n完整的 Markdown 与 JSON 文件已下载到本机，请把刚下载的两个文件附到这封邮件再发送。`;
  const limit = args.bodyLimit ?? MAILTO_BODY_LIMIT;
  if (body.length > limit) body = body.slice(0, limit);
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

// ---------- 入口右键快捷菜单模型 ----------

export interface QuickMenuItem {
  id: string;
  label: string;
  kind: "card" | "action" | "separator";
}

/**
 * 入口右键快捷菜单：快捷区卡片直填（最多 8 张）+ 新增 + 设置 + 形态切换。
 * 纯模型构建，渲染与点击处理在 content.ts。
 */
export function buildQuickMenu(args: {
  quickCards: Array<{ id: string; title: string }>;
  entryMode: EntryMode;
  locale?: "zh" | "en";
  limit?: number;
}): QuickMenuItem[] {
  const en = args.locale === "en";
  const items: QuickMenuItem[] = args.quickCards
    .slice(0, args.limit ?? 8)
    .map((c) => ({ id: `card:${c.id}`, label: `⚡ ${c.title}`, kind: "card" as const }));
  if (items.length) items.push({ id: "sep", label: "", kind: "separator" });
  items.push(
    { id: "new", label: en ? "＋ New card" : "＋ 新增卡片", kind: "action" },
    { id: "settings", label: en ? "⚙ Settings" : "⚙ 设置", kind: "action" },
    {
      id: "toggle-entry-mode",
      label:
        args.entryMode === "icon-only"
          ? en
            ? "Show icon + label"
            : "切换为图标+文字"
          : en
            ? "Icon only"
            : "切换为仅图标",
      kind: "action",
    },
  );
  return items;
}
