// logic.ts — 面板的纯逻辑（无 DOM），便于直接单测
import type { Card, Category, LinkItem, State, UIPrefs } from "../core/types.ts";
import { childCategories, descendantIds, flattenCategoryTree } from "../core/categories.ts";
import { linkDomain } from "../core/bookmarks.ts";

export { flattenCategoryTree };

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

/**
 * 卡片正文的唯一解析口径：列表展示、编辑、预览、填入必须同源。
 * 收藏副本正文为空（旧数据/导入残缺）时回退源卡正文，再回退英文正文；
 * 全部为空才返回空串，上层用标题兜底，绝不出现「列表有内容、编辑为空」。
 */
export function cardPromptText(card: Card, cards: Card[] = []): string {
  if (!card) return "";
  if (String(card.prompt || "").trim()) return card.prompt;
  const source = card.sourceCardId ? cards.find((c) => c.id === card.sourceCardId) : undefined;
  if (source && String(source.prompt || "").trim()) return source.prompt;
  if (String(card.promptEn || "").trim()) return card.promptEn as string;
  if (source && String(source.promptEn || "").trim()) return source.promptEn as string;
  return card.prompt || "";
}

// ---------- 预置内容本地化（自定义内容不翻译） ----------
export type CardLocale = "zh" | "en";

/**
 * 是否带官方英文对应内容：预置卡本体或其快捷收藏副本。
 * 用户自建/复制/另存的卡没有 presetId/sourceCardId，永不翻译；
 * 在中文界面编辑预置卡会清掉英文字段（见编辑弹窗），之后按自定义内容显示。
 */
export function hasLocalizedContent(card: Card): boolean {
  return Boolean(card && (card.presetId || card.sourceCardId));
}

function sourceCard(card: Card, cards: Card[]): Card | undefined {
  return card?.sourceCardId ? cards.find((c) => c.id === card.sourceCardId) : undefined;
}

/** 卡片标题：英文界面且有官方英文标题时用英文，否则原标题（收藏副本回退源卡） */
export function cardTitle(card: Card, locale: CardLocale, cards: Card[] = []): string {
  if (!card) return "";
  if (locale === "en" && hasLocalizedContent(card)) {
    const en = String(card.titleEn || sourceCard(card, cards)?.titleEn || "").trim();
    if (en) return en;
  }
  return card.title || sourceCard(card, cards)?.title || "";
}

/** 卡片正文（本地化）：英文界面且有官方英文正文时用英文，否则 cardPromptText 口径 */
export function localizedCardPrompt(card: Card, locale: CardLocale, cards: Card[] = []): string {
  if (!card) return "";
  if (locale === "en" && hasLocalizedContent(card)) {
    const en = String(card.promptEn || "").trim() ? card.promptEn : sourceCard(card, cards)?.promptEn;
    if (en && String(en).trim()) return en;
  }
  return cardPromptText(card, cards);
}

/** 预置徽标（本地化）：英文界面用 badgesEn（与 badges 一一对应），否则原徽标 */
export function cardBadges(card: Card, locale: CardLocale): string[] {
  if (locale === "en" && hasLocalizedContent(card) && card.badgesEn?.length) return [...card.badgesEn];
  return [...(card.badges || [])];
}

/**
 * 标签（本地化）：预置卡有 tagsEn 时用英文；系统自动加的分类名标签
 * （新建卡时写入 tags）在英文界面映射为英文分类名；用户自加标签原样。
 */
export function cardTags(card: Card, locale: CardLocale, categories: Category[] = []): string[] {
  if (locale === "en" && hasLocalizedContent(card) && card.tagsEn?.length) return [...card.tagsEn];
  const tags = [...(card.tags || [])];
  if (locale !== "en" || !categories.length) return tags;
  return tags.map((tag) => {
    const cat = categories.find((c) => c.name === tag && c.nameEn);
    return cat ? (cat.nameEn as string) : tag;
  });
}

/** 分类名（本地化）：有 nameEn 的内置/预置分类跟随语言，用户分类原样 */
export function categoryName(cat: Category, locale: CardLocale): string {
  if (!cat) return "";
  return locale === "en" && cat.nameEn ? cat.nameEn : cat.name;
}

/**
 * 快捷区排序：固定卡最前，其余使用频率降序。
 * 收藏副本的固定/频率按源卡判定（副本自身固定也算固定，频率取源卡与副本较大者，
 * 因为从快捷区填入会同时计源卡与副本、从面板填入只计源卡）。
 */
export function quickCards(state: State): Card[] {
  const byId = new Map((state.cards || []).map((c) => [c.id, c]));
  const effective = (card: Card) => {
    const source = card.sourceCardId ? byId.get(card.sourceCardId) : undefined;
    return {
      pinned: Boolean(card.pinned || source?.pinned),
      usage: Math.max(card.usageCount || 0, source?.usageCount || 0),
      lastUsedAt: Math.max(card.lastUsedAt || 0, source?.lastUsedAt || 0),
    };
  };
  return (state.cards || [])
    .filter((c) => !c.deletedAt && c.categoryId === "cat_quick")
    .sort((a, b) => {
      const ea = effective(a);
      const eb = effective(b);
      return Number(eb.pinned) - Number(ea.pinned)
        || (ea.pinned && eb.pinned ? a.order - b.order : 0)
        || eb.usage - ea.usage
        || eb.lastUsedAt - ea.lastUsedAt
        || a.order - b.order;
    });
}

// ---------- 预览浏览界面保存三态 ----------
export type PreviewSaveMode = "once" | "overwrite" | "saveAs";

/**
 * 预览正文未修改时不需要保存选择；已修改时默认「本次有效」，
 * 只有用户显式选覆盖/另存才落库。返回实际应执行的保存动作。
 */
export function resolvePreviewSaveMode(dirty: boolean, selected: PreviewSaveMode | null | undefined): PreviewSaveMode | null {
  if (!dirty) return null;
  return selected === "overwrite" || selected === "saveAs" ? selected : "once";
}

// ---------- 模板变量 {{变量}} ----------
// 语法（旧 {{变量}} 完全兼容）：
//   {{变量}}                    普通变量，弹窗填写
//   {{变量=默认值}}             带默认值，弹窗预填（默认值可含 = 与 |）
//   {{变量=[选项1|选项2]}}      单选，弹窗下拉（默认选第一项）
//   {{$date}} / {{$time}}      系统宏，自动填当前日期/时间，永不弹窗
//   {{$selection}}             选区宏，填入时自动带页面选中文本（无选区为空串），永不弹窗
const VARIABLE_RE = /\{\{([^{}]*)\}\}/g;

export interface VariableSpec {
  name: string;
  kind: "text" | "choice" | "macro";
  /** text 变量的默认值（{{变量=默认}}） */
  defaultValue?: string;
  /** choice 变量的选项（{{变量=[a|b]}}），至少一项 */
  options?: string[];
  /** macro 变量的宏名 */
  macro?: "date" | "time" | "selection";
}

/** 解析单个占位符内部文本；空名返回 null */
function parseVariableRaw(raw: string): VariableSpec | null {
  const text = String(raw || "").trim();
  if (!text) return null;
  if (text === "$date" || text === "$time" || text === "$selection") {
    return { name: text, kind: "macro", macro: text.slice(1) as "date" | "time" | "selection" };
  }
  const eq = text.indexOf("=");
  if (eq > 0) {
    const name = text.slice(0, eq).trim();
    const rest = text.slice(eq + 1).trim();
    if (!name) return null;
    if (rest.startsWith("[") && rest.endsWith("]")) {
      const options = rest.slice(1, -1).split("|").map((s) => s.trim()).filter(Boolean);
      if (options.length) return { name, kind: "choice", options };
      // 选项为空：退回普通变量，避免生成无选项下拉
      return { name, kind: "text" };
    }
    return { name, kind: "text", defaultValue: rest };
  }
  return { name: text, kind: "text" };
}

/**
 * 解析正文全部变量（含系统宏）：按变量名去重保序。
 * 同名多次出现时合并：任一处带默认值/选项则采用（首个非空定义优先），
 * 保证 {{变量}} 与 {{变量=默认}} 混写时弹窗仍有预填。
 */
export function parseVariables(prompt: string): VariableSpec[] {
  const out: VariableSpec[] = [];
  const byName = new Map<string, VariableSpec>();
  for (const m of String(prompt || "").matchAll(VARIABLE_RE)) {
    const spec = parseVariableRaw(m[1]);
    if (!spec) continue;
    const prev = byName.get(spec.name);
    if (!prev) {
      byName.set(spec.name, spec);
      out.push(spec);
      continue;
    }
    if (prev.kind === "text" && !prev.defaultValue && spec.defaultValue) prev.defaultValue = spec.defaultValue;
    if (prev.kind === "text" && spec.kind === "choice") {
      prev.kind = "choice";
      prev.options = spec.options;
      delete prev.defaultValue;
    }
  }
  return out;
}

/** 需要用户填写的变量（不含系统宏） */
export function promptableVariables(prompt: string): VariableSpec[] {
  return parseVariables(prompt).filter((v) => v.kind !== "macro");
}

/** 提取需填写的变量名：trim、去重保序、空名与系统宏忽略，支持中文变量名 */
export function extractVariables(prompt: string): string[] {
  return promptableVariables(prompt).map((v) => v.name);
}

/** 系统宏取值：$date=YYYY-MM-DD，$time=HH:mm（本地时间，24 小时制） */
export function macroValue(macro: "date" | "time" | "selection", now: Date = new Date(), selection = ""): string {
  if (macro === "selection") return String(selection ?? "");
  const p = (n: number) => String(n).padStart(2, "0");
  return macro === "date"
    ? `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`
    : `${p(now.getHours())}:${p(now.getMinutes())}`;
}

/** 只替换系统宏，其余占位符原样保留（手动填写关闭时也生效） */
export function applySystemMacros(prompt: string, now: Date = new Date(), selection = ""): string {
  return String(prompt || "").replace(VARIABLE_RE, (whole, raw: string) => {
    const spec = parseVariableRaw(raw);
    return spec?.kind === "macro" && spec.macro ? macroValue(spec.macro, now, selection) : whole;
  });
}

/**
 * 替换所有变量（含 {{ 变量 }} 空格写法）：
 * 系统宏自动填；已提供值用提供值（空串照常替换）；
 * 未提供时带默认值用默认值、单选用第一项；普通变量未提供保留原样。
 */
export function fillVariables(
  prompt: string,
  values: Record<string, string>,
  now: Date = new Date(),
  selection = "",
): string {
  const specs = new Map(parseVariables(prompt).map((v) => [v.name, v]));
  return String(prompt || "").replace(VARIABLE_RE, (whole, raw: string) => {
    const spec = parseVariableRaw(raw);
    if (!spec) return whole;
    if (spec.kind === "macro" && spec.macro) return macroValue(spec.macro, now, selection);
    if (Object.prototype.hasOwnProperty.call(values, spec.name)) {
      return String(values[spec.name] ?? "");
    }
    const merged = specs.get(spec.name) || spec;
    if (merged.kind === "choice" && merged.options?.length) return merged.options[0];
    if (merged.defaultValue !== undefined) return merged.defaultValue;
    return whole;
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

/**
 * 侧栏/下拉可见分类（v3.2 多级）：深度优先摊平分类树（父后跟子级），
 * 「全部」固定最前，置顶的顶级分类其次；收藏夹文件夹不进此列表（底部收藏夹区单独渲染）。
 */
export function railCategories(state: State): Category[] {
  const cats = (state.categories || []).filter((c) => c.kind !== "bookmark-folder");
  const all = cats.filter((c) => c.builtin === "all");
  const roots = childCategories(cats, undefined).filter((c) => c.builtin !== "all");
  roots.sort((a, b) =>
    Number(!!b.pinned) - Number(!!a.pinned) || (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name));
  const flat = flattenCategoryTree(cats, roots).map((x) => x.cat);
  const seen = new Set(flat.map((c) => c.id));
  // 悬空/环节点兜底追加，不丢分类
  for (const cat of cats) {
    if (cat.builtin !== "all" && !seen.has(cat.id)) flat.push(cat);
  }
  return [...all, ...flat];
}

/** 下拉选择用分类选项：层级缩进标签（全角空格），排除全部/收藏夹文件夹 */
export function categorySelectOptions(
  state: State,
  locale: CardLocale,
  opts: { excludeIds?: Set<string> } = {},
): Array<{ value: string; label: string; depth: number }> {
  const cats = (state.categories || []).filter((c) => c.kind !== "bookmark-folder" && c.builtin !== "all");
  const roots = childCategories(cats, undefined);
  roots.sort((a, b) =>
    Number(!!b.pinned) - Number(!!a.pinned) || (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name));
  const flat = flattenCategoryTree(cats, roots);
  const seen = new Set(flat.map((x) => x.cat.id));
  for (const cat of cats) if (!seen.has(cat.id)) flat.push({ cat, depth: 1 });
  return flat
    .filter((x) => !opts.excludeIds?.has(x.cat.id))
    .map((x) => ({
      value: x.cat.id,
      label: "　".repeat(Math.max(0, x.depth - 1)) + categoryName(x.cat, locale),
      depth: x.depth,
    }));
}

export function activeCards(state: State): Card[] {
  return state.cards.filter((c) => !c.deletedAt);
}

export function categoryCards(state: State, categoryId: string): Card[] {
  const list = activeCards(state);
  if (categoryId === "cat_all") return list.sort((a, b) => a.order - b.order);
  // v3.2 父级筛选含全部子级卡片
  const ids = new Set([categoryId, ...descendantIds(state.categories || [], categoryId)]);
  return list.filter((c) => ids.has(c.categoryId)).sort((a, b) => a.order - b.order);
}

// ---------- 搜索推荐排序（v3.2 综合分，可测纯函数） ----------
/**
 * 综合分权重（写死常量，单测固化）：
 * 匹配度（每关键词取最高命中字段）：标题 100（完全相等 +40、前缀 +20）> 标签 60 > 徽标 50 > 正文 20；
 * 使用频率：log1p(usageCount) * 8，封顶 40；
 * 固定：pinned +30；
 * 最近使用：30 * exp(-距今天数/30)，从未使用为 0。
 * 空查询时匹配度为 0，即按固定+高频+最近推荐。
 */
export const SEARCH_WEIGHTS = {
  title: 100,
  titleExactBonus: 40,
  titlePrefixBonus: 20,
  tag: 60,
  badge: 50,
  prompt: 20,
  usageFactor: 8,
  usageCap: 40,
  pinned: 30,
  recency: 30,
  recencyHalfLifeDays: 30,
} as const;

export function cardSearchScore(
  card: Card,
  query: string,
  cards: Card[] = [],
  now: number = Date.now(),
): number {
  const kw = String(query || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  let score = 0;
  // 空查询快路径：不拼字段，只算固定/频率/最近（首屏派生性能）
  const title = kw.length ? [card.title, card.titleEn || ""].join("\n").toLowerCase() : "";
  const tags = kw.length ? [...(card.tags || []), ...(card.tagsEn || [])].join("\n").toLowerCase() : "";
  const badges = kw.length ? [...(card.badges || []), ...(card.badgesEn || [])].join("\n").toLowerCase() : "";
  const prompt = kw.length ? [cardPromptText(card, cards), card.promptEn || ""].join("\n").toLowerCase() : "";
  for (const k of kw) {
    if (title.includes(k)) {
      score += SEARCH_WEIGHTS.title;
      const plainTitle = String(card.title || "").toLowerCase();
      if (plainTitle === k) score += SEARCH_WEIGHTS.titleExactBonus;
      else if (plainTitle.startsWith(k)) score += SEARCH_WEIGHTS.titlePrefixBonus;
    } else if (tags.includes(k)) score += SEARCH_WEIGHTS.tag;
    else if (badges.includes(k)) score += SEARCH_WEIGHTS.badge;
    else if (prompt.includes(k)) score += SEARCH_WEIGHTS.prompt;
  }
  score += Math.min(SEARCH_WEIGHTS.usageCap, Math.log1p(Math.max(0, card.usageCount || 0)) * SEARCH_WEIGHTS.usageFactor);
  if (card.pinned) score += SEARCH_WEIGHTS.pinned;
  if (card.lastUsedAt && card.lastUsedAt > 0) {
    const ageDays = Math.max(0, (now - card.lastUsedAt) / 86400000);
    score += SEARCH_WEIGHTS.recency * Math.exp(-ageDays / SEARCH_WEIGHTS.recencyHalfLifeDays);
  }
  return score;
}

/** 按综合分排序（同分按 order）；不改变输入数组 */
export function rankCards(cards: Card[], query: string, allCards: Card[] = cards, now: number = Date.now()): Card[] {
  return [...cards]
    .map((card) => ({ card, score: cardSearchScore(card, query, allCards, now) }))
    .sort((a, b) => b.score - a.score || a.card.order - b.card.order || a.card.id.localeCompare(b.card.id))
    .map((x) => x.card);
}

/** 收藏夹链接搜索：标题/域名/网址多关键词 AND，标题命中优先 */
export function searchLinks(links: LinkItem[], query: string): LinkItem[] {
  const kw = String(query || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!kw.length) return [...(links || [])].sort((a, b) => a.order - b.order);
  const scored: Array<{ link: LinkItem; score: number }> = [];
  for (const link of links || []) {
    const title = link.title.toLowerCase();
    const domain = linkDomain(link.url).toLowerCase();
    const url = link.url.toLowerCase();
    if (!kw.every((k) => title.includes(k) || domain.includes(k) || url.includes(k))) continue;
    let score = 0;
    for (const k of kw) score += title.includes(k) ? 100 : domain.includes(k) ? 60 : 20;
    scored.push({ link, score });
  }
  return scored.sort((a, b) => b.score - a.score || a.link.order - b.link.order).map((x) => x.link);
}

/** 面板主列表：分类（含子级）→ 标签（多标签 AND）→ 关键词（多关键词 AND）→ 综合分排序 */
export function visibleCards(state: State, view: View, sort: SortMode = "usage"): Card[] {
  const base = categoryCards(state, view.categoryId);
  const kw = view.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  // tag 与 tags 合并去重：旧单标签调用等价于 tags=[tag]
  const wantedTags = [...new Set([...(view.tags || []), ...(view.tag ? [view.tag] : [])].filter(Boolean))];
  const filtered = base.filter((c) => {
    if (wantedTags.length && !wantedTags.every((t) => (c.tags || []).includes(t))) return false;
    if (view.badge && !(c.badges || []).some((b) => cleanTagLabel(b) === view.badge)) return false;
    if (!kw.length) return true;
    // 双语搜索：中英标题/正文/标签/徽标都可命中，任一语言界面都能搜到预置卡
    const haystack = [
      c.title, c.titleEn || "", cardPromptText(c, state.cards), c.promptEn || "",
      ...(c.tags || []), ...(c.tagsEn || []), ...(c.badges || []), ...(c.badgesEn || []),
    ].join("\n").toLowerCase();
    return kw.every((k) => haystack.includes(k));
  });
  // manual 保持拖拽顺序；usage 走综合分（空查询=固定+高频+最近推荐）
  return sort === "manual" ? sortCards(filtered, sort) : rankCards(filtered, view.query, state.cards);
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
): { left: number; top: number; maxHeight?: number; flipped: boolean } {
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
  const flipped = h > spaceBelow && spaceAbove > spaceBelow;
  if (flipped) top = anchor.top - h - gap;
  const maxTop = Math.max(minTop, maxBottom - h);
  top = Math.max(minTop, Math.min(top, maxTop));
  let left = anchor.left;
  if (left + w > maxRight) left = maxRight - w;
  left = Math.max(minLeft, left);
  const result: { left: number; top: number; maxHeight?: number; flipped: boolean } = { left, top, flipped };
  const maxHeight = maxBottom - minTop;
  if (h > maxHeight) result.maxHeight = maxHeight;
  return result;
}

/**
 * 浮层内部目标判定（v3.2.1 标签下拉点击失效根因）：
 * 浮层挂 body 顶层后不在触发器容器内，点击浮层选项时焦点从触发器移到选项，
 * 触发器的 focusout 若只看触发器容器会误判「焦点离开」并在 click 到达前关掉浮层，
 * 选项 click 永远不触发。判定内部目标必须同时认触发器与浮层两个容器。
 */
export function isPopoverInternalTarget(
  target: { contains?: (node: any) => boolean } | null | undefined,
  containers: Array<{ contains?: (node: any) => boolean } | null | undefined>,
): boolean {
  if (!target) return false;
  return containers.some((c) => !!c && (c === target || (typeof c.contains === "function" && c.contains(target))));
}

/**
 * focusout 时是否关闭浮层：新焦点（relatedTarget / activeElement）在触发器或浮层内不关；
 * 刚在浮层内按下鼠标（Safari 点按钮不聚焦、activeElement 变 body）也不关，
 * 等 click 完成后再由选项自身逻辑决定去留。
 */
export function shouldClosePopoverOnFocusOut(
  nextFocus: { contains?: (node: any) => boolean } | null | undefined,
  containers: Array<{ contains?: (node: any) => boolean } | null | undefined>,
  internalPointerDown = false,
): boolean {
  if (internalPointerDown) return false;
  return !isPopoverInternalTarget(nextFocus, containers);
}

/** 多标签 AND 点选切换：已选则移除、未选则追加，保持顺序不重复 */
export function toggleTagSelection(tags: string[], tag: string): string[] {
  return tags.includes(tag) ? tags.filter((x) => x !== tag) : [...tags, tag];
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
  if (locale === "en") {
    try {
      return new Intl.DateTimeFormat("en-US", {
        year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
      }).format(d);
    } catch {
      /* Intl 不可用时落到数字格式 */
    }
  }
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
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

export function tagTaxonomy(state: State, locale: CardLocale = "zh"): TagGroup[] {
  const groups = new Map<string, TagGroup>();
  for (const cat of railCategories(state)) {
    if (cat.builtin === "all") continue;
    groups.set(cat.id, { categoryId: cat.id, label: categoryName(cat, locale), badges: [], tags: [] });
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
 * manualVars=false 永不弹；true / undefined（自动判定）时正文有需填写变量才弹。
 * 只有系统宏 {{$date}}/{{$time}} 时不弹窗（自动填）。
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
