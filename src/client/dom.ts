// dom.ts — 与 DSH 页面打交道的全部「不确定之处」都收敛在这里。
// 原则：只做能力探测与最小 DOM 操作，任何一步失败都返回 null/false 让上层降级，
// 绝不因为宿主结构变化而抛错打断页面。
// 真实选择器无法在离线环境验证，因此每处都给出多级候选 + 自己的标记位（幂等）。

export const ENTRY_MARK = "data-promptbox-entry";
export const SAVE_MARK = "data-promptbox-save";
export const ROOT_MARK = "data-promptbox-root";

export interface Composer {
  el: HTMLElement;
  kind: "textarea" | "editable";
}

const TEXTAREA_SELECTOR = "textarea:not([data-promptbox-root])";
const EDITABLE_SELECTOR = '[contenteditable="true"], .ProseMirror[contenteditable]';

function isOwned(el: Element | null): boolean {
  return Boolean(el && el.closest && el.closest(`[${ROOT_MARK}]`));
}

function isVisible(el: Element | null): boolean {
  if (!el || !(el as HTMLElement).getBoundingClientRect) return false;
  const rect = (el as HTMLElement).getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

/**
 * 定位对话输入框。
 * 页面里可能有多个 textarea（搜索框、设置项），取「可见且最靠下」的那个：
 * 输入框永远在会话区底部，这条规则比任何 class 名都稳定。
 */
export function findComposer(doc: Document | null = typeof document === "undefined" ? null : document): Composer | null {
  if (!doc) return null;
  const candidates: Composer[] = [];
  for (const el of Array.from(doc.querySelectorAll<HTMLTextAreaElement>(TEXTAREA_SELECTOR))) {
    if (isOwned(el) || !isVisible(el) || el.readOnly || el.disabled) continue;
    candidates.push({ el, kind: "textarea" });
  }
  if (!candidates.length) {
    for (const el of Array.from(doc.querySelectorAll<HTMLElement>(EDITABLE_SELECTOR))) {
      if (isOwned(el) || !isVisible(el)) continue;
      candidates.push({ el, kind: "editable" });
    }
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => b.el.getBoundingClientRect().top - a.el.getBoundingClientRect().top);
  return candidates[0];
}

/** 入口按钮锚点：「AI 控制电脑」按钮右侧；找不到时退回输入框右上角浮层 */
export function findEntryAnchor(doc: Document | null = typeof document === "undefined" ? null : document): HTMLElement | null {
  if (!doc) return null;
  const byTestId = doc.querySelector<HTMLElement>('[data-testid="ai-control-computer"]');
  if (byTestId) return byTestId;
  const buttons = Array.from(doc.querySelectorAll<HTMLElement>("button"));
  const byText = buttons.find((b) => {
    const text = (b.textContent || "").trim();
    return /AI\s*控制电脑|Control (your )?computer|AI\s*control/i.test(text) && !isOwned(b);
  });
  return byText || null;
}

/** 快捷条锚点：输入框所在的完整控件组，快捷条插入其后，避免遮挡宿主按钮。 */
export function findComposerGroup(composer: HTMLElement): HTMLElement {
  const group = composer.parentElement?.closest<HTMLElement>(
    '[data-testid*="composer" i], [class*="composer" i], [class*="chat-input" i], [class*="input-area" i]',
  );
  return group || composer.parentElement || composer;
}

export function composerText(composer: Composer): string {
  const el = composer.el as HTMLTextAreaElement;
  if (composer.kind === "textarea") return el.value || "";
  return el.innerText || el.textContent || "";
}

export function composerIsEmpty(composer: Composer): boolean {
  return composerText(composer).trim() === "";
}

/**
 * 写入输入框。
 * textarea 用 setRangeText：进入原生撤销栈，Ctrl+Z 可还原（规格 1.2）。
 * contenteditable 用 execCommand("insertText")：同样进入编辑器自己的撤销栈；
 * 两者都不可用时才退回直接赋值（会丢撤销栈，但不至于什么都不发生）。
 */
export function insertIntoComposer(composer: Composer, text: string, mode: "replace" | "append"): { via: string; ok: boolean } {
  const el = composer.el as any;
  try {
    el.focus?.();
    if (composer.kind === "textarea") {
      if (typeof el.setRangeText === "function") {
        const start = mode === "replace" ? 0 : (el.selectionEnd ?? el.value.length);
        const end = mode === "replace" ? el.value.length : start;
        el.setRangeText(text, start, end, "end");
        el.dispatchEvent(new Event("input", { bubbles: true }));
        return { via: "setRangeText", ok: true };
      }
      el.value = mode === "replace" ? text : (el.value || "") + text;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return { via: "assign", ok: true };
    }
    const doc: Document | null = el.ownerDocument;
    if (doc && typeof doc.execCommand === "function") {
      if (mode === "replace") doc.execCommand("selectAll", false);
      const done = doc.execCommand("insertText", false, text);
      if (done) return { via: "execCommand", ok: true };
    }
    el.textContent = mode === "replace" ? text : (el.textContent || "") + text;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return { via: "assign", ok: true };
  } catch {
    return { via: "none", ok: false };
  }
}

/** 取消息正文：优先 data-message-id 容器，其次向上找最大的文本块 */
export function readMessageText(node: Element | null): string {
  if (!node) return "";
  const holder =
    (node.closest && (node.closest("[data-message-id]") as HTMLElement)) ||
    (node.closest && (node.closest('[data-testid*="message"]') as HTMLElement)) ||
    (node.parentElement as HTMLElement) ||
    (node as HTMLElement);
  const text = (holder.innerText || holder.textContent || "").trim();
  return text.length > 8000 ? text.slice(0, 8000) : text;
}

/** 找到消息操作行里「复制」按钮，供另存为按钮定位 */
export function findCopyButton(root: ParentNode): HTMLElement | null {
  const direct = root.querySelector<HTMLElement>(
    'button[aria-label*="复制"], button[title*="复制"], button[aria-label*="Copy" i], button[title*="Copy" i]',
  );
  if (direct) return direct;
  const buttons = Array.from(root.querySelectorAll<HTMLElement>("button"));
  return buttons.find((b) => /复制|copy/i.test(`${b.getAttribute("aria-label") || ""}${b.getAttribute("title") || ""}${b.textContent || ""}`)) || null;
}
