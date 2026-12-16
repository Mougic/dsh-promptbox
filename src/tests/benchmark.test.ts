// benchmark.test.ts — 性能预算（规格 3.11）
// 预算：1000 卡搜索 < 50ms；面板打开 < 100ms（以状态加载+首屏派生计）
//     1000 卡首屏派生（分类+筛选+排序）< 20ms；3000 卡窗口化首屏 < 60ms
import { test } from "node:test";
import assert from "node:assert/strict";
import { searchCards, buildTagIndex, emptyState, Store } from "../core/store.ts";
import { visibleCards, windowLimit } from "../client/logic.ts";

function synthCards(n) {
  const cats = ["学习理解", "内容创作", "分析判断", "构思设计", "工程执行"];
  const cards = [];
  for (let i = 0; i < n; i++) {
    cards.push({
      id: "pp" + i,
      title: "标题 " + i,
      prompt: "正文内容 summary analyze create " + i,
      categoryId: cats[i % cats.length],
      tags: ["标签" + (i % 20), "通用"],
      badges: [],
      order: i * 100,
      deletedAt: undefined,
    });
  }
  return cards;
}

test("1000 卡搜索 < 50ms", () => {
  const cards = synthCards(1000);
  const idx = buildTagIndex(cards);
  const t0 = performance.now();
  for (let i = 0; i < 10; i++) searchCards(cards, "summary 通用", "标签1", idx);
  const avg = (performance.now() - t0) / 10;
  assert.ok(avg < 50, "平均搜索耗时 " + avg.toFixed(2) + "ms 超出预算 50ms");
});

test("标签索引构建 < 50ms（1000 卡）", () => {
  const cards = synthCards(1000);
  const t0 = performance.now();
  buildTagIndex(cards);
  const cost = performance.now() - t0;
  assert.ok(cost < 50, "索引构建 " + cost.toFixed(2) + "ms 超出预算");
});

test("面板打开（状态加载 + 首屏派生）< 100ms", () => {
  const state = { ...emptyState(), cards: synthCards(1000) };
  const t0 = performance.now();
  const store = new Store({ getItem: () => null, setItem: () => {}, removeItem: () => {} }, state);
  buildTagIndex(store.state.cards);
  searchCards(store.state.cards, "", "", store.tagIndex);
  const cost = performance.now() - t0;
  assert.ok(cost < 100, "首屏耗时 " + cost.toFixed(2) + "ms 超出预算 100ms");
});

test("1000 卡首屏派生（分类 + 筛选 + 排序）< 20ms", () => {
  const state: any = { ...emptyState(), cards: synthCards(1000) };
  const t0 = performance.now();
  for (let i = 0; i < 5; i++) visibleCards(state, { categoryId: "cat_all", query: "", tag: "", badge: "" }, "usage");
  const avg = (performance.now() - t0) / 5;
  assert.ok(avg < 20, "首屏派生 " + avg.toFixed(2) + "ms 超出预算 20ms");
});

test("3000 卡窗口化：派生 + 首屏 60 张切片 < 60ms", () => {
  const state: any = { ...emptyState(), cards: synthCards(3000) };
  const t0 = performance.now();
  let window = visibleCards(state, { categoryId: "cat_all", query: "", tag: "", badge: "" }, "usage");
  window = window.slice(0, windowLimit(window.length, 300, 60, 0));
  const cost = performance.now() - t0;
  assert.equal(window.length, 60, "首屏只取窗口内的一页");
  assert.ok(cost < 60, "窗口化首屏 " + cost.toFixed(2) + "ms 超出预算 60ms");
});

// ---------- v3.2 性能：搜索综合排序 / 收藏夹解析 / 分类树摊平 ----------
import { rankCards } from "../client/logic.ts";
import { parseBookmarksHtml } from "../core/bookmarks.ts";
import { flattenCategoryTree } from "../core/categories.ts";

test("v3.2：1000 卡搜索综合排序 < 50ms", () => {
  const cards = synthCards(1000).map((c, i) => ({
    ...c, usageCount: i % 50, lastUsedAt: Date.now() - i * 3600000, pinned: i % 100 === 0,
  }));
  const t0 = performance.now();
  for (let i = 0; i < 10; i++) rankCards(cards as any, "summary 通用", cards as any);
  const avg = (performance.now() - t0) / 10;
  assert.ok(avg < 50, "平均排序耗时 " + avg.toFixed(2) + "ms 超出预算 50ms");
});

test("v3.2：1000 条收藏夹解析 < 50ms", () => {
  let html = "<DL><p><DT><H3>书签栏</H3><DL><p>";
  for (let i = 0; i < 1000; i++) {
    html += `<DT><A HREF="https://example.com/${i}">链接 ${i}</A>`;
  }
  html += "</DL><p></DL>";
  const t0 = performance.now();
  const parsed = parseBookmarksHtml(html);
  const cost = performance.now() - t0;
  assert.equal(parsed.links.length, 1000);
  assert.ok(cost < 50, "解析耗时 " + cost.toFixed(2) + "ms 超出预算 50ms");
});

test("v3.2：500 分类树摊平 < 20ms", () => {
  const cats: any[] = [];
  for (let i = 0; i < 500; i++) {
    cats.push({
      id: "c" + i, name: "类" + i, order: i * 100,
      parentId: i >= 5 ? "c" + Math.floor((i - 5) / 5) : undefined,
    });
  }
  const t0 = performance.now();
  for (let i = 0; i < 10; i++) flattenCategoryTree(cats);
  const avg = (performance.now() - t0) / 10;
  assert.ok(avg < 20, "平均摊平耗时 " + avg.toFixed(2) + "ms 超出预算 20ms");
});
