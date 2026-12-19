// prompt-features.ts — 阶段2 新语义的纯逻辑单一来源（无 DOM，DSH 与扩展共用）。
// 覆盖：输入框内联唤起触发判定、{cursor} 光标落点、必填变量拦截、
// 全局 Profile 前缀、秘密注释剥离、重复卡检测、字数/Token 估算。
// 两边 UI 只做事件/DOM 适配，语义判定全在这里，避免双实现漂移。

// ---------- 内联唤起（B1） ----------

/** 归一化触发词：去空白、限 1–8 字、无内部空白；非法回退默认 // */
export function normalizeInlineTrigger(raw: unknown): string {
  const text = String(raw ?? "").trim();
  if (!text || text.length > 8 || /\s/.test(text)) return "//";
  return text;
}

export interface InlineTriggerHit {
  /** 触发词在全文中的起始偏移 */
  start: number;
  /** 触发词之后、光标之前的查询串（可为空） */
  query: string;
}

/**
 * 判定光标前文本是否构成内联唤起：触发词须位于行首/文首或空白之后
 * （http:// 这类词内 // 不触发），查询串不含换行、长度 ≤40。
 * 取最后一个触发词位置，避免草稿里更早的 // 误触发。
 */
export function detectInlineTrigger(textBeforeCursor: string, triggerRaw: unknown): InlineTriggerHit | null {
  const trigger = normalizeInlineTrigger(triggerRaw);
  const text = String(textBeforeCursor ?? "");
  const at = text.lastIndexOf(trigger);
  if (at < 0) return null;
  const before = at === 0 ? "" : text[at - 1];
  if (before && !/\s/.test(before)) return null;
  const query = text.slice(at + trigger.length);
  if (query.includes("\n") || query.length > 40) return null;
  // 查询串以空白结尾说明用户已打完词继续写正文，不再唤起
  if (query && /\s$/.test(query)) return null;
  return { start: at, query };
}

/** 内联插入：用填入文本替换触发词+查询串，返回新全文与光标偏移（草稿其余部分原样保留） */
export function applyInlineInsert(
  draft: string,
  hit: InlineTriggerHit,
  triggerRaw: unknown,
  inserted: string,
  cursorOffsetInInserted?: number | null,
): { text: string; cursor: number } {
  const trigger = normalizeInlineTrigger(triggerRaw);
  const end = hit.start + trigger.length + hit.query.length;
  const text = draft.slice(0, hit.start) + inserted + draft.slice(end);
  const inner = cursorOffsetInInserted == null
    ? inserted.length
    : Math.max(0, Math.min(inserted.length, cursorOffsetInInserted));
  return { text, cursor: hit.start + inner };
}

/** 键盘选卡步进：环形、空列表 -1（与 logic.stepIndex 同口径，内联/面板共用） */
export function pickerStep(current: number, length: number, delta: number): number {
  if (length <= 0) return -1;
  if (current < 0) return delta > 0 ? 0 : length - 1;
  return (current + delta + length) % length;
}

// ---------- {cursor} 光标落点宏（B9） ----------

const CURSOR_RE = /\{cursor\}|\{\{\s*\$cursor\s*\}\}/g;

/**
 * 提取光标落点：第一个 {cursor}（或 {{$cursor}}）决定落点，其余全部移除。
 * 无宏时 offset=null（光标落填入文本末尾，与旧行为一致）。
 */
export function extractCursor(text: string): { text: string; offset: number | null } {
  const raw = String(text ?? "");
  let offset: number | null = null;
  let removed = 0;
  const out = raw.replace(CURSOR_RE, (whole, ...args: any[]) => {
    const at = args[args.length - 2] as number;
    if (offset === null) offset = at - removed;
    removed += whole.length;
    return "";
  });
  return { text: out, offset };
}

export function hasCursorMacro(text: string): boolean {
  return /\{cursor\}|\{\{\s*\$cursor\s*\}\}/.test(String(text ?? ""));
}

// ---------- 秘密注释（C7）：填入/复制时剥离，卡片原文保留 ----------

// 语法：<!-- secret: 任意内容 --> / <!-- 秘密：任意内容 -->（可跨行）
const SECRET_COMMENT_RE = /<!--\s*(?:secret|private|秘密|私密)\s*[:：][\s\S]*?-->/gi;

/** 剥离秘密注释；连带吃掉注释独占一行时留下的空行，不改动其余正文 */
export function stripSecretComments(text: string): string {
  return String(text ?? "")
    .replace(SECRET_COMMENT_RE, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n");
}

export function hasSecretComment(text: string): boolean {
  return /<!--\s*(?:secret|private|秘密|私密)\s*[:：]/i.test(String(text ?? ""));
}

// ---------- 全局 Profile 前缀（C7） ----------

/**
 * 给填入文本加全局 Profile 前缀：开关关/前缀空/已带前缀时原样返回（幂等）。
 * 前缀与正文间补空行（前缀已以换行结尾则不重复补）。
 */
export function applyProfilePrefix(text: string, profile: string, enabled: boolean): string {
  const body = String(text ?? "");
  const head = String(profile ?? "").trim();
  if (!enabled || !head || !body) return body;
  if (body.startsWith(head)) return body;
  return head + "\n\n" + body.replace(/^\n+/, "");
}

/**
 * 填入前统一收尾：剥秘密注释 → 提取 {cursor} → 加 Profile 前缀（落点随前缀平移）。
 * DSH/扩展/内联三条填入路径共用，保证同卡同结果。
 */
export function finalizeInsertText(
  text: string,
  opts: { profile?: string; profileEnabled?: boolean } = {},
): { text: string; cursorOffset: number | null } {
  const stripped = stripSecretComments(text);
  const { text: body, offset } = extractCursor(stripped);
  const withProfile = applyProfilePrefix(body, opts.profile || "", Boolean(opts.profileEnabled));
  const shift = withProfile.length - body.length;
  return { text: withProfile, cursorOffset: offset === null ? null : offset + shift };
}

// ---------- 必填变量拦截（B9） ----------

export interface RequiredSpecLike {
  name: string;
  kind: string;
  required?: boolean;
  defaultValue?: string;
  options?: string[];
}

/**
 * 必填变量未填清单：required 且无默认值/非单选、且提交值为空白。
 * 有默认值或单选首项兜底的不拦截（填入结果不会留空洞）。
 */
export function missingRequiredVariables(
  specs: RequiredSpecLike[],
  values: Record<string, string>,
): string[] {
  return (specs || [])
    .filter((s) => s.required && s.kind === "text" && !String(s.defaultValue ?? "").trim())
    .filter((s) => !String(values?.[s.name] ?? "").trim())
    .map((s) => s.name);
}

export function hasRequiredVariables(specs: RequiredSpecLike[]): boolean {
  return (specs || []).some((s) => s.required);
}

// ---------- 重复卡检测（C7，默认关、不打扰） ----------

function normalizeForDup(text: string): string {
  return String(text ?? "")
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, "");
}

function tokenSet(text: string): Set<string> {
  const raw = String(text ?? "").toLowerCase();
  const tokens = new Set<string>();
  for (const m of raw.matchAll(/[a-z0-9]+|[\u4e00-\u9fff]/g)) tokens.add(m[0]);
  return tokens;
}

/**
 * 找与候选卡重复的已有卡 id：正文归一化后完全相同，或标题相同且正文
 * token Jaccard ≥0.9。排除自身、已删卡与快捷副本（sourceCardId）。
 */
export function findDuplicateCards(
  cards: Array<{ id: string; title?: string; prompt?: string; deletedAt?: number; sourceCardId?: string }>,
  candidate: { title: string; prompt: string; excludeId?: string },
): string[] {
  const promptNorm = normalizeForDup(candidate.prompt);
  if (!promptNorm) return [];
  const titleNorm = normalizeForDup(candidate.title);
  const candTokens = tokenSet(candidate.prompt);
  const out: string[] = [];
  for (const card of cards || []) {
    if (!card || card.deletedAt || card.sourceCardId) continue;
    if (candidate.excludeId && card.id === candidate.excludeId) continue;
    const otherNorm = normalizeForDup(card.prompt || "");
    if (!otherNorm) continue;
    if (otherNorm === promptNorm) {
      out.push(card.id);
      continue;
    }
    if (titleNorm && normalizeForDup(card.title || "") === titleNorm && candTokens.size) {
      const other = tokenSet(card.prompt || "");
      let inter = 0;
      for (const t of candTokens) if (other.has(t)) inter += 1;
      const union = candTokens.size + other.size - inter;
      if (union > 0 && inter / union >= 0.9) out.push(card.id);
    }
  }
  return out;
}

// ---------- 字数 / Token 估算（B8，与 DSH 编辑页同口径） ----------

export function charCount(text: string): number {
  return [...String(text ?? "")].length;
}

const CJK_RE = /[\u3000-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/;

/** Token 粗估（界面参考口径）：CJK 约 1 字≈1 token，其余约 4 字符≈1 token */
export function estimateTokens(text: string): number {
  const s = String(text ?? "");
  if (!s) return 0;
  let cjk = 0;
  let other = 0;
  for (const ch of s) {
    if (CJK_RE.test(ch)) cjk += 1;
    else other += 1;
  }
  return Math.max(1, Math.ceil(cjk + other / 4));
}
