// logic.ts — 面板的纯逻辑（无 DOM），便于直接单测
import type { Card, Category, State, UIPrefs } from "../core/types.ts";

export interface View {
  categoryId: string;
  query: string;
  tag: string;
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

/** 面板主列表：分类 → 标签 → 关键词（多关键词 AND，大小写不敏感） */
export function visibleCards(state: State, view: View, sort: SortMode = "usage"): Card[] {
  const base = categoryCards(state, view.categoryId);
  const kw = view.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const filtered = base.filter((c) => {
    if (view.tag && !(c.tags || []).includes(view.tag)) return false;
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

export function favoriteCards(state: State): Card[] {
  return categoryCards(state, "cat_quick").slice(0, 8);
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
