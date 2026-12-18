// categories.ts — 多级分类树与链接校验（v3.2，纯函数）
// 扁平存储：Category.parentId 指向父分类，缺省/undefined = 顶级。
// 深度口径：顶级分类深度为 1，最多 MAX_CATEGORY_DEPTH（5）级。
import type { Category } from "./types.ts";

export const MAX_CATEGORY_DEPTH = 5;

/** 校验并规范化分类链接：仅 http/https，返回规范化 URL 或 null（空串也返回 null） */
export function normalizeCategoryUrl(raw: unknown): string | null {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  try {
    const url = new URL(text);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname) return null;
    return url.href;
  } catch {
    return null;
  }
}

/** 用户填写了链接但不合法时为 true（空 = 不挂链接，合法） */
export function isInvalidCategoryUrl(raw: unknown): boolean {
  return String(raw ?? "").trim() !== "" && normalizeCategoryUrl(raw) === null;
}

export function categoryMap(categories: Category[]): Map<string, Category> {
  return new Map((categories || []).map((c) => [c.id, c]));
}

/** 祖先链（不含自身），从父到根；环/悬空父级安全截断 */
export function categoryAncestors(categories: Category[], id: string): Category[] {
  const byId = categoryMap(categories);
  const out: Category[] = [];
  const seen = new Set<string>([id]);
  let cur = byId.get(id);
  while (cur?.parentId && !seen.has(cur.parentId)) {
    const parent = byId.get(cur.parentId);
    if (!parent) break;
    out.push(parent);
    seen.add(parent.id);
    cur = parent;
  }
  return out;
}

/** 深度：顶级为 1；不存在返回 0；环安全截断 */
export function categoryDepth(categories: Category[], id: string): number {
  const byId = categoryMap(categories);
  if (!byId.has(id)) return 0;
  return categoryAncestors(categories, id).length + 1;
}

/** 全部子孙 id（含直接与间接子级，不含自身）；环安全 */
export function descendantIds(categories: Category[], id: string): Set<string> {
  const children = new Map<string, string[]>();
  for (const c of categories || []) {
    if (!c.parentId) continue;
    const list = children.get(c.parentId) || [];
    list.push(c.id);
    children.set(c.parentId, list);
  }
  const out = new Set<string>();
  const queue = [...(children.get(id) || [])];
  while (queue.length) {
    const cur = queue.shift() as string;
    if (out.has(cur) || cur === id) continue;
    out.add(cur);
    queue.push(...(children.get(cur) || []));
  }
  return out;
}

/** 子树高度：叶子为 1 */
export function subtreeHeight(categories: Category[], id: string): number {
  const byId = categoryMap(categories);
  if (!byId.has(id)) return 0;
  let max = 1;
  for (const desc of descendantIds(categories, id)) {
    max = Math.max(max, categoryDepth(categories, desc) - categoryDepth(categories, id) + 1);
  }
  return max;
}

/** 把 id 挂到 parentId 下是否成环（parent 是自身或自身子孙） */
export function wouldCreateCycle(categories: Category[], id: string, parentId: string | undefined): boolean {
  if (!parentId) return false;
  if (parentId === id) return true;
  return descendantIds(categories, id).has(parentId);
}

/**
 * 校验新建/移动：返回错误码或 null。
 * parentId 为空 = 顶级，恒合法（新建深度 1）。
 * height = 被移动子树的高度（新建为 1）。
 */
export function validateParentPlacement(
  categories: Category[],
  id: string | null,
  parentId: string | undefined,
  height = 1,
): "PARENT_NOT_FOUND" | "CYCLE" | "MAX_DEPTH" | null {
  if (!parentId) return null;
  const byId = categoryMap(categories);
  if (!byId.has(parentId)) return "PARENT_NOT_FOUND";
  if (id && wouldCreateCycle(categories, id, parentId)) return "CYCLE";
  if (categoryDepth(categories, parentId) + height > MAX_CATEGORY_DEPTH) return "MAX_DEPTH";
  return null;
}

/**
 * 修复分类树（导入/旧数据归一化用，就地修改并返回是否有变化）：
 * - parentId 指向不存在分类 / 自身 → 清除（回顶级）
 * - 环 → 断开环上最先遇到的边（该节点回顶级）
 * - 深度超 5 → 把超深节点上提到深度 4 的祖先之下（合并平铺，不丢节点）
 * - url 非 http/https → 清除；合法 url 规范化
 */
export function repairCategoryTree(categories: Category[]): boolean {
  let changed = false;
  const byId = categoryMap(categories);
  for (const cat of categories) {
    if (cat.url !== undefined) {
      const url = normalizeCategoryUrl(cat.url);
      if (url) {
        if (cat.url !== url) { cat.url = url; changed = true; }
      } else {
        delete cat.url;
        changed = true;
      }
    }
    if (cat.parentId !== undefined && (!cat.parentId || cat.parentId === cat.id || !byId.has(cat.parentId))) {
      delete cat.parentId;
      changed = true;
    }
    if (cat.kind !== undefined && cat.kind !== "bookmark-folder") {
      delete cat.kind;
      changed = true;
    }
  }
  // 断环：逐节点走祖先链，重复出现即断开当前节点的父边
  for (const cat of categories) {
    const seen = new Set<string>();
    let cur: Category | undefined = cat;
    while (cur) {
      if (seen.has(cur.id)) {
        delete cat.parentId;
        changed = true;
        break;
      }
      seen.add(cur.id);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
  }
  // 超深上提：深度 >5 的节点改挂到其深度为 4 的祖先（保持相对归属，不丢）
  for (const cat of categories) {
    const depth = categoryDepth(categories, cat.id);
    if (depth <= MAX_CATEGORY_DEPTH) continue;
    const ancestors = categoryAncestors(categories, cat.id); // 父→根
    const target = ancestors[depth - MAX_CATEGORY_DEPTH]; // 深度恰为 4 的祖先
    if (target && cat.parentId !== target.id) {
      cat.parentId = target.id;
      changed = true;
    }
  }
  return changed;
}

/** 直接子级（按 order、名称排序） */
export function childCategories(categories: Category[], parentId: string | undefined): Category[] {
  return (categories || [])
    .filter((c) => (c.parentId || undefined) === (parentId || undefined))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export interface FlatCategory {
  cat: Category;
  depth: number; // 1 起
}

/**
 * 深度优先摊平分类树（下拉选择/侧栏渲染共用）。
 * roots 给定时只从这些根开始；否则从全部顶级开始。
 * 环/悬空节点兜底追加在末尾（深度 1），保证不丢。
 */
export function flattenCategoryTree(categories: Category[], roots?: Category[]): FlatCategory[] {
  const out: FlatCategory[] = [];
  const seen = new Set<string>();
  // 子级索引一次建好：旧版每节点全表 filter+sort，500 分类 O(n²)
  const childrenOf = new Map<string, Category[]>();
  for (const c of categories || []) {
    const key = c.parentId || "";
    const list = childrenOf.get(key);
    if (list) list.push(c); else childrenOf.set(key, [c]);
  }
  for (const list of childrenOf.values()) {
    list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }
  const walk = (cat: Category, depth: number) => {
    if (seen.has(cat.id) || depth > MAX_CATEGORY_DEPTH + 2) return;
    seen.add(cat.id);
    out.push({ cat, depth });
    for (const child of childrenOf.get(cat.id) || []) walk(child, depth + 1);
  };
  const start = roots ?? childrenOf.get("") ?? [];
  for (const root of start) walk(root, 1);
  if (!roots) {
    for (const cat of categories || []) if (!seen.has(cat.id)) walk(cat, 1);
  }
  return out;
}

/** 分类路径名（根→自身），如 ["学习", "语言", "英语"] */
export function categoryPath(categories: Category[], id: string): string[] {
  const byId = categoryMap(categories);
  const self = byId.get(id);
  if (!self) return [];
  return [...categoryAncestors(categories, id).reverse().map((c) => c.name), self.name];
}
