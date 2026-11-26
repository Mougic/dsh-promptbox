// store-advanced.test.ts — P0 修复与 P1 功能的回归测试
import { test } from "node:test";
import assert from "node:assert/strict";
import { Store, BUILTIN_IDS, emptyState, needsReorder, estimateBytes } from "../core/store.ts";

function memStorage() {
  const data = new Map();
  return {
    getItem(k) { return data.get(k) ?? null; },
    setItem(k, v) { data.set(k, v); },
    removeItem(k) { data.delete(k); },
  };
}

function newStore() {
  return new Store(memStorage(), emptyState());
}

test("Store 无 state 参数时从存储加载，缺省不报错", () => {
  const s = memStorage();
  const store = new Store(s);
  assert.equal(store.state.version, 1);
  assert.equal(store.state.categories.length, 3);
});

test("删除预置卡记入 dismissedPresetIds，不复活", () => {
  const store = new Store(memStorage(), emptyState());
  const c = store.addCard({ title: "预置卡", prompt: "p", presetId: "learn-summary" });
  store.removeCard(c.id);
  assert.ok(store.state.dismissedPresetIds.includes("learn-summary"));
});

test("dismissedPresetIds 上限 200 LRU", () => {
  const store = newStore();
  for (let i = 0; i < 260; i++) store.dismissPreset("p" + i);
  assert.equal(store.state.dismissedPresetIds.length, 200);
  assert.ok(!store.state.dismissedPresetIds.includes("p0"));
  assert.ok(store.state.dismissedPresetIds.includes("p259"));
});

test("30 天自动清理已删卡", () => {
  const store = newStore();
  const c = store.addCard({ title: "旧卡", prompt: "p" });
  store.state.cards.find((x) => x.id === c.id).deletedAt = Date.now() - 31 * 24 * 3600 * 1000;
  const n = store.purgeExpiredDeleted();
  assert.equal(n, 1);
  assert.equal(store.state.cards.find((x) => x.id === c.id), undefined);
});

test("副本不打乱既有排序（仅差值<1 才重排）", () => {
  const store = newStore();
  const a = store.addCard({ title: "A", prompt: "" });
  const b = store.addCard({ title: "B", prompt: "" });
  // 人为制造用户自定义顺序
  b.order = 5000;
  const copy = store.duplicateCard(a.id);
  assert.equal(store.state.cards.find((x) => x.id === b.id).order, 5000, "原卡顺序保持");
  assert.ok(copy.order > 0);
});

test("needsReorder：相邻差<1 触发", () => {
  const cards = [
    { categoryId: "k", order: 100, deletedAt: undefined },
    { categoryId: "k", order: 100, deletedAt: undefined },
  ];
  assert.equal(needsReorder(cards, "k"), true);
  cards[1].order = 200;
  assert.equal(needsReorder(cards, "k"), false);
});

test("importCards merge：按 id/presetId 去重，跳过原因可查", () => {
  const store = newStore();
  store.addCard({ title: "已存在", prompt: "x", presetId: "learn-summary" });
  const r = store.importCards(
    [
      { title: "已存在", prompt: "x", presetId: "learn-summary" },
      { title: "新卡", prompt: "y", categoryName: "我的分类" },
      { title: "", prompt: "z" },
    ],
    [{ id: "cat_x", name: "我的分类" }],
    "merge",
  );
  assert.equal(r.added.length, 1);
  assert.equal(r.added[0].title, "新卡");
  assert.equal(r.skipped.length, 2);
  assert.ok(r.skipped.some((s) => s.reason === "已存在"));
  assert.ok(r.skipped.some((s) => s.reason === "缺少标题"));
  // 分类按名字并入
  assert.ok(store.state.categories.some((c) => c.name === "我的分类"));
});

test("importCards replace：清空旧卡保留内置 Tab", () => {
  const store = newStore();
  store.addCard({ title: "旧", prompt: "x" });
  store.addCategory("用户分类");
  const r = store.importCards([{ title: "新", prompt: "y" }], [], "replace");
  assert.equal(r.added.length, 1);
  assert.equal(store.state.cards.length, 1);
  assert.ok(store.state.categories.some((c) => c.builtin === "quick"));
  assert.ok(!store.state.categories.some((c) => c.name === "用户分类"));
});

test("容量监控：比例与 80% 预警判定", () => {
  const store = newStore();
  assert.ok(store.storageUsage().used > 0);
  assert.equal(store.needsCapacityWarning(), false);
});

test("estimateBytes 为 UTF-8 字节数", () => {
  assert.equal(estimateBytes("abc"), 3);
  assert.equal(estimateBytes("中"), 3);
});

test("内置 id 常量集中定义", () => {
  assert.equal(BUILTIN_IDS.quick, "cat_quick");
  assert.equal(BUILTIN_IDS.all, "cat_all");
  assert.equal(BUILTIN_IDS.import, "cat_import");
});
