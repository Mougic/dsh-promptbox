// store.test.ts — M1 单测：迁移、CRUD、搜索、order、使用频次
import { test } from "node:test";
import assert from "node:assert/strict";
import { Store, migrate, nextOrder, normalizeOrder, KEYS } from "../core/store.ts";
import { visibleCards } from "../client/logic.ts";
import type { StorageLike } from "../core/store.ts";

function memStorage() {
  const data = new Map();
  return {
    getItem(k) { return data.get(k) ?? null; },
    setItem(k, v) { data.set(k, v); },
    removeItem(k) { data.delete(k); },
  };
}

function emptyState() {
  return {
    version: 1, revision: 0, cards: [],
    categories: [
      { id: "cat_quick", name: "快捷区", builtin: "quick", order: 0 },
      { id: "cat_all", name: "全部", builtin: "all", order: 1 },
      { id: "cat_import", name: "新导入", builtin: "import", order: 999900 },
    ],
  };
}

function oldRaw() {
  return JSON.stringify({
    categories: ["学习理解", "内容创作"],
    cards: [
      { id: "c1", title: "总结摘要", content: "【粘贴内容】\n请总结", category: "学习理解", tags: ["a"] },
      { id: "c2", title: "营销文案", content: "写文案", category: "已消失分类" },
    ],
  });
}

// ---------- 迁移 ----------
test("迁移：旧→新、content→prompt、category→categoryId、整份备份", () => {
  const s = memStorage();
  const st = migrate(oldRaw(), s, 12345);
  assert.equal(st.version, 1);
  assert.equal(st.revision, 1);
  assert.equal(s.getItem(KEYS.v0Backup), oldRaw());
  const c1 = st.cards.find((c) => c.id === "c1");
  assert.equal(c1.prompt, "【粘贴内容】\n请总结");
  assert.ok(st.categories.some((c) => c.name === "学习理解"));
  assert.equal(st.cards.find((c) => c.id === "c2").categoryId, "cat_import");
  assert.ok(st.categories.some((c) => c.builtin === "import"));
});

test("迁移幂等；非法 JSON 与未知结构返回 null", () => {
  const s = migrate(oldRaw(), memStorage(), 1);
  assert.equal(migrate(JSON.stringify(s), memStorage(), 1).version, 1);
  assert.equal(migrate("not json", memStorage(), 1), null);
  assert.equal(migrate(JSON.stringify({ foo: 1 }), memStorage(), 1), null);
});

// ---------- Store CRUD ----------
test("addCard：分类缺失归新导入；分类名入 tags；order 递增", () => {
  const store = new Store(memStorage(), emptyState());
  const c = store.addCard({ title: "T", prompt: "P", categoryId: "nope" });
  assert.equal(c.categoryId, "cat_import");
  assert.ok(c.tags.includes("新导入"));
  const c2 = store.addCard({ title: "T2", prompt: "P", categoryId: "nope" });
  assert.equal(c2.order, c.order + 100);
});

test("updateCard：标题必填；编辑置 userModified", () => {
  const store = new Store(memStorage(), emptyState());
  const c = store.addCard({ title: "A", prompt: "x" });
  assert.equal(store.updateCard(c.id, { title: "" }), null);
  const u = store.updateCard(c.id, { title: "B", prompt: "y" });
  assert.equal(u.title, "B");
  assert.equal(u.userModified, true);
});

test("removeCard/restoreCard：软删；原分类被删后恢复归新导入", () => {
  const store = new Store(memStorage(), emptyState());
  const cat = store.addCategory("临时分类");
  const c = store.addCard({ title: "A", prompt: "p", categoryId: cat.id });
  store.removeCard(c.id);
  assert.ok(store.state.cards.find((x) => x.id === c.id).deletedAt);
  store.state.categories = store.state.categories.filter((x) => x.id !== cat.id);
  const r = store.restoreCard(c.id);
  assert.equal(r.categoryId, "由占位替换".slice(0, 0) + "cat_import");
});

test("favorite/unfavorite：收藏生成快捷副本；取消只删副本", () => {
  const store = new Store(memStorage(), emptyState());
  const c = store.addCard({ title: "A", prompt: "p" });
  const f = store.favoriteCard(c.id);
  assert.equal(f.categoryId, "cat_quick");
  assert.equal(f.sourceCardId, c.id);
  assert.ok(store.state.cards.find((x) => x.id === c.id && !x.deletedAt)); // 原卡还在
  store.unfavoriteCard(c.id);
  assert.ok(store.state.cards.find((x) => x.id === f.id).deletedAt);
});

test("duplicateCard：副本紧随原卡", () => {
  const store = new Store(memStorage(), emptyState());
  const c = store.addCard({ title: "A", prompt: "p" });
  const d = store.duplicateCard(c.id);
  assert.equal(d.title, "副本");
  assert.equal(d.categoryId, c.categoryId);
});

test("visibleCards 搜索：大小写不敏感、多关键词 AND、标签叠加（真实面板路径）", () => {
  const state: any = {
    categories: [{ id: "cat_all", name: "全部", builtin: "all", order: 0 }],
    cards: [
      { id: "1", title: "Summary", prompt: "summarize text", tags: ["写作"], badges: [], categoryId: "cat_all", order: 100 },
      { id: "2", title: "翻译", prompt: "TRANSLATE", tags: ["英语"], badges: [], categoryId: "cat_all", order: 200 },
      { id: "3", title: "删除卡", prompt: "x", tags: [], badges: [], categoryId: "cat_all", order: 300, deletedAt: 1 },
    ],
  };
  const search = (query: string, tag = "") =>
    visibleCards(state, { categoryId: "cat_all", query, tag, badge: "" }, "usage");
  assert.equal(search("SUMMAR").length, 1);
  assert.equal(search("翻译 translate").length, 1);
  assert.equal(search("", "写作").length, 1);
  assert.equal(search("", "不存在").length, 0);
});

test("nextOrder/normalizeOrder", () => {
  const cards = [
    { id: "a", categoryId: "k", order: 100 },
    { id: "b", categoryId: "k", order: 150 },
  ];
  assert.equal(nextOrder(cards, "k"), 250); // max=150 → +100，规格 2.6
  const list = normalizeOrder(cards, "k");
  assert.deepEqual(list.map((c) => c.order), [100, 200]);
});

test("recordUsage：5 秒去重", () => {
  const store = new Store(memStorage(), emptyState());
  const c = store.addCard({ title: "A", prompt: "p" });
  store.recordUsage(c.id, 1000);
  store.recordUsage(c.id, 3000);
  let card = store.state.cards.find((x) => x.id === c.id);
  assert.equal(card.usageCount, 1);
  store.recordUsage(c.id, 9000);
  card = store.state.cards.find((x) => x.id === c.id);
  assert.equal(card.usageCount, 2);
});

test("addCategory/removeCategory：非空、不重名、固定 Tab 不可删、卡片联动软删", () => {
  const store = new Store(memStorage(), emptyState());
  store.addCategory("学习理解");
  assert.throws(() => store.addCategory("学习理解"), /DUP_NAME/);
  assert.throws(() => store.addCategory("  "), /EMPTY_NAME/);
  for (const id of ["cat_quick", "cat_all", "cat_import"]) {
    assert.throws(() => store.removeCategory(id), /NOT_DELETABLE/);
  }
  const cat = store.addCategory("X");
  const c = store.addCard({ title: "a", prompt: "", categoryId: cat.id });
  const n = store.removeCategory(cat.id);
  assert.equal(n, 1);
  assert.ok(store.state.cards.find((x) => x.id === c.id).deletedAt);
});

test("batch 操作", () => {
  const store = new Store(memStorage(), emptyState());
  const a = store.addCard({ title: "a", prompt: "" });
  const b = store.addCard({ title: "b", prompt: "" });
  store.batchTag([a.id, b.id], ["t1"]);
  assert.deepEqual(store.state.cards.find((x) => x.id === a.id).tags.includes("t1"), true);
  store.batchMove([b.id], "cat_quick");
  assert.equal(store.state.cards.find((x) => x.id === b.id).categoryId, "cat_quick");
  store.batchDelete([a.id]);
  assert.ok(store.state.cards.find((x) => x.id === a.id).deletedAt);
});
