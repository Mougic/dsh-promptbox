// benchmark.test.ts — 性能预算（规格 3.11）
// 预算：1000 卡搜索 < 50ms；面板打开 < 100ms（以状态加载+首屏派生计）
import { test } from "node:test";
import assert from "node:assert/strict";
import { searchCards, buildTagIndex, emptyState, Store } from "../core/store.ts";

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
