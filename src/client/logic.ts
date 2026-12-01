// logic.ts — 面板的纯逻辑（无 DOM），便于直接单测
import type { Card, Category, State, UIPrefs } from "../core/types.ts";

export interface View {
  categoryId: string;
  query: string;
  tag: string;
}

/** 侧栏可见分类：内置 Tab 在前，用户/预置分类按 order 递增，虚拟 Tab「全部」始终可用 */
export function railCategories(state: State): Category[] {
  return [...state.categories].sort((a, b) => {
    if (a.builtin === "all") return -1;
    if (b.builtin === "all") return 1;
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
export function visibleCards(state: State, view: View): Card[] {
  const base = categoryCards(state, view.categoryId);
  const kw = view.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return base.filter((c) => {
    if (view.tag && !(c.tags || []).includes(view.tag)) return false;
    if (!kw.length) return true;
    return kw.every(
      (k) =>
        c.title.toLowerCase().includes(k) ||
        c.prompt.toLowerCase().includes(k) ||
        (c.tags || []).some((t) => t.toLowerCase().includes(k)),
    );
  });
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

export function previewText(prompt: string, max = 120): string {
  const flat = String(prompt || "").replace(/\s+/g, " ").trim();
  return flat.length > max ? flat.slice(0, max) + "…" : flat;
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
