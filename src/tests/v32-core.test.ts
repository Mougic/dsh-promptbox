// v32-core.test.ts — v3.2 插件线：下拉定位/多级分类/链接/收藏夹/搜索排序
import { test } from "node:test";
import assert from "node:assert/strict";
import { Store, emptyState, normalizeCategories } from "../core/store.ts";
import {
  MAX_CATEGORY_DEPTH, categoryDepth, descendantIds, flattenCategoryTree,
  normalizeCategoryUrl, repairCategoryTree, validateParentPlacement, wouldCreateCycle,
} from "../core/categories.ts";
import { parseBookmarksHtml, planBookmarkImport, linkDomain } from "../core/bookmarks.ts";
import { exportJson, exportMarkdown, parseJson, parseMarkdown } from "../core/transfer.ts";
import {
  SEARCH_WEIGHTS, cardSearchScore, categoryCards, categoryCount, clampPopover,
  rankCards, searchLinks, visibleCards,
} from "../client/logic.ts";

const mem = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, v); },
    removeItem: (k: string) => { m.delete(k); },
  };
};
const newStore = () => new Store(mem(), emptyState());

// ---------- 下拉定位纯逻辑（全部标签下拉无选项回归） ----------
test("clampPopover：下方空间不足向上翻转，上方充足不翻", () => {
  const vp = { w: 1000, h: 800 };
  const low = clampPopover({ left: 100, top: 700, right: 300, bottom: 734 }, { w: 248, h: 340 }, vp, { gap: 6 });
  assert.equal(low.flipped, true);
  assert.ok(low.top + 340 <= 700, "翻转后浮层在锚点上方");
  const high = clampPopover({ left: 100, top: 60, right: 300, bottom: 94 }, { w: 248, h: 340 }, vp, { gap: 6 });
  assert.equal(high.flipped, false);
  assert.equal(high.top, 100);
  const right = clampPopover({ left: 900, top: 60, right: 990, bottom: 94 }, { w: 248, h: 200 }, vp);
  assert.ok(right.left + 248 <= 1000 - 8, "右边缘不越界");
});

// ---------- 链接校验 ----------
test("normalizeCategoryUrl：仅 http/https", () => {
  assert.equal(normalizeCategoryUrl("https://example.com/a?b=1"), "https://example.com/a?b=1");
  assert.equal(normalizeCategoryUrl(" http://example.com "), "http://example.com/");
  for (const bad of ["javascript:alert(1)", "data:text/html,x", "file:///etc/passwd", "ftp://x.com", "example.com", "", "  ", null, undefined, 42]) {
    assert.equal(normalizeCategoryUrl(bad as any), null, String(bad));
  }
});

// ---------- 多级分类 ----------
test("多级分类：建 5 级成功、第 6 级拦截（新建/移动）", () => {
  const store = newStore();
  let parent: string | undefined;
  const ids: string[] = [];
  for (let i = 1; i <= MAX_CATEGORY_DEPTH; i++) {
    const cat = store.addCategory("层" + i, undefined, { parentId: parent });
    ids.push(cat.id);
    parent = cat.id;
    assert.equal(categoryDepth(store.state.categories, cat.id), i);
  }
  assert.throws(() => store.addCategory("层6", undefined, { parentId: parent }), /MAX_DEPTH/);
  // 移动：把带子树的分类挂到深处使总深度超 5 也拦截
  const other = store.addCategory("另一支");
  const otherChild = store.addCategory("另一支子", undefined, { parentId: other.id });
  assert.throws(
    () => store.updateCategory(other.id, { parentId: ids[3] }),
    /MAX_DEPTH/,
  );
  store.updateCategory(otherChild.id, { parentId: ids[3] }); // 深度 5，合法
  assert.equal(categoryDepth(store.state.categories, otherChild.id), 5);
});

test("多级分类：环检测（移动到自己/子孙拦截）", () => {
  const store = newStore();
  const a = store.addCategory("A");
  const b = store.addCategory("B", undefined, { parentId: a.id });
  const c = store.addCategory("C", undefined, { parentId: b.id });
  assert.equal(wouldCreateCycle(store.state.categories, a.id, c.id), true);
  assert.equal(validateParentPlacement(store.state.categories, a.id, c.id), "CYCLE");
  assert.throws(() => store.updateCategory(a.id, { parentId: c.id }), /CYCLE/);
  assert.throws(() => store.updateCategory(a.id, { parentId: a.id }), /CYCLE/);
});

test("repairCategoryTree：环断开、悬空回顶级、超深上提、非法链接清除（属性式随机）", () => {
  let seed = 0xB00C;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let k = 0; k < 200; k++) {
    const cats: any[] = [];
    const n = 1 + Math.floor(rnd() * 20);
    for (let i = 0; i < n; i++) {
      cats.push({
        id: "c" + i, name: "类" + i, order: i * 100,
        parentId: rnd() < 0.7 ? "c" + Math.floor(rnd() * (n + 2)) : undefined,
        url: rnd() < 0.3 ? (rnd() < 0.5 ? "https://example.com/" + i : "javascript:x") : undefined,
      });
    }
    repairCategoryTree(cats);
    assert.equal(cats.length, n, `#${k} 不丢节点`);
    for (const cat of cats) {
      assert.ok(categoryDepth(cats, cat.id) <= MAX_CATEGORY_DEPTH, `#${k} ${cat.id} 深度≤5`);
      if (cat.parentId) assert.ok(cats.some((c) => c.id === cat.parentId), `#${k} 父级存在`);
      if (cat.url) assert.ok(cat.url.startsWith("https://"), `#${k} 链接合法`);
    }
    // 幂等
    const snapshot = JSON.stringify(cats);
    repairCategoryTree(cats);
    assert.equal(JSON.stringify(cats), snapshot, `#${k} 修复幂等`);
  }
});

test("父级筛选含全部子级卡片，计数含子级", () => {
  const store = newStore();
  const a = store.addCategory("父");
  const b = store.addCategory("子", undefined, { parentId: a.id });
  const c = store.addCategory("孙", undefined, { parentId: b.id });
  store.addCard({ title: "父卡", prompt: "x", categoryId: a.id });
  store.addCard({ title: "子卡", prompt: "x", categoryId: b.id });
  store.addCard({ title: "孙卡", prompt: "x", categoryId: c.id });
  assert.equal(categoryCards(store.state, a.id).length, 3);
  assert.equal(categoryCount(store.state, a.id), 3);
  assert.equal(categoryCount(store.state, b.id), 2);
  const visible = visibleCards(store.state, { categoryId: a.id, query: "", tag: "" });
  assert.equal(visible.length, 3);
});

test("删除父级：子级上提、本级卡片移上级不丢；叶子保持软删", () => {
  const store = newStore();
  const a = store.addCategory("祖");
  const b = store.addCategory("父", undefined, { parentId: a.id });
  const c = store.addCategory("子", undefined, { parentId: b.id });
  const card = store.addCard({ title: "父卡", prompt: "x", categoryId: b.id });
  const childCard = store.addCard({ title: "子卡", prompt: "x", categoryId: c.id });
  store.removeCategory(b.id);
  const cats = store.state.categories;
  assert.equal(cats.find((x) => x.id === c.id)?.parentId, a.id, "子级上提");
  assert.equal(store.state.cards.find((x) => x.id === card.id)?.categoryId, a.id, "本级卡移上级");
  assert.ok(!store.state.cards.find((x) => x.id === card.id)?.deletedAt, "卡不删");
  assert.equal(store.state.cards.find((x) => x.id === childCard.id)?.categoryId, c.id);
  // 叶子删除：卡片软删进最近删除（旧口径）
  store.removeCategory(c.id);
  assert.ok(store.state.cards.find((x) => x.id === childCard.id)?.deletedAt);
});

test("分类挂链接：新建/编辑/清除，非法拦截；同父级重名拦截、不同父级可同名", () => {
  const store = newStore();
  const a = store.addCategory("工具", undefined, { url: "https://example.com/tools" });
  assert.equal(a.url, "https://example.com/tools");
  assert.throws(() => store.addCategory("坏链", undefined, { url: "javascript:alert(1)" }), /INVALID_URL/);
  store.updateCategory(a.id, { url: null });
  assert.equal(store.state.categories.find((c) => c.id === a.id)?.url, undefined);
  store.updateCategory(a.id, { url: "https://example.com/new" });
  assert.equal(store.state.categories.find((c) => c.id === a.id)?.url, "https://example.com/new");
  const p1 = store.addCategory("父一");
  const p2 = store.addCategory("父二");
  store.addCategory("同名", undefined, { parentId: p1.id });
  store.addCategory("同名", undefined, { parentId: p2.id }); // 不同父级可同名
  assert.throws(() => store.addCategory("同名", undefined, { parentId: p1.id }), /DUP_NAME/);
});

test("旧单级数据兼容：normalize 不改旧分类，links 缺失不报错", () => {
  const state: any = emptyState();
  delete state.links;
  state.categories.push({ id: "cat_old", name: "旧分类", order: 800 });
  const before = JSON.stringify(state.categories);
  normalizeCategories(state);
  const after = state.categories.filter((c: any) => c.id === "cat_old");
  assert.deepEqual(after, [{ id: "cat_old", name: "旧分类", order: 800 }]);
  assert.ok(before.includes("cat_old"));
});

test("flattenCategoryTree：深度优先、深度标注、不丢悬空节点", () => {
  const cats: any[] = [
    { id: "a", name: "A", order: 100 },
    { id: "b", name: "B", order: 100, parentId: "a" },
    { id: "c", name: "C", order: 200 },
    { id: "d", name: "D", order: 100, parentId: "missing" },
  ];
  const flat = flattenCategoryTree(cats);
  assert.deepEqual(flat.map((x) => [x.cat.id, x.depth]), [["a", 1], ["b", 2], ["c", 1], ["d", 1]]);
  assert.deepEqual([...descendantIds(cats, "a")], ["b"]);
});

// ---------- 导入导出保留层级/链接/收藏夹 ----------
function richState() {
  const store = newStore();
  const a = store.addCategory("父类", undefined, { url: "https://example.com/a" });
  const b = store.addCategory("子类", undefined, { parentId: a.id });
  store.addCard({ title: "深卡", prompt: "正文内容", categoryId: b.id, tags: ["t"] });
  store.importBookmarks(parseBookmarksHtml(
    `<DL><p><DT><H3>收藏栏</H3><DL><p><DT><A HREF="https://example.com/x">示例站</A></DL><p></DL>`));
  return store;
}

test("JSON 导出→导入：parentId/url/kind/links 不丢", () => {
  const store = richState();
  const parsed = parseJson(exportJson(store.state, []));
  assert.equal(parsed.ok, true);
  const fresh = newStore();
  const result = fresh.importCards(parsed.data.cards, parsed.data.categories, "merge", parsed.data.links);
  assert.equal(result.linksAdded, 1);
  const cats = fresh.state.categories;
  const parent = cats.find((c) => c.name === "父类");
  const child = cats.find((c) => c.name === "子类");
  assert.equal(parent?.url, "https://example.com/a");
  assert.equal(child?.parentId, parent?.id);
  const folder = cats.find((c) => c.kind === "bookmark-folder");
  assert.equal(folder?.name, "收藏栏");
  assert.equal(fresh.state.links?.[0].folderId, folder?.id);
  assert.equal(fresh.state.cards.find((c) => c.title === "深卡")?.categoryId, child?.id);
  // 连导两次不翻倍（链接按网址去重）
  const again = fresh.importCards(parsed.data.cards, parsed.data.categories, "merge", parsed.data.links);
  assert.equal(again.linksAdded, 0);
  assert.equal(fresh.state.links?.length, 1);
});

test("Markdown 导出→导入：层级/链接/收藏夹不丢", () => {
  const store = richState();
  const md = exportMarkdown(store.state);
  assert.ok(md.includes("## 分类：父类 / 子类"), "标题带路径");
  assert.ok(md.includes("**链接**：https://example.com/a"));
  assert.ok(md.includes("## 收藏夹"));
  const parsed = parseMarkdown(md);
  assert.ok(parsed.categories.length >= 3);
  assert.equal(parsed.links.length, 1);
  const fresh = newStore();
  fresh.importCards(parsed.cards, parsed.categories, "merge", parsed.links);
  const parent = fresh.state.categories.find((c) => c.name === "父类");
  const child = fresh.state.categories.find((c) => c.name === "子类");
  assert.equal(parent?.url, "https://example.com/a");
  assert.equal(child?.parentId, parent?.id);
  assert.equal(fresh.state.links?.length, 1);
});

test("导入超 5 级分类：平铺修复不丢卡", () => {
  const categories: any[] = [];
  for (let i = 1; i <= 8; i++) {
    categories.push({ id: "deep" + i, name: "深" + i, order: i * 100, parentId: i > 1 ? "deep" + (i - 1) : undefined });
  }
  const store = newStore();
  store.importCards(
    [{ id: "ppdeep", title: "深处卡", prompt: "x", categoryId: "deep8" }],
    categories, "merge");
  for (const cat of store.state.categories) {
    assert.ok(categoryDepth(store.state.categories, cat.id) <= MAX_CATEGORY_DEPTH, cat.name);
  }
  assert.equal(store.state.cards.find((c) => c.id === "ppdeep")?.categoryId, "deep8");
});

// ---------- 收藏夹解析 ----------
const CHROME_HTML = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE><H1>Bookmarks</H1>
<DL><p>
<DT><H3 ADD_DATE="1" PERSONAL_TOOLBAR_FOLDER="true">书签栏</H3>
<DL><p>
<DT><A HREF="https://example.com/" ADD_DATE="1">Example &amp; Co</A>
<DT><H3>工具</H3>
<DL><p>
<DT><A HREF="https://tools.example.com/app">工具站</A>
<DT><A HREF="https://example.com/">重复链接</A>
<DT><A HREF="javascript:void(0)">脚本</A>
<DT><A HREF="place:folder=1">Firefox 占位</A>
</DL><p>
</DL><p>
<DT><A HREF="https://root.example.com/">根层链接</A>
</DL>`;

test("parseBookmarksHtml：层级/实体/去重/非 http 跳过", () => {
  const parsed = parseBookmarksHtml(CHROME_HTML);
  assert.equal(parsed.links.length, 3);
  assert.equal(parsed.duplicateInFile, 1);
  assert.equal(parsed.skippedInvalid, 2);
  const tool = parsed.links.find((l) => l.url.includes("tools."));
  assert.deepEqual(tool?.folderPath, ["书签栏", "工具"]);
  assert.equal(parsed.links[0].title, "Example & Co");
  assert.deepEqual(parsed.links.find((l) => l.url.includes("root."))?.folderPath, []);
  assert.deepEqual(parsed.folders, [["书签栏"], ["书签栏", "工具"]]);
});

test("parseBookmarksHtml：超 5 级文件夹合并平铺不丢链接", () => {
  let html = "<DL><p>";
  for (let i = 1; i <= 8; i++) html += `<DT><H3>层${i}</H3><DL><p>`;
  html += `<DT><A HREF="https://deep.example.com/">深链</A>`;
  html += "</DL>".repeat(9);
  const parsed = parseBookmarksHtml(html);
  assert.equal(parsed.links.length, 1);
  assert.equal(parsed.links[0].folderPath.length, MAX_CATEGORY_DEPTH);
  assert.deepEqual(parsed.links[0].folderPath, ["层1", "层2", "层3", "层4", "层5"]);
});

test("收藏夹导入：预览计数、入库去重、文件夹复用、整体删除只删副本", () => {
  const store = newStore();
  const parsed = parseBookmarksHtml(CHROME_HTML);
  const plan = planBookmarkImport(parsed, new Set());
  assert.deepEqual(
    { f: plan.folderCount, l: plan.linkCount, s: plan.skippedCount },
    { f: 2, l: 3, s: 3 },
  );
  const first = store.importBookmarks(parsed);
  assert.deepEqual(first, { foldersCreated: 2, linksAdded: 3, skipped: 3 });
  const second = store.importBookmarks(parsed);
  assert.equal(second.linksAdded, 0);
  assert.equal(second.foldersCreated, 0);
  assert.equal(store.state.links?.length, 3);
  const root = store.state.categories.find((c) => c.kind === "bookmark-folder" && !c.parentId);
  const removed = store.removeBookmarkFolder(root!.id);
  assert.equal(removed.folders, 2);
  assert.equal(removed.links, 2, "根层链接保留");
  assert.equal(store.state.links?.length, 1);
  assert.equal(linkDomain("https://www.example.com/x"), "example.com");
});

test("链接改名/删除/搜索（标题与域名）", () => {
  const store = newStore();
  store.importBookmarks(parseBookmarksHtml(CHROME_HTML));
  const link = store.state.links!.find((l) => l.url.includes("tools."))!;
  store.renameLink(link.id, "新名字");
  assert.equal(searchLinks(store.state.links!, "新名字").length, 1);
  assert.equal(searchLinks(store.state.links!, "tools.example").length, 1);
  assert.equal(searchLinks(store.state.links!, "不存在").length, 0);
  assert.equal(store.removeLink(link.id), true);
  assert.equal(store.removeLink(link.id), false);
});

// ---------- 搜索推荐排序 ----------
const card = (over: any) => ({
  id: over.id, title: over.title || "", prompt: over.prompt || "",
  categoryId: "cat_all", tags: over.tags || [], badges: over.badges || [],
  order: over.order ?? 100, createdAt: 0, updatedAt: 0,
  usageCount: over.usageCount || 0, lastUsedAt: over.lastUsedAt,
  pinned: over.pinned,
});

test("搜索权重：标题 > 标签 > 徽标 > 正文（单测固化）", () => {
  const now = Date.now();
  const inTitle = card({ id: "t", title: "翻译助手" });
  const inTag = card({ id: "g", title: "别的", tags: ["翻译"] });
  const inBadge = card({ id: "b", title: "别的", badges: ["翻译"] });
  const inPrompt = card({ id: "p", title: "别的", prompt: "请翻译这段" });
  const ranked = rankCards([inPrompt, inBadge, inTag, inTitle], "翻译", [], now);
  assert.deepEqual(ranked.map((c) => c.id), ["t", "g", "b", "p"]);
  assert.equal(cardSearchScore(inTitle, "翻译", [], now), SEARCH_WEIGHTS.title + SEARCH_WEIGHTS.titlePrefixBonus);
  assert.equal(cardSearchScore(card({ id: "e", title: "翻译" }), "翻译", [], now),
    SEARCH_WEIGHTS.title + SEARCH_WEIGHTS.titleExactBonus);
});

test("搜索权重：频率/固定/最近使用参与综合分，空查询推荐高频+最近", () => {
  const now = Date.now();
  const hot = card({ id: "hot", title: "甲", usageCount: 50, lastUsedAt: now });
  const cold = card({ id: "cold", title: "乙", usageCount: 0 });
  const pinned = card({ id: "pin", title: "丙", pinned: true });
  const ranked = rankCards([cold, pinned, hot], "", [], now);
  assert.equal(ranked[0].id, "hot", "高频+最近居首");
  assert.equal(ranked[2].id, "cold");
  // 同匹配度时高频在前
  const a = card({ id: "a", title: "总结一", usageCount: 0 });
  const b = card({ id: "b", title: "总结二", usageCount: 20, lastUsedAt: now });
  assert.deepEqual(rankCards([a, b], "总结", [], now).map((c) => c.id), ["b", "a"]);
});

test("visibleCards：多关键词 AND + 多标签筛选不被排序破坏", () => {
  const state: any = {
    version: 1, revision: 1,
    categories: [{ id: "cat_all", name: "全部", builtin: "all", order: 1 }],
    cards: [
      card({ id: "1", title: "翻译 总结", tags: ["语言", "办公"] }),
      card({ id: "2", title: "翻译", tags: ["语言"] }),
      card({ id: "3", title: "总结", tags: ["办公"] }),
    ],
  };
  const out = visibleCards(state, { categoryId: "cat_all", query: "翻译 总结", tag: "", tags: ["语言", "办公"] });
  assert.deepEqual(out.map((c) => c.id), ["1"]);
});
