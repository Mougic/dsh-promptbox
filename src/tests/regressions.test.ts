// regressions.test.ts — 本轮修复的回归锚点（每条对应 CHANGELOG 的一个 Fixed）
import { test } from "node:test";
import assert from "node:assert/strict";
import { Store, emptyState, KEYS } from "../core/store.ts";
import { visibleCards } from "../client/logic.ts";
import { exportMarkdown, parseMarkdown } from "../core/transfer.ts";
import { seedPresets } from "../core/presets.ts";
import { loadBackupRecord, markBackupReminded, needsBackupReminder, recordExport, BACKUP_KEY } from "../core/prefs.ts";

function memStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem(k: string) { return data.get(k) ?? null; },
    setItem(k: string, v: string) { data.set(k, v); },
    removeItem(k: string) { data.delete(k); },
  };
}

function seededStore() {
  const storage = memStorage();
  const store = new Store(storage, seedPresets(emptyState(), 2).state);
  return { storage, store };
}

test("导出包含快捷区卡片（收藏副本不再丢失）", () => {
  const { store } = seededStore();
  const card = store.addCard({ title: "我的提示词", prompt: "正文" });
  store.favoriteCard(card.id);
  const md = exportMarkdown(store.state);
  assert.ok(md.includes("## 分类：⚡ 快捷区"), "快捷区分节被导出");
  assert.ok(md.includes("我的提示词"));
  // 回环：导入后仍能读到该卡
  const parsed = parseMarkdown(md);
  assert.ok(parsed.cards.some((c: any) => c.title === "我的提示词"));
});

test("覆盖导入保留预置卡，不会把库清成空壳", () => {
  const { store } = seededStore();
  const before = store.state.cards.filter((c) => c.presetId).length;
  assert.equal(before, 35);
  store.addCard({ title: "用户卡", prompt: "x" });
  store.importCards([{ title: "导入卡", prompt: "y" }], [], "replace");
  assert.equal(store.state.cards.filter((c) => c.presetId).length, 35, "预置卡仍在");
  assert.ok(!store.state.cards.some((c) => c.title === "用户卡"), "用户卡被覆盖");
  assert.ok(store.state.cards.some((c) => c.title === "导入卡"));
});

test("removeCategory 拒绝删除任何内置分类（预置分类必须走 removePresetCategory）", () => {
  const { store } = seededStore();
  assert.throws(() => store.removeCategory("cat_learn"), /NOT_DELETABLE/);
  assert.throws(() => store.removeCategory("cat_quick"), /NOT_DELETABLE/);
  // 正确入口：记入 dismissedPresetCats
  store.removePresetCategory("cat_learn");
  assert.ok(store.state.dismissedPresetCats?.includes("cat_learn"));
});

test("visibleCards 搜索容忍缺失 tags 的旧数据", () => {
  const state: any = {
    categories: [{ id: "cat_all", name: "全部", builtin: "all", order: 0 }],
    cards: [
      { id: "a", title: "标题", prompt: "正文", createdAt: 1, updatedAt: 1, order: 100, usageCount: 0, badges: [], categoryId: "cat_all" },
    ],
  };
  assert.deepEqual(
    visibleCards(state, { categoryId: "cat_all", query: "标题", tag: "", badge: "" }, "usage").map((c) => c.id),
    ["a"],
  );
  assert.deepEqual(
    visibleCards(state, { categoryId: "cat_all", query: "", tag: "标签", badge: "" }, "usage"),
    [],
  );
});

test("写盘失败时 revision 不前进（多标签冲突基准不被污染）", () => {
  const storage = memStorage();
  const store = new Store(storage, emptyState());
  const before = store.state.revision;
  const original = storage.setItem;
  storage.setItem = () => { throw new Error("QuotaExceeded"); };
  assert.throws(() => store.addCard({ title: "A", prompt: "" }), /STORAGE_FULL/);
  assert.equal(store.state.revision, before, "内存 revision 与磁盘保持一致");
  storage.setItem = original;
  store.save();
  assert.equal(store.state.revision, before + 1);
  assert.ok(storage.getItem(KEYS.state));
});

test("备份提醒：超过 30 天提醒一次后降为每周一次", () => {
  const storage = memStorage();
  const now = Date.now();
  let rec = loadBackupRecord(storage);
  rec = recordExport(storage, rec, "json", now - 40 * 86400000);
  assert.equal(needsBackupReminder(rec, now), true);
  rec = markBackupReminded(storage, rec, now);
  assert.equal(needsBackupReminder(rec, now + 86400000), false, "次日不重复提醒");
  assert.equal(needsBackupReminder(rec, now + 8 * 86400000), true, "一周后再次提醒");
  assert.ok(JSON.parse(storage.getItem(BACKUP_KEY) as string).lastReminderAt > 0);
});

// 属性测试（properties.test.ts）发现的两个反例，固化为回归锚点：
test("同一份备份连导两次不翻倍（merge 必须保留来源 id 才能去重）", () => {
  const { store } = seededStore();
  const incoming = [{ id: "imp_1", title: "导入卡", prompt: "x", tags: [] }];
  store.importCards(incoming, [], "merge");
  const second = store.importCards(incoming, [], "merge");
  assert.equal(second.added.length, 0, "第二次零新增");
  assert.equal(store.state.cards.filter((c) => c.title === "导入卡").length, 1);
});

test("正文含空行 / 行首 # 的卡片，导出→导入不被截断", () => {
  const prompt = "第一段\n\n# 像标题的行\n**强调**\n结尾";
  const state: any = {
    version: 1, revision: 1,
    categories: [{ id: "cat_import", name: "新导入", builtin: "import", order: 999900 }],
    cards: [{ id: "p1", title: "特殊正文", prompt, categoryId: "cat_import", tags: [], badges: [], order: 100, createdAt: 1, updatedAt: 1, usageCount: 0 }],
  };
  const parsed = parseMarkdown(exportMarkdown(state));
  assert.equal(parsed.cards.length, 1);
  assert.equal(parsed.cards[0].prompt, prompt, "正文逐字还原");
});
