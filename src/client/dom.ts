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
 * 计算写入后的全文（纯函数，供测试）。
 * replace：全文即新文本。append：追加到真末尾；原文非空且不以换行结尾时，
 * 在追加文本前加一个 "\n" 分隔，避免与原文最后一行粘连。
 */
export function composeInsertText(existing: string, text: string, mode: "replace" | "append"): string {
  if (mode === "replace") return text;
  if (!text) return existing;
  if (!existing) return text;
  return existing.endsWith("\n") || existing.endsWith("\r") ? existing + text : existing + "\n" + text;
}

/**
 * 计算「替换」后的全文（纯函数，供测试）。
 * 只有合法的手动选区（0 <= selStart < selEnd <= existing.length）才只替换选区部分，
 * 选区前后的原文保留；光标（selStart === selEnd）、无选区（负数）或越界一律全量替换。
 */
export function computeReplaceResult(existing: string, text: string, selStart: number, selEnd: number): string {
  if (
    Number.isInteger(selStart) && Number.isInteger(selEnd) &&
    selStart >= 0 && selEnd > selStart && selEnd <= existing.length
  ) {
    return existing.slice(0, selStart) + text + existing.slice(selEnd);
  }
  return text;
}

/** 打开面板/弹窗前对主输入框选区的快照：面板抢焦点后选区会丢，插入时靠它还原。 */
export interface ComposerSelection {
  /** 快照对应的输入框元素；插入时元素已换则快照作废 */
  el: HTMLElement;
  kind: "textarea" | "editable";
  /** true = 用户手动选中了一段（非光标）；false = 无手动选区，替换按全量 */
  manual: boolean;
  /** 文本偏移（manual 时有效，否则 -1） */
  start: number;
  end: number;
  /** 快照时全文长度；插入时长度变了说明偏移已不可信，退回全量 */
  textLength: number;
  /** contenteditable 的 Range 克隆（能还原就优先用它，偏移只是兜底/校验） */
  range: Range | null;
  /** 手动选中的原文；插入时用它校验/重定位偏移，避免文本变化后误替换 */
  selectedText?: string;
}

/**
 * 快照主输入框当前选区。必须在面板/弹窗抢焦点之前调用。
 * textarea 记 selectionStart/End；contenteditable 记 Range 克隆 + 文本偏移；
 * 选区不在输入框内、只是光标、或 API 不可用时 manual=false（全量替换）。
 */
export function snapshotComposerSelection(composer: Composer): ComposerSelection {
  const el = composer.el as any;
  const base: ComposerSelection = {
    el: composer.el, kind: composer.kind, manual: false,
    start: -1, end: -1, textLength: composerText(composer).length, range: null,
  };
  try {
    if (composer.kind === "textarea") {
      const start = el.selectionStart;
      const end = el.selectionEnd;
      if (typeof start === "number" && typeof end === "number" && end > start) {
        return { ...base, manual: true, start, end, selectedText: composerText(composer).slice(start, end) };
      }
      return base;
    }
    const doc: Document | null = el.ownerDocument;
    const sel: Selection | null = doc?.getSelection?.() ?? doc?.defaultView?.getSelection?.() ?? null;
    if (!doc || !sel || !sel.rangeCount || sel.isCollapsed) return base;
    const range = sel.getRangeAt(0);
    const anchor = range.commonAncestorContainer;
    if (anchor !== el && !el.contains?.(anchor)) return base;
    const start = textOffsetWithin(el, range.startContainer, range.startOffset);
    const end = textOffsetWithin(el, range.endContainer, range.endOffset);
    if (start < 0 || end <= start) return base;
    return {
      ...base, manual: true, start, end,
      range: typeof range.cloneRange === "function" ? range.cloneRange() : null,
      selectedText: range.toString(),
    };
  } catch {
    return base;
  }
}

/** 节点位置 → 输入框全文中的文本偏移；算不出返回 -1 */
function textOffsetWithin(el: any, node: Node, offset: number): number {
  try {
    const doc: Document | null = el.ownerDocument;
    if (!doc || typeof doc.createRange !== "function") return -1;
    const pre = doc.createRange();
    pre.selectNodeContents(el);
    pre.setEnd(node, offset);
    return pre.toString().length;
  } catch {
    return -1;
  }
}

/**
 * 把快照选区重定位到当前全文（纯函数，供测试）。
 * 原偏移处仍是选中原文时直接用；全文长度变化但选中原文在新全文中唯一出现时，
 * 用唯一出现位置；多处出现或找不到则返回 null，上层退回全量替换，绝不猜。
 */
export function resolveSelectionOffsets(
  existing: string,
  snapshot: Pick<ComposerSelection, "manual" | "start" | "end" | "selectedText"> | null | undefined,
): { start: number; end: number } | null {
  if (!snapshot?.manual) return null;
  const { start, end, selectedText } = snapshot;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start) return null;
  if (typeof selectedText === "string" && selectedText) {
    if (existing.slice(start, end) === selectedText) return { start, end };
    const first = existing.indexOf(selectedText);
    if (first < 0 || existing.indexOf(selectedText, first + 1) >= 0) return null;
    return { start: first, end: first + selectedText.length };
  }
  return end <= existing.length ? { start, end } : null;
}

/** 快照在插入时是否仍可信：同一元素、手动选区、且能重定位到当前全文 */
function usableSelection(
  composer: Composer,
  snapshot: ComposerSelection | null | undefined,
  existing: string,
): ComposerSelection | null {
  if (!snapshot || !snapshot.manual) return null;
  if (snapshot.el !== composer.el || snapshot.kind !== composer.kind) return null;
  const offsets = resolveSelectionOffsets(existing, snapshot);
  if (!offsets) return null;
  return { ...snapshot, ...offsets, textLength: existing.length };
}

/** 校验用宽松比较：contenteditable 的 innerText 会吞尾换行、把 nbsp 显示成空格 */
function sameComposerText(a: string, b: string): boolean {
  const norm = (s: string) => s.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ").replace(/\n+$/, "");
  return norm(a) === norm(b);
}

/**
 * 填入校验规范化：宿主富文本编辑器常把 Markdown 渲染/重排后再读回
 * （**加粗**→加粗、# 标题→标题、- 列表→• 列表、链接只剩文字、空白合并、
 * 智能引号/破折号替换）。两侧同口径规范化后比较，避免「已填入却报失败」。
 * 规范化只用于判定在场，不改写实际填入内容。
 */
export function normalizeForInsertCheck(text: string): string {
  const lines = String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u00a0\u200b-\u200d\ufeff]/g, " ")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[—–]/g, "-")
    .replace(/…/g, "...")
    .split("\n")
    .map((line) => line
      .replace(/^\s{0,3}#{1,6}\s+/, "")          // ATX 标题
      .replace(/^\s*>\s?/, "")                    // 引用
      .replace(/^\s*(?:[-*+]|[•·])\s+/, "")       // 无序列表（渲染后常变 •）
      .replace(/^\s*\d+[.)]\s+/, "")              // 有序列表
      .replace(/^\s*\[(?: |x|X)\]\s+/, "")        // 任务列表勾选框
      .replace(/^[☐☑✓]\s*/, "")
      .replace(/^\s*\|?[\s:|-]+\|?\s*$/, ""));    // 表格分隔行
  return lines.join("\n")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")     // 图片只剩 alt
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")      // 链接只剩文字
    .replace(/(\*\*|__|~~|`+|\*|_)/g, "")         // 行内标记
    .replace(/[•·]/g, "")                         // 列表渲染出的项目符号
    .replace(/\|/g, " ")                          // 表格竖线
    .replace(/\s+/g, "");                         // 空白差异全部容忍
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let from = 0;
  for (;;) {
    const at = haystack.indexOf(needle, from);
    if (at < 0) return count;
    count += 1;
    from = at + needle.length;
  }
}

/**
 * 判定插入文本是否已在输入框中（规范化包含判定）：
 * 1) 预期全文规范化后在实际全文中出现 → 在场；
 * 2) 否则看插入片段：规范化后出现次数比填入前多 → 在场
 *    （追加同文时旧文本里已有一次，不能误判新的一次已写入）。
 * existingBefore 缺省时片段出现即算在场。
 */
export function insertedTextPresent(
  actual: string,
  inserted: string,
  expectedFull?: string,
  existingBefore?: string,
): boolean {
  const actualNorm = normalizeForInsertCheck(actual);
  if (expectedFull !== undefined) {
    const expectedNorm = normalizeForInsertCheck(expectedFull);
    if (expectedNorm && actualNorm.includes(expectedNorm)) return true;
    if (!expectedNorm && !normalizeForInsertCheck(inserted)) return true;
  }
  const insertedNorm = normalizeForInsertCheck(inserted);
  if (!insertedNorm) return true;
  const nowCount = countOccurrences(actualNorm, insertedNorm);
  if (!nowCount) return false;
  if (existingBefore === undefined) return true;
  return nowCount > countOccurrences(normalizeForInsertCheck(existingBefore), insertedNorm);
}

/** 延迟复检用：读当前输入框全文（innerText/textContent/value 任一）判定插入文本在场 */
export function composerContainsInserted(
  composer: Composer,
  inserted: string,
  existingBefore?: string,
): boolean {
  const el = composer.el as any;
  const candidates = composer.kind === "textarea"
    ? [el.value || ""]
    : [composerText(composer), el.textContent || ""];
  return candidates.some((actual) => insertedTextPresent(actual, inserted, undefined, existingBefore));
}

function selectionOf(el: any): { doc: Document; sel: Selection } | null {
  const doc: Document | null = el.ownerDocument;
  const sel: Selection | null = doc?.getSelection?.() ?? doc?.defaultView?.getSelection?.() ?? null;
  return doc && sel ? { doc, sel } : null;
}

/** 把 contenteditable 的选区移到内容末尾（append 前置）；API 不可用返回 false 让上层降级 */
function moveSelectionToEnd(el: any): boolean {
  const found = selectionOf(el);
  if (!found || typeof found.doc.createRange !== "function") return false;
  const range = found.doc.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  found.sel.removeAllRanges();
  found.sel.addRange(range);
  return true;
}

/** 按文本偏移在 contenteditable 里重建选区（Range 克隆失效时的兜底） */
function selectByOffsets(el: any, start: number, end: number): boolean {
  const found = selectionOf(el);
  if (!found || typeof found.doc.createRange !== "function") return false;
  // 收集全部文本节点，按偏移定位起止点
  const nodes: any[] = [];
  const walk = (node: any) => {
    if (node.nodeType === 3) nodes.push(node);
    for (const child of Array.from(node.childNodes || [])) walk(child);
  };
  walk(el);
  const locate = (offset: number): [any, number] | null => {
    let rest = offset;
    for (const node of nodes) {
      const len = (node.textContent || "").length;
      if (rest <= len) return [node, rest];
      rest -= len;
    }
    return nodes.length ? [nodes[nodes.length - 1], (nodes[nodes.length - 1].textContent || "").length] : null;
  };
  const from = locate(start);
  const to = locate(end);
  if (!from || !to) return false;
  const range = found.doc.createRange();
  range.setStart(from[0], from[1]);
  range.setEnd(to[0], to[1]);
  found.sel.removeAllRanges();
  found.sel.addRange(range);
  return true;
}

/** 还原快照选区（手动选区）或全选（全量替换）；成功返回 true */
function restoreSelection(el: any, snapshot: ComposerSelection | null): boolean {
  const found = selectionOf(el);
  if (snapshot?.range && found) {
    try {
      const range = snapshot.range.cloneRange();
      const anchor = range.commonAncestorContainer;
      if (anchor === el || el.contains?.(anchor)) {
        found.sel.removeAllRanges();
        found.sel.addRange(range);
        return true;
      }
    } catch {
      /* Range 已失效，走偏移兜底 */
    }
  }
  if (snapshot && selectByOffsets(el, snapshot.start, snapshot.end)) return true;
  if (snapshot) return false; // 有手动选区却还原不了：宁可降级赋值，也不误伤全文
  // 全量：优先 selectNodeContents（不依赖 execCommand 的焦点语义），失败再试 selectAll
  if (found && typeof found.doc.createRange === "function") {
    try {
      const range = found.doc.createRange();
      range.selectNodeContents(el);
      found.sel.removeAllRanges();
      found.sel.addRange(range);
      return true;
    } catch {
      /* 继续试 selectAll */
    }
  }
  const doc: Document | null = el.ownerDocument;
  return Boolean(doc && typeof doc.execCommand === "function" && doc.execCommand("selectAll", false));
}

/**
 * innerText 与 textContent 任一判定写入生效：
 * 先严格宽松相等，再规范化包含判定（宿主规范化/重渲染 Markdown 后仍算成功）。
 */
function editableMatches(
  composer: Composer,
  expected: string,
  inserted: string,
  existingBefore: string,
): boolean {
  const el = composer.el as any;
  return [composerText(composer), el.textContent || ""].some((actual) =>
    sameComposerText(actual, expected) ||
    insertedTextPresent(actual, inserted, expected, existingBefore));
}

function dispatchInsertEvents(el: any, expected: string): void {
  // beforeinput 让框架型编辑器（ProseMirror/React）有机会按插入处理；不可用时退回普通 Event
  try {
    const Ctor = (globalThis as any).InputEvent;
    el.dispatchEvent(
      typeof Ctor === "function"
        ? new Ctor("beforeinput", { bubbles: true, cancelable: true, inputType: "insertText", data: expected })
        : new Event("beforeinput", { bubbles: true, cancelable: true }),
    );
  } catch {
    /* 派发失败不阻断赋值 */
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

/**
 * 受控组件（React 等）会拦截普通 value 赋值并在重渲染时回滚；
 * 用原型链上的原生 setter 写入，再派发 input，框架才能感知变化。
 */
function assignTextareaValue(el: any, value: string): void {
  try {
    const proto = Object.getPrototypeOf(el);
    const setter = proto && Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (typeof setter === "function") {
      setter.call(el, value);
      return;
    }
  } catch {
    /* 落到普通赋值 */
  }
  el.value = value;
}

export interface InsertResult {
  via: string;
  ok: boolean;
  /** true = 原生撤销栈路径未生效，已降级为直接赋值（上层须如实提示） */
  degraded: boolean;
}

/**
 * 写入输入框。
 * replace：有可信的手动选区快照时只替换选区部分，无手动选区（光标/未选）全量替换；
 * append：追加到真末尾 + 换行分隔，不看光标位置。
 * 优先走原生撤销栈路径（textarea setRangeText / contenteditable 还原选区后 execCommand
 * insertText，Ctrl+Z 可还原）；写入后校验全文是否等于预期，未生效（面板抢焦点后
 * execCommand 静默失效是 v2.8 真机故障）自动降级为直接赋值 + beforeinput/input 事件，
 * 并以 degraded=true 如实上报，绝不假装成功。
 */
export function insertIntoComposer(
  composer: Composer,
  text: string,
  mode: "replace" | "append",
  snapshot?: ComposerSelection | null,
  cursorOffset?: number | null,
): InsertResult {
  const el = composer.el as any;
  try {
    const existing = composerText(composer);
    const sel = mode === "replace" ? usableSelection(composer, snapshot, existing) : null;
    const expected = mode === "append"
      ? composeInsertText(existing, text, "append")
      : computeReplaceResult(existing, text, sel ? sel.start : -1, sel ? sel.end : -1);
    // {cursor} 落点：插入文本内偏移 → 全文偏移（append 含分隔符、选区替换含选区起点）
    const insertStart = mode === "append"
      ? expected.length - text.length
      : sel ? sel.start : 0;
    const finalCursor = cursorOffset == null
      ? null
      : Math.max(0, Math.min(expected.length, insertStart + cursorOffset));
    const placeTextareaCursor = () => {
      if (finalCursor === null) return;
      try { el.setSelectionRange?.(finalCursor, finalCursor); } catch { /* 忽略 */ }
    };
    el.focus?.();

    if (composer.kind === "textarea") {
      if (typeof el.setRangeText === "function") {
        if (mode === "append") {
          // 追加块 = 全文结果去掉原文前缀（即分隔符 + text），插入点钉死在真末尾
          el.setRangeText(expected.slice(existing.length), existing.length, existing.length, "end");
        } else if (sel) {
          el.setRangeText(text, sel.start, sel.end, "end");
        } else {
          el.setRangeText(text, 0, existing.length, "end");
        }
        dispatchInsertEvents(el, mode === "append" ? expected.slice(existing.length) : text);
        if (sameComposerText(el.value || "", expected) ||
          insertedTextPresent(el.value || "", text, expected, existing)) {
          placeTextareaCursor();
          return { via: "setRangeText", ok: true, degraded: false };
        }
        // setRangeText 未生效（受控组件拦截等）：降级赋值
      }
      assignTextareaValue(el, expected);
      try { el.setSelectionRange?.(finalCursor ?? expected.length, finalCursor ?? expected.length); } catch { /* 忽略 */ }
      dispatchInsertEvents(el, expected);
      return {
        via: "assign",
        ok: sameComposerText(el.value || "", expected) ||
          insertedTextPresent(el.value || "", text, expected, existing),
        degraded: true,
      };
    }

    const doc: Document | null = el.ownerDocument;
    if (doc && typeof doc.execCommand === "function") {
      const chunk = mode === "append" ? expected.slice(existing.length) : text;
      const positioned = mode === "append" ? moveSelectionToEnd(el) : restoreSelection(el, sel);
      if (positioned && doc.execCommand("insertText", false, chunk)) {
        if (editableMatches(composer, expected, text, existing)) {
          if (finalCursor !== null) selectByOffsets(el, finalCursor, finalCursor);
          return { via: "execCommand", ok: true, degraded: false };
        }
        // execCommand 返回 true 却没改文本（焦点不在编辑器）：落到降级赋值
      }
    }
    el.textContent = expected;
    dispatchInsertEvents(el, expected);
    if (finalCursor !== null) selectByOffsets(el, finalCursor, finalCursor);
    return { via: "assign", ok: editableMatches(composer, expected, text, existing), degraded: true };
  } catch {
    return { via: "none", ok: false, degraded: false };
  }
}

/**
 * 剪贴板兜底：优先 Clipboard API，权限/焦点不满足时退回临时 textarea + execCommand。
 * 返回是否真的复制成功，上层据此提示「已复制请粘贴」或失败，绝不假装成功。
 */
export async function copyTextToClipboard(
  text: string,
  doc: Document | null = typeof document === "undefined" ? null : document,
): Promise<boolean> {
  const value = String(text ?? "");
  try {
    const clipboard = (doc as any)?.defaultView?.navigator?.clipboard || (globalThis as any).navigator?.clipboard;
    if (clipboard?.writeText) {
      await clipboard.writeText(value);
      return true;
    }
  } catch {
    /* 继续走 execCommand 兜底 */
  }
  if (!doc?.body || typeof doc.execCommand !== "function") return false;
  const area = doc.createElement("textarea");
  area.value = value;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  area.style.pointerEvents = "none";
  (doc.body as any).appendChild ? doc.body.appendChild(area) : (doc.body as any).append(area);
  try {
    area.focus?.();
    area.select();
    return Boolean(doc.execCommand("copy"));
  } catch {
    return false;
  } finally {
    area.remove();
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
