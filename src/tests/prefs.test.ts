// prefs.test.ts — UI 偏好、备份记录、悬空校正、并发监听（1-7 项修复回归）
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  loadUI, saveUI, defaultUI, pushSearchHistory, setDraftConflictPolicy,
  draftConflictActive, loadBackupRecord, recordExport, daysSinceBackup,
  needsBackupReminder, UI_KEY, BACKUP_KEY,
} from "../core/prefs.ts";
import { Store, emptyState, BUILTIN_IDS } from "../core/store.ts";

function memStorage() {
  const data = new Map();
  return {
    getItem(k) { return data.get(k) ?? null; },
    setItem(k, v) { data.set(k, v); },
    removeItem(k) { data.delete(k); },
  };
}

// ---------- UI 偏好 ----------
test("loadUI：默认值与合并", () => {
  const s = memStorage();
  const ui = loadUI(s);
  assert.equal(ui.activeCategoryId, "cat_quick");
  assert.equal(ui.locale, "auto");
  assert.deepEqual(ui.searchHistory, []);
  // 已存数据合并
  s.setItem(UI_KEY, JSON.stringify({ locale: "en" }));
  const ui2 = loadUI(s);
  assert.equal(ui2.locale, "en");
  assert.equal(ui2.activeCategoryId, "cat_quick", "未设字段用默认");
});

test("pushSearchHistory：去重置顶、上限 10", () => {
  let ui = defaultUI();
  for (let i = 0; i < 15; i++) ui = pushSearchHistory(ui, "词" + i);
  assert.equal(ui.searchHistory.length, 10);
  assert.equal(ui.searchHistory[0], "词14");
  ui = pushSearchHistory(ui, "词10");
  assert.equal(ui.searchHistory[0], "词10");
  assert.equal(ui.searchHistory.filter((x) => x === "词10").length, 1);
});

test("草稿冲突策略：5 分钟复用后过期", () => {
  let ui = defaultUI();
  const now = 1000000;
  ui = setDraftConflictPolicy(ui, "append", now);
  assert.ok(draftConflictActive(ui, now + 60000));
  assert.equal(draftConflictActive(ui, now + 300001), false, "5 分钟后过期");
  ui = setDraftConflictPolicy(ui, "ask", now);
  assert.equal(draftConflictActive(ui, now + 1), false);
});

// ---------- 备份记录 ----------
test("recordExport：记录类型与 ≤12 条", () => {
  const s = memStorage();
  let rec = loadBackupRecord(s);
  for (let i = 0; i < 15; i++) rec = recordExport(s, rec, i % 2 ? "md" : "json", 1000 + i);
  assert.equal(rec.exports.length, 12);
  assert.equal(rec.exports[0].at, 1014);
  assert.ok(rec.lastMdExportAt > 0);
  assert.ok(rec.lastJsonExportAt > 0);
  const rec2 = loadBackupRecord(s);
  assert.equal(rec2.exports.length, 12, "可从存储恢复");
});

test("daysSinceBackup / needsBackupReminder：30 天阈值", () => {
  let rec = loadBackupRecord(memStorage());
  assert.equal(daysSinceBackup(rec), null);
  assert.equal(needsBackupReminder(rec), false, "从未导出不提醒");
  const now = Date.now();
  rec.lastExportAt = now - 31 * 86400000;
  assert.equal(daysSinceBackup(rec, now), 31);
  assert.equal(needsBackupReminder(rec, now), true);
  rec.lastExportAt = now - 10 * 86400000;
  assert.equal(needsBackupReminder(rec, now), false);
});

// ---------- 悬空 categoryId 校正 ----------
test("repairDanglingCards：悬空卡归新导入", () => {
  const store = new Store(memStorage(), emptyState());
  const cat = store.addCategory("临时");
  const c = store.addCard({ title: "A", prompt: "", categoryId: cat.id });
  store.state.categories = store.state.categories.filter((x) => x.id !== cat.id);
  const n = store.repairDanglingCards();
  assert.equal(n, 1);
  assert.equal(store.state.cards.find((x) => x.id === c.id).categoryId, BUILTIN_IDS.import);
});

test("removePresetCategory：预置分类与预置卡均 dismiss", () => {
  const store = new Store(memStorage(), emptyState());
  store.state.categories.push({ id: "cat_learn", name: "学习理解", builtin: "primary", order: 100 });
  const c = store.addCard({ title: "预置", prompt: "p", categoryId: "cat_learn", presetId: "learn-summary" });
  const n = store.removePresetCategory("cat_learn");
  assert.equal(n, 1);
  assert.ok(store.state.dismissedPresetIds.includes("learn-summary"));
  assert.ok(store.state.dismissedPresetCats.includes("cat_learn"));
  assert.ok(store.state.cards.find((x) => x.id === c.id).deletedAt);
  assert.throws(() => store.removePresetCategory("cat_quick"), /NOT_PRESET/);
});

// ---------- 多标签并发 ----------
test("watchExternalChanges：非浏览器环境为空操作", () => {
  const store = new Store(memStorage(), emptyState());
  const cancel = store.watchExternalChanges(() => {});
  assert.equal(typeof cancel, "function");
  cancel();
  assert.equal(store.readOnly, false, "非浏览器环境不进入只读");
});

test("readOnly 模式拦截写操作", () => {
  const store = new Store(memStorage(), emptyState());
  store.readOnly = true;
  assert.throws(() => store.addCard({ title: "A", prompt: "" }), /READ_ONLY/);
  store.readOnly = false;
  const c = store.addCard({ title: "A", prompt: "" });
  assert.ok(c.id);
});
