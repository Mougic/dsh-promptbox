// inject.ts — 站点输入框定位、入口注入决策与填入执行（content script 的可测核心）。
// 填入本身复用 src/client/dom.ts 的选区快照/替换追加/规范化校验/剪贴板兜底，
// 本层只负责：按适配器配置找输入框、决定入口锚定还是浮层、填入失败时降级剪贴板。
// 找不到输入框绝不抛错、不刷屏：浮层入口常驻，选中卡片走剪贴板兜底。
import {
  composerContainsInserted,
  copyTextToClipboard,
  findComposer,
  insertIntoComposer,
  type Composer,
  type ComposerSelection,
} from "../../src/client/dom.ts";
import type { SiteAdapter } from "./sites.ts";

function isVisible(el: any): boolean {
  if (!el || typeof el.getBoundingClientRect !== "function") return true; // 无法测量时不误杀
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function kindOf(el: any): "textarea" | "editable" {
  return String(el?.tagName || "").toUpperCase() === "TEXTAREA" ? "textarea" : "editable";
}

function usable(el: any): boolean {
  if (!el || !isVisible(el)) return false;
  if (el.disabled || el.readOnly) return false;
  // 不把 PromptBox 自己面板里的输入框当成站点输入框
  if (typeof el.closest === "function" && el.closest("[data-promptbox-root]")) return false;
  return true;
}

/**
 * 按适配器选择器候选找输入框：逐个选择器取第一个可见可用元素；
 * 全部落空时退回 client/dom 的通用探测（可见且最靠下的 textarea/contenteditable）；
 * 仍找不到返回 null，上层降级浮层入口 + 剪贴板。
 */
export function findSiteComposer(doc: Document, adapter: SiteAdapter): Composer | null {
  for (const selector of adapter.composerSelectors) {
    let nodes: any[] = [];
    try {
      nodes = Array.from(doc.querySelectorAll(selector));
    } catch {
      continue; // 选择器在该浏览器不合法时跳过，不报错
    }
    const el = nodes.find(usable);
    if (el) return { el, kind: kindOf(el) };
  }
  try {
    return findComposer(doc);
  } catch {
    return null;
  }
}

/** 按适配器锚点候选找注入锚点；找不到返回 null（锚定输入框父级或浮层） */
export function findAnchor(doc: Document, adapter: SiteAdapter): HTMLElement | null {
  for (const selector of adapter.anchorSelectors) {
    try {
      const el = Array.from(doc.querySelectorAll(selector)).find(isVisible);
      if (el) return el as HTMLElement;
    } catch {
      continue;
    }
  }
  return null;
}

export type EntryMode = "anchored" | "floating";

/** 入口模式决策：有输入框或锚点就锚定在输入框旁，否则右下角浮层常驻 */
export function decideEntryMode(composer: Composer | null, anchor: HTMLElement | null): EntryMode {
  return composer || anchor ? "anchored" : "floating";
}

export interface InsertOutcome {
  /** composer=已填入输入框；clipboard=已复制待粘贴；none=两者都失败 */
  via: "composer" | "clipboard" | "none";
  ok: boolean;
  /** true=走了直接赋值降级路径（撤销栈不可用），上层须如实提示 */
  degraded: boolean;
  message: string;
}

/**
 * 执行一次填入：有输入框先填入（手动选区只换选区、无选区全量替换、append 追加，
 * 语义全部来自 dom.ts insertIntoComposer）；填入校验未通过或无输入框时
 * 降级复制到剪贴板。copyFn 可注入便于单测，默认 dom.ts 的剪贴板兜底。
 */
export async function attemptInsert(opts: {
  composer: Composer | null;
  text: string;
  mode: "replace" | "append";
  snapshot?: ComposerSelection | null;
  copyFn?: (text: string) => Promise<boolean>;
  doc?: Document;
}): Promise<InsertOutcome> {
  const { composer, text, mode, snapshot } = opts;
  if (composer) {
    const result = insertIntoComposer(composer, text, mode, snapshot);
    if (result.ok) {
      return {
        via: "composer",
        ok: true,
        degraded: result.degraded,
        message: result.degraded ? "已填入（降级赋值，Ctrl+Z 可能无法撤销）" : "已填入输入框",
      };
    }
  }
  const copy = opts.copyFn || ((t: string) => copyTextToClipboard(t, opts.doc));
  let copied = false;
  try {
    copied = await copy(text);
  } catch {
    copied = false;
  }
  if (copied) {
    return {
      via: "clipboard",
      ok: true,
      degraded: true,
      message: composer ? "填入未生效，已复制到剪贴板，请粘贴" : "未找到输入框，已复制到剪贴板，请粘贴",
    };
  }
  return { via: "none", ok: false, degraded: true, message: "填入失败，剪贴板也不可用" };
}

/**
 * 延迟复检：框架型编辑器可能异步回滚填入内容。填入后短暂等待再验在场，
 * 被回滚则补走剪贴板兜底并返回新结果；仍在场返回 null（无需打扰用户）。
 */
export async function recheckInserted(opts: {
  composer: Composer;
  text: string;
  existingBefore?: string;
  copyFn?: (text: string) => Promise<boolean>;
  doc?: Document;
}): Promise<InsertOutcome | null> {
  let present = false;
  try {
    present = composerContainsInserted(opts.composer, opts.text, opts.existingBefore);
  } catch {
    present = false;
  }
  if (present) return null;
  const copy = opts.copyFn || ((t: string) => copyTextToClipboard(t, opts.doc));
  let copied = false;
  try {
    copied = await copy(opts.text);
  } catch {
    copied = false;
  }
  return copied
    ? { via: "clipboard", ok: true, degraded: true, message: "输入框内容被页面还原，已复制到剪贴板，请粘贴" }
    : { via: "none", ok: false, degraded: true, message: "填入被页面还原，剪贴板也不可用" };
}
