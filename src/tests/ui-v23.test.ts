// ui-v23.test.ts — 2.3.0 检核：分类归一化、三级标签、Markdown 解析、搜索命中、排序持久化
import { test } from "node:test";
import assert from "node:assert/strict";
import { Store, KEYS, normalizeCategories, BUILTIN_IDS } from "../core/store.ts";
import { cleanTagLabel, tagTaxonomy, markdownBlocks, matchRanges, railCategories, sortCards, visibleCards, clampPopover } from "../client/logic.ts";

function memStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
    removeItem: (k: string) => { data.delete(k); },
  };
}

function baseState() {
  return {
    version: 1,
    revision: 0,
    cards: [] as any[],
    categories: [
      { id: "cat_quick", name: "快捷区", builtin: "quick", order: 0 },
      { id: "cat_all", name: "全部", builtin: "all", order: 1 },
      { id: "cat_import", name: "新导入", builtin: "import", order: 999900 },
    ] as any[],
  };
}

// #1 侧栏只保留一个「全部」；空名/重复分类被清理
test("normalizeCategories：重复「全部」合并、空名分类丢弃、卡片归入新导入", () => {
  const state: any = baseState();
  state.categories.push(
    { id: "cat_all", name: "", order: 2 },          // 同 id 重复项，名称丢失
    { id: "ghost_1", name: "", order: 3 },          // 空名用户分类
    { id: "ghost_2", name: "   ", order: 4 },       // 纯空格
  );
  state.cards.push({ id: "c1", title: "A", prompt: "x", categoryId: "ghost_1", order: 1 });
  const changed = normalizeCategories(state);
  assert.equal(changed, true);
  const all = state.categories.filter((c: any) => c.builtin === "all");
  assert.equal(all.length, 1, "只有一条全部");
  assert.equal(all[0].name, "全部");
  assert.equal(state.categories.some((c: any) => c.id === "ghost_1"), false);
  assert.equal(state.cards[0].categoryId, BUILTIN_IDS.import, "悬空卡片归入新导入");
});

// #4 三级标签：分类 → 预置小类 → 用户 tag，全局去重
test("tagTaxonomy：按分类分组且 badge/tag 全局不重复", () => {
  const state: any = baseState();
  state.categories.push({ id: "cat_a", name: "甲", builtin: "primary", order: 10 });
  state.categories.push({ id: "cat_b", name: "乙", builtin: "primary", order: 20 });
  state.cards.push(
    { id: "c1", categoryId: "cat_a", title: "1", prompt: "p", badges: ["通用"], tags: ["写作"], order: 1 },
    { id: "c2", categoryId: "cat_a", title: "2", prompt: "p", badges: ["通用", "深研"], tags: ["写作"], order: 2 },
    { id: "c3", categoryId: "cat_b", title: "3", prompt: "p", badges: ["通用"], tags: ["写作"], order: 3 },
  );
  const groups = tagTaxonomy(state);
  const badges = groups.flatMap((g) => g.badges);
  const tags = groups.flatMap((g) => g.tags);
  assert.deepEqual([...new Set(badges)], badges, "badge 不重复");
  assert.deepEqual([...new Set(tags)], tags, "tag 不重复");
  assert.ok(groups.some((g) => g.label === "甲" && g.badges.includes("深研")));
});

// #6 Markdown 分段解析
test("markdownBlocks：段落 / 列表 / 标题 / 代码块", () => {
  const blocks = markdownBlocks("## 标题\n正文一\n\n- 条目\n```\ncode\n```");
  assert.deepEqual(blocks.map((b) => b.kind), ["h", "p", "li", "code"]);
  assert.equal(blocks[0].text, "标题");
  assert.equal(blocks[2].text, "条目");
});

// #18 命中区间：大小写不敏感、包含匹配
test("matchRanges：忽略大小写并返回全部区间", () => {
  const ranges = matchRanges("Hello hello HELLO", "hello");
  assert.equal(ranges.length, 3);
  assert.deepEqual(ranges[0], [0, 5]);
});

// #11/#7 排序策略：默认按使用频次；手动顺序按 order
test("sortCards：usage 降序、manual 按 order；reorder 后持久化", () => {
  const cards: any[] = [
    { id: "a", title: "A", prompt: "p", order: 1, usageCount: 1 },
    { id: "b", title: "B", prompt: "p", order: 2, usageCount: 9 },
    { id: "c", title: "C", prompt: "p", order: 3, usageCount: 5 },
  ];
  assert.deepEqual(sortCards(cards, "usage").map((c) => c.id), ["b", "c", "a"]);
  assert.deepEqual(sortCards(cards, "manual").map((c) => c.id), ["a", "b", "c"]);

  // 拖拽排序写盘 → 重新加载仍保持
  const storage = memStorage();
  const state = baseState();
  state.categories.push({ id: "cat_x", name: "X", builtin: "primary", order: 10 });
  const store = new Store(storage, state);
  const a = store.addCard({ title: "A", prompt: "a", tags: [], categoryId: "cat_x" });
  const b = store.addCard({ title: "B", prompt: "b", tags: [], categoryId: "cat_x" });
  const c = store.addCard({ title: "C", prompt: "c", tags: [], categoryId: "cat_x" });
  store.reorderCards([c.id, a.id, b.id]);
  const reloaded = new Store(storage, JSON.parse(storage.getItem(KEYS.state) as string));
  const order = reloaded.state.cards
    .filter((x) => x.categoryId === "cat_x")
    .sort((x, y) => x.order - y.order)
    .map((x) => x.title);
  assert.deepEqual(order, ["C", "A", "B"]);
});

test("固定卡片与分类：固定项不参与使用频率排序，取消后恢复", () => {
  const cards: any[] = [
    { id: "a", order: 1, usageCount: 1 },
    { id: "b", order: 2, usageCount: 1, pinned: true },
    { id: "c", order: 3, usageCount: 50 },
  ];
  assert.deepEqual(sortCards(cards, "usage").map((c) => c.id), ["b", "c", "a"]);
  cards[1].pinned = false;
  assert.deepEqual(sortCards(cards, "usage").map((c) => c.id), ["c", "a", "b"]);

  const state: any = baseState();
  state.categories.push(
    { id: "cat_a", name: "甲", order: 10 },
    { id: "cat_b", name: "乙", order: 20, pinned: true },
  );
  assert.deepEqual(railCategories(state).slice(0, 3).map((c) => c.id), ["cat_all", "cat_b", "cat_quick"]);
  state.categories.find((c: any) => c.id === "cat_b").pinned = false;
  assert.equal(railCategories(state)[1].id, "cat_quick");
});

test("cleanTagLabel：去掉预置徽标的 emoji / 符号前缀", () => {
  assert.equal(cleanTagLabel("📖 通用"), "通用");
  assert.equal(cleanTagLabel("⚖ 通用"), "通用");
  assert.equal(cleanTagLabel("🧠 高频"), "高频");
  assert.equal(cleanTagLabel("深度研究"), "深度研究");
});

test("tagTaxonomy：徽标去符号后仍全局不重复", () => {
  const state: any = baseState();
  state.cards.push(
    { id: "x1", categoryId: state.categories[0].id, title: "a", prompt: "p", badges: ["📖 通用"], tags: [], order: 1 },
    { id: "x2", categoryId: state.categories[0].id, title: "b", prompt: "p", badges: ["通用"], tags: [], order: 2 },
  );
  const badges = tagTaxonomy(state).flatMap((g) => g.badges);
  assert.equal(badges.filter((b) => b === "通用").length, 1);
  assert.ok(!badges.some((b) => /📖|⚖|🧠/u.test(b)));
});

// #2/#18 列表按分类过滤且命中关键词
test("visibleCards：分类 + 关键词（AND）过滤", () => {
  const state: any = baseState();
  state.categories.push({ id: "cat_x", name: "X", builtin: "primary", order: 10 });
  state.cards.push(
    { id: "1", categoryId: "cat_x", title: "营销文案", prompt: "写文案", tags: ["marketing"], order: 1 },
    { id: "2", categoryId: "cat_x", title: "总结摘要", prompt: "总结", tags: [], order: 2 },
  );
  const hit = visibleCards(state, { categoryId: "cat_x", query: "营销", tag: "" });
  assert.deepEqual(hit.map((c) => c.id), ["1"]);
  const none = visibleCards(state, { categoryId: "cat_x", query: "营销 总结", tag: "" });
  assert.equal(none.length, 0);
});

// ---------- 浮层定位：不越界、能翻转、超高内部滚动 ----------
const VP = { w: 1280, h: 800 };

test("clampPopover：常规位置保持在锚点下方", () => {
  const pos = clampPopover({ left: 400, top: 200, right: 500, bottom: 240 }, { w: 200, h: 160 }, VP, { gap: 6 });
  assert.equal(pos.left, 400);
  assert.equal(pos.top, 246);
  assert.equal(pos.maxHeight, undefined);
});

test("clampPopover：底部空间不足时翻转到锚点上方", () => {
  const pos = clampPopover({ left: 400, top: 700, right: 500, bottom: 740 }, { w: 200, h: 200 }, VP, { gap: 6 });
  assert.ok(pos.top + 200 <= 740, `top=${pos.top} 应与锚点不重叠`);
  assert.ok(pos.top >= 8);
});

test("clampPopover：右侧越界左移且四边留 8px", () => {
  const pos = clampPopover({ left: 1200, top: 100, right: 1270, bottom: 140 }, { w: 260, h: 120 }, VP);
  assert.equal(pos.left, 1012);
  assert.ok(pos.left + 260 <= VP.w - 8 + 0.001);
});

test("clampPopover：传入面板 bounds 时浮层不越出面板", () => {
  const panel = { left: 32, top: 34, right: 912, bottom: 646 };
  const pos = clampPopover({ left: 880, top: 100, right: 900, bottom: 130 }, { w: 248, h: 300 }, VP, { gap: 6, bounds: panel });
  assert.ok(pos.left >= panel.left + 8, `left=${pos.left}`);
  assert.ok(pos.left + 248 <= panel.right - 8, `right=${pos.left + 248}`);
  assert.ok(pos.top >= panel.top + 8);
  assert.ok(pos.top + 300 <= panel.bottom - 8);
});

test("clampPopover：穷举小范围锚点与尺寸都不越界", () => {
  for (const left of [0, 3, 640, 1275]) {
    for (const top of [0, 5, 400, 795]) {
      for (const w of [40, 180, 600, 1400]) {
        for (const h of [30, 120, 500, 900]) {
          const pos = clampPopover({ left, top, right: left + 60, bottom: top + 30 }, { w, h }, VP, { gap: 6 });
          assert.ok(pos.left >= 8, `left=${pos.left}`);
          assert.ok(pos.top >= 8, `top=${pos.top}`);
          if (w <= VP.w - 16) assert.ok(pos.left + w <= VP.w - 8, `left+w=${pos.left + w}`);
          if (!pos.maxHeight && h <= VP.h - 16) assert.ok(pos.top + h <= VP.h - 8, `top+h=${pos.top + h}`);
          if (h > VP.h - 16) assert.equal(pos.maxHeight, VP.h - 16);
        }
      }
    }
  }
});
