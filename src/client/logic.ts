// logic.ts — 面板的纯逻辑（无 DOM），便于直接单测
import type { Card, Category, State, UIPrefs } from "../core/types.ts";

export interface View {
  categoryId: string;
  query: string;
  tag: string;
  /** 多标签 AND 筛选：卡片须含全部所选标签；与 tag 兼容（tag 非空等价单元素并入） */
  tags?: string[];
  badge?: string;
}

/** 排序策略：manual 用拖拽 order；usage 按使用次数降序（同频再按 order） */
export type SortMode = "manual" | "usage";

export function sortCards(cards: Card[], mode: SortMode = "usage"): Card[] {
  // 置顶卡片始终排在最前（pin 内部按 order），其余按排序策略
  const pinned = cards.filter((c) => c.pinned).sort((a, b) => a.order - b.order);
  const rest = cards.filter((c) => !c.pinned);
  if (mode === "manual") rest.sort((a, b) => a.order - b.order);
  else rest.sort(
    (a, b) =>
      (b.usageCount || 0) - (a.usageCount || 0) ||
      (b.lastUsedAt || 0) - (a.lastUsedAt || 0) ||
      a.order - b.order,
  );
  return [...pinned, ...rest];
}

// ---------- 模板变量 {{变量}} ----------
const VARIABLE_RE = /\{\{([^{}]*)\}\}/g;

/** 提取 {{变量}} 占位符：变量名 trim、去重保序、空名忽略，支持中文变量名 */
export function extractVariables(prompt: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const m of String(prompt || "").matchAll(VARIABLE_RE)) {
    const name = m[1].trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
  }
  return out;
}

/** 替换所有 {{变量}}（含 {{ 变量 }} 空格写法）；未提供值的占位符保留原样 */
export function fillVariables(prompt: string, values: Record<string, string>): string {
  return String(prompt || "").replace(VARIABLE_RE, (whole, raw: string) => {
    const name = raw.trim();
    if (!name) return whole;
    return Object.prototype.hasOwnProperty.call(values, name) ? String(values[name] ?? "") : whole;
  });
}

/** 表单脏检查：任一键值不同即 true；缺失键按空串比较 */
export function isDirty(initial: Record<string, string>, current: Record<string, string>): boolean {
  const keys = new Set([...Object.keys(initial || {}), ...Object.keys(current || {})]);
  for (const k of keys) {
    if ((initial?.[k] ?? "") !== (current?.[k] ?? "")) return true;
  }
  return false;
}

/** 最近删除保留期剩余天数（默认 90 天）：向上取整，最小 0，最大不超过保留期 */
export function remainingDays(deletedAt: number, now: number, retentionDays = 90): number {
  const retention = Math.max(0, retentionDays);
  if (!deletedAt || !Number.isFinite(deletedAt) || !Number.isFinite(now)) return 0;
  const left = Math.ceil((deletedAt + retention * 86400000 - now) / 86400000);
  return Math.min(retention, Math.max(0, left));
}

/** 侧栏可见分类：内置 Tab 在前，用户/预置分类按 order 递增，虚拟 Tab「全部」始终可用 */
export function railCategories(state: State): Category[] {
  return [...state.categories].sort((a, b) => {
    // 全部固定最前；pin 的分类钉在「全部」之后、其余之前
    if (a.builtin === "all") return -1;
    if (b.builtin === "all") return 1;
    const pinDiff = Number(!!b.pinned) - Number(!!a.pinned);
    if (pinDiff) return pinDiff;
    return a.order - b.order;
  });
}

export function activeCards(state: State): Card[] {
  return state.cards.filter((c) => !c.deletedAt);
}

export function categoryCards(state: State, categoryId: string): Card[] {
  const list = activeCards(state);
  const picked = categoryId === "cat_all" ? list : list.filter((c) => c.categoryId === categoryId);
  return picked.sort((a, b) => a.order - b.order);
}

/** 面板主列表：分类 → 标签（多标签 AND）→ 关键词（多关键词 AND，大小写不敏感） */
export function visibleCards(state: State, view: View, sort: SortMode = "usage"): Card[] {
  const base = categoryCards(state, view.categoryId);
  const kw = view.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  // tag 与 tags 合并去重：旧单标签调用等价于 tags=[tag]
  const wantedTags = [...new Set([...(view.tags || []), ...(view.tag ? [view.tag] : [])].filter(Boolean))];
  const filtered = base.filter((c) => {
    if (wantedTags.length && !wantedTags.every((t) => (c.tags || []).includes(t))) return false;
    if (view.badge && !(c.badges || []).some((b) => cleanTagLabel(b) === view.badge)) return false;
    if (!kw.length) return true;
    return kw.every(
      (k) =>
        c.title.toLowerCase().includes(k) ||
        c.prompt.toLowerCase().includes(k) ||
        (c.tags || []).some((t) => t.toLowerCase().includes(k)),
    );
  });
  return sortCards(filtered, sort);
}

export function categoryCount(state: State, categoryId: string): number {
  return categoryCards(state, categoryId).length;
}

export function allTags(state: State): string[] {
  const set = new Set<string>();
  for (const c of activeCards(state)) for (const t of c.tags || []) set.add(t);
  return [...set].sort((a, b) => a.localeCompare(b));
}

export function recentlyDeleted(state: State): Card[] {
  return state.cards.filter((c) => c.deletedAt).sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0));
}

/** 键盘上下移动：环形，空列表返回 -1 */
export function stepIndex(current: number, length: number, delta: number): number {
  if (length <= 0) return -1;
  if (current < 0) return delta > 0 ? 0 : length - 1;
  return (current + delta + length) % length;
}

/**
 * 窗口化渲染条数：小列表全量渲染；超过阈值只渲染一页前缀，
 * 滚动/键盘接近底部时按页增长（首屏 DOM 数量与卡片总量解耦）。
 */
export function windowLimit(total: number, threshold: number, page: number, current: number): number {
  if (total <= threshold) return Math.max(0, total);
  return Math.min(total, Math.max(page, current));
}

export function previewText(prompt: string, max = 120): string {
  const flat = String(prompt || "").replace(/\s+/g, " ").trim();
  return flat.length > max ? flat.slice(0, max) + "…" : flat;
}

// ---------- 浮层定位（纯函数，便于属性测试） ----------
export interface Box { left: number; top: number; right: number; bottom: number }

/**
 * 计算浮层最终位置：优先放锚点下方，放不下且上方更空则翻转；四边留 margin；
 * 超高时返回 maxHeight 供调用方限制高度并内部滚动。
 */
export function clampPopover(
  anchor: Box,
  size: { w: number; h: number },
  viewport: { w: number; h: number },
  opts: { gap?: number; margin?: number; bounds?: Box } = {},
): { left: number; top: number; maxHeight?: number } {
  const gap = opts.gap ?? 4;
  const margin = opts.margin ?? 8;
  // bounds：浮层允许出现的矩形（默认整个视口；面板内元素传面板矩形，避免压到面板外）
  const bounds = opts.bounds ?? { left: 0, top: 0, right: viewport.w, bottom: viewport.h };
  const minLeft = bounds.left + margin;
  const maxRight = bounds.right - margin;
  const minTop = bounds.top + margin;
  const maxBottom = bounds.bottom - margin;
  const w = Math.max(0, size.w);
  const h = Math.max(0, size.h);
  const spaceBelow = maxBottom - anchor.bottom;
  const spaceAbove = anchor.top - minTop;
  let top = anchor.bottom + gap;
  if (h > spaceBelow && spaceAbove > spaceBelow) top = anchor.top - h - gap;
  const maxTop = Math.max(minTop, maxBottom - h);
  top = Math.max(minTop, Math.min(top, maxTop));
  let left = anchor.left;
  if (left + w > maxRight) left = maxRight - w;
  left = Math.max(minLeft, left);
  const result: { left: number; top: number; maxHeight?: number } = { left, top };
  const maxHeight = maxBottom - minTop;
  if (h > maxHeight) result.maxHeight = maxHeight;
  return result;
}

/**
 * 悬浮预览定位：在 bounds 内（四边留 margin，放不下时先保不越 bounds）找位置，
 * 且结果矩形不与 actions 矩形相交（bounds 内可实现时保证实现）。
 * 偏好顺序：卡片下方 > 上方 > 右侧 > 左侧 > 其他；同档取离「卡片下方左对齐」最近者，
 * 并优先与 actions 保持 gap 间距。实在避不开 actions 时，取相交面积最小的位置。
 * 超高时返回 maxHeight（口径同 clampPopover），相交判定按封顶后的实际高度。
 *
 * 实现：候选 left/top 取可行域两端、卡片对齐位、actions 四边贴靠位（含 gap 版）的笛卡尔积。
 * 矩形避让的最优解必可平移到这些候选上：纵向不重叠时可行域端点即不重叠，
 * 纵向重叠时横向须贴到 actions 左/右外侧（反之亦然）；相交面积是 left/top 的可分离函数，
 * 最小值在可行域端点取得。故候选集对「不相交可实现性」与「最小相交面积」都是完备的。
 */
export function placeHoverPreview(
  card: Box,
  actions: Box,
  size: { w: number; h: number },
  viewport: { w: number; h: number },
  opts: { gap?: number; margin?: number; bounds?: Box } = {},
): { left: number; top: number; maxHeight?: number } {
  const gap = Number.isFinite(opts.gap) ? Math.max(0, opts.gap as number) : 8;
  const margin = Number.isFinite(opts.margin) ? Math.max(0, opts.margin as number) : 8;
  const bounds = opts.bounds ?? { left: 0, top: 0, right: viewport.w, bottom: viewport.h };
  const w = Number.isFinite(size.w) ? Math.max(0, size.w) : 0;
  const h = Number.isFinite(size.h) ? Math.max(0, size.h) : 0;
  const availW = Math.max(0, bounds.right - bounds.left);
  const availH = Math.max(0, bounds.bottom - bounds.top);

  // 超高封顶：与 clampPopover 一致留 margin；bounds 本身比 2*margin 还矮时退而保不越 bounds
  let maxHeight: number | undefined;
  let effH = h;
  if (h > availH - 2 * margin) {
    maxHeight = Math.max(0, availH > 2 * margin ? availH - 2 * margin : availH);
    effH = Math.min(h, maxHeight);
  }

  // 可行域：尺寸容得下时四边留 margin；容不下时放宽 margin，但不越 bounds（宽度超 bounds 时贴左界）
  const axisRange = (min: number, max: number, len: number): [number, number] => {
    if (len <= max - min - 2 * margin) return [min + margin, max - margin - len];
    return [min, Math.max(min, max - len)];
  };
  const [minLeft, maxLeft] = axisRange(bounds.left, bounds.right, w);
  const [minTop, maxTop] = axisRange(bounds.top, bounds.bottom, effH);
  const clampX = (v: number) => Math.min(maxLeft, Math.max(minLeft, v));
  const clampY = (v: number) => Math.min(maxTop, Math.max(minTop, v));

  const lefts = [...new Set([
    minLeft, maxLeft,
    card.left, card.right - w,
    actions.right, actions.right + gap,
    actions.left - w, actions.left - w - gap,
    actions.left, actions.right - w,
  ].map(clampX))];
  const tops = [...new Set([
    minTop, maxTop,
    card.bottom + gap, card.bottom,
    card.top - effH - gap, card.top - effH,
    card.top, card.bottom - effH,
    actions.bottom, actions.bottom + gap,
    actions.top - effH, actions.top - effH - gap,
    actions.top, actions.bottom - effH,
  ].map(clampY))];

  const idealLeft = clampX(card.left);
  const idealTop = card.bottom + gap;
  // 区域档位：下方 0、上方 1、右侧 2、左侧 3、压卡 4（斜向取更优档）
  const regionRank = (left: number, top: number): number => {
    let rank = 4;
    if (top >= card.bottom) rank = Math.min(rank, 0);
    if (top + effH <= card.top) rank = Math.min(rank, 1);
    if (left >= card.right) rank = Math.min(rank, 2);
    if (left + w <= card.left) rank = Math.min(rank, 3);
    return rank;
  };
  const overlapArea = (left: number, top: number): number => {
    const ow = Math.min(left + w, actions.right) - Math.max(left, actions.left);
    const oh = Math.min(top + effH, actions.bottom) - Math.max(top, actions.top);
    return ow > 0 && oh > 0 ? ow * oh : 0;
  };
  // 与 actions / 卡片的间距是否达到 gap（任一轴分离够远即可）
  const clearOf = (left: number, top: number, box: Box): boolean =>
    left - box.right >= gap || box.left - (left + w) >= gap ||
    top - box.bottom >= gap || box.top - (top + effH) >= gap;
  // margin 缺口（仅尺寸放不下留满 margin 时非零）：越小越贴合四边留白
  const marginShortfall = (left: number, top: number): number =>
    Math.max(0, margin - (left - bounds.left)) +
    Math.max(0, margin - (bounds.right - (left + w))) +
    Math.max(0, margin - (top - bounds.top)) +
    Math.max(0, margin - (bounds.bottom - (top + effH)));

  let best: { left: number; top: number } | null = null;
  let bestKey: number[] | null = null;
  for (const left of lefts) {
    for (const top of tops) {
      const key = [
        overlapArea(left, top),
        regionRank(left, top),
        clearOf(left, top, actions) ? 0 : 1,
        clearOf(left, top, card) ? 0 : 1,
        marginShortfall(left, top),
        Math.abs(left - idealLeft) + Math.abs(top - idealTop),
      ];
      let better = !bestKey;
      if (bestKey) {
        for (let i = 0; i < key.length; i++) {
          if (key[i] === bestKey[i]) continue;
          better = key[i] < bestKey[i];
          break;
        }
      }
      if (better) {
        best = { left, top };
        bestKey = key;
      }
    }
  }
  const result: { left: number; top: number; maxHeight?: number } = best ?? { left: minLeft, top: minTop };
  if (maxHeight !== undefined) result.maxHeight = maxHeight;
  return result;
}

/** 语言优先级：用户显式选择 > 文档语言 > 浏览器语言 > zh */
export function resolveLocale(pref: UIPrefs["locale"], docLang?: string, navLang?: string): "zh" | "en" {
  if (pref === "zh" || pref === "en") return pref;
  for (const raw of [docLang, navLang]) {
    const v = String(raw || "").toLowerCase();
    if (v.startsWith("zh")) return "zh";
    if (v.startsWith("en")) return "en";
  }
  return "zh";
}

export function formatTime(ts: number, locale: "zh" | "en"): string {
  if (!ts) return "—";
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, "0");
  const stamp = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  return locale === "zh" ? stamp : stamp;
}

// ---------- 三级标签索引：分类（一级）→ 预置小类 badge（二级）→ 用户 tag（三级） ----------
/** 徽标只显示文字：去掉预置数据里带的 emoji / 符号前缀 */
export function cleanTagLabel(label: string): string {
  return String(label || "")
    .replace(/^[\p{Extended_Pictographic}\p{So}\p{Sk}\uFE0F\u200D\s]+/u, "")
    .trim();
}

export interface TagGroup {
  categoryId: string;
  label: string;
  badges: string[];
  tags: string[];
}

export function tagTaxonomy(state: State): TagGroup[] {
  const groups = new Map<string, TagGroup>();
  for (const cat of railCategories(state)) {
    if (cat.builtin === "all") continue;
    groups.set(cat.id, { categoryId: cat.id, label: cat.name, badges: [], tags: [] });
  }
  const seenBadge = new Set<string>();
  const seenTag = new Set<string>();
  for (const c of activeCards(state)) {
    const g = groups.get(c.categoryId);
    if (!g) continue;
    for (const raw of c.badges || []) {
      const b = cleanTagLabel(raw);
      if (!b || seenBadge.has(b)) continue;
      seenBadge.add(b);
      g.badges.push(b);
    }
    for (const t of c.tags || []) {
      if (seenTag.has(t)) continue;
      seenTag.add(t);
      g.tags.push(t);
    }
  }
  return [...groups.values()].filter((g) => g.badges.length || g.tags.length);
}

// ---------- Markdown 轻量解析（只用于展示；不执行 HTML） ----------
export interface MdBlock {
  kind: "p" | "li" | "h" | "code";
  text: string;
}

export function markdownBlocks(text: string): MdBlock[] {
  const out: MdBlock[] = [];
  let inCode = false;
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, "");
    if (/^\s*```/.test(line)) { inCode = !inCode; continue; }
    if (inCode) { out.push({ kind: "code", text: line }); continue; }
    if (!line.trim()) continue;
    if (/^\s*[-*+]\s+/.test(line)) out.push({ kind: "li", text: line.replace(/^\s*[-*+]\s+/, "") });
    else if (/^#{1,6}\s+/.test(line)) out.push({ kind: "h", text: line.replace(/^#{1,6}\s+/, "") });
    else out.push({ kind: "p", text: line.trim() });
  }
  return out;
}

// ---------- 变量手动填写 / Token 估算 / 变量值记忆（2.9） ----------
/**
 * 是否在选中卡片时弹出变量填写：
 * manualVars=false 永不弹；true / undefined（自动判定）时正文有 {{变量}} 才弹。
 */
export function shouldPromptVars(card: { manualVars?: boolean; prompt: string }): boolean {
  if (!card || card.manualVars === false) return false;
  return extractVariables(card.prompt || "").length > 0;
}

/**
 * Token 粗估（仅供界面参考，不是任何模型的精确计数）：
 * 中日韩文字约 1 字 ≈ 1 token，其余字符（英文、数字、符号、空格）约 4 字符 ≈ 1 token。
 */
const CJK_RE = /[\u3000-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/;
export function estimateTokens(text: string): number {
  const s = String(text || "");
  if (!s) return 0;
  let cjk = 0;
  let other = 0;
  for (const ch of s) {
    if (CJK_RE.test(ch)) cjk += 1;
    else other += 1;
  }
  return Math.max(1, Math.ceil(cjk + other / 4));
}

/** 变量值记忆的 localStorage 键：只存本机，不进导出文件 */
export const VAR_MEMORY_KEY = "dsh.promptbox.varMemory.v1";
/** 防膨胀上限：最多记多少张卡、每卡多少个变量、单个值多长、整包序列化多长 */
const VAR_MEMORY_MAX_CARDS = 100;
const VAR_MEMORY_MAX_VARS = 50;
const VAR_MEMORY_MAX_VALUE = 2000;
const VAR_MEMORY_MAX_BYTES = 64 * 1024;

export interface VarMemoryStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

type VarMemoryData = Record<string, Record<string, string>>;

/** 读整包记忆：损坏 / 非对象 / 值非字符串一律容错丢弃，绝不抛错 */
function readVarMemory(storage: VarMemoryStorage): VarMemoryData {
  try {
    const raw = storage?.getItem(VAR_MEMORY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: VarMemoryData = {};
    for (const [cardId, values] of Object.entries(parsed as Record<string, unknown>)) {
      if (!values || typeof values !== "object" || Array.isArray(values)) continue;
      const clean: Record<string, string> = {};
      for (const [name, value] of Object.entries(values as Record<string, unknown>)) {
        if (typeof value === "string" && value) clean[name] = value.slice(0, VAR_MEMORY_MAX_VALUE);
      }
      if (Object.keys(clean).length) out[cardId] = clean;
    }
    return out;
  } catch {
    return {};
  }
}

/** 取某张卡上次填的变量值；没有 / 数据损坏返回 {} */
export function loadVarMemory(storage: VarMemoryStorage, cardId: string): Record<string, string> {
  if (!storage || !cardId) return {};
  return { ...(readVarMemory(storage)[cardId] || {}) };
}

/**
 * 保存某张卡的变量值（覆盖该卡旧值；空值不记，整卡为空则删条目）。
 * 超上限时按写入顺序淘汰最旧的卡；存储不可用 / 配额不足时静默放弃，不影响主流程。
 */
export function saveVarMemory(storage: VarMemoryStorage, cardId: string, values: Record<string, string>): void {
  if (!storage || !cardId) return;
  try {
    const data = readVarMemory(storage);
    delete data[cardId]; // 重新插入到末尾，标记为最近使用
    const clean: Record<string, string> = {};
    for (const [name, value] of Object.entries(values || {})) {
      if (Object.keys(clean).length >= VAR_MEMORY_MAX_VARS) break;
      const v = String(value ?? "");
      if (name && v) clean[name] = v.slice(0, VAR_MEMORY_MAX_VALUE);
    }
    if (Object.keys(clean).length) data[cardId] = clean;
    // 总量上限：先限卡数，再限序列化长度，都从最旧的卡开始淘汰（当前卡在末尾，最后才动）
    let ids = Object.keys(data);
    while (ids.length > VAR_MEMORY_MAX_CARDS) {
      delete data[ids[0]];
      ids = Object.keys(data);
    }
    let serialized = JSON.stringify(data);
    while (serialized.length > VAR_MEMORY_MAX_BYTES && Object.keys(data).length > 1) {
      delete data[Object.keys(data)[0]];
      serialized = JSON.stringify(data);
    }
    storage.setItem(VAR_MEMORY_KEY, serialized);
  } catch {
    /* 记忆是锦上添花，写失败不打扰用户 */
  }
}

/** 命中区间（大小写不敏感、包含匹配），用于搜索高亮 */
export function matchRanges(text: string, query: string): Array<[number, number]> {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return [];
  const hay = text.toLowerCase();
  const ranges: Array<[number, number]> = [];
  let from = 0;
  for (;;) {
    const i = hay.indexOf(q, from);
    if (i < 0) break;
    ranges.push([i, i + q.length]);
    from = i + Math.max(1, q.length);
  }
  return ranges;
}
