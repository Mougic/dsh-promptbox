// presets.test.ts — 预置数据完整性（3.8）
import { test } from "node:test";
import assert from "node:assert/strict";
import { PRESET_TABS, PRESET_CARDS, PRESET_IDS, mergePresets, cardsWithPresetUpdate } from "../core/presets.ts";

const REQUIRED_IDS = [
  "learn-summary","learn-translate","learn-framework","learn-plan",
  "write-marketing","write-workplace","write-rewrite","write-structured",
  "analyze-compare","analyze-socratic","analyze-debate","analyze-attribution","analyze-panel","analyze-experiment",
  "ideate-brainstorm","ideate-requirement","ideate-story","ideate-analogy",
  "execute-code","execute-doc","execute-data","execute-plan",
  "deconstruct-object","deconstruct-reverse","deconstruct-benchmark","deconstruct-failure",
  "teach-dual","teach-course","teach-quiz","teach-expression",
  "quick-expert","quick-system","quick-translate","quick-format","quick-checklist",
];

test("35 卡、无重复标题、presetId 固定映射齐全", () => {
  assert.equal(PRESET_TABS.length, 10);
  assert.equal(PRESET_CARDS.length, 35);
  assert.equal(new Set(PRESET_CARDS.map((c) => c.title)).size, 35, "无重复标题");
  assert.deepEqual([...PRESET_IDS].sort(), [...REQUIRED_IDS].sort());
});

test("mergePresets：新装用户合并预置，保留用户自定义卡", () => {
  const state = {
    version: 1, revision: 0, categories: [], cards: [],
    dismissedPresetIds: [],
  };
  const r = mergePresets(state, 1);
  assert.equal(r.state.cards.length, 35);
  assert.equal(r.state.categories.length, 10);
  // 已删除预置卡不复活
  const st2 = { ...state, dismissedPresetIds: ["learn-summary"] };
  const r2 = mergePresets(st2, 1);
  assert.equal(r2.state.cards.length, 34);
});

test("mergePresets：userModified 卡不覆盖", () => {
  const state = {
    version: 1, revision: 0, categories: [], cards: [],
    dismissedPresetIds: [], dismissedPresetCats: [],
  };
  const r1 = mergePresets(state, 1);
  const userCard = r1.state.cards.find((c) => c.presetId === "learn-summary");
  userCard.title = "我的总结";
  userCard.userModified = true;
  const before = userCard.title;
  const r2 = mergePresets(r1.state, 2); // 插件版本 2 升级
  const after = r2.state.cards.find((c) => c.presetId === "learn-summary");
  assert.equal(after.title, before, "已修改的预置卡不覆盖");
  const unmodified = r2.state.cards.find((c) => c.presetId === "learn-translate");
  assert.equal(unmodified.title, "翻译转换", "未修改的跟随更新");
});

test("删除预置分类后升级：分类与其下预置卡均不复活", () => {
  const state = { version:1, revision:0, categories:[], cards:[], dismissedPresetIds:[], dismissedPresetCats:[] };
  const r1 = mergePresets(state, 1);
  // 模拟 removePresetCategory("cat_learn")
  r1.state.cards = r1.state.cards.filter(c=>c.categoryId!=="cat_learn");
  r1.state.categories = r1.state.categories.filter(c=>c.id!=="cat_learn");
  r1.state.dismissedPresetIds = ["learn-summary","learn-translate","learn-framework","learn-plan"];
  r1.state.dismissedPresetCats = ["cat_learn"];
  const r2 = mergePresets(r1.state, 2);
  assert.ok(!r2.state.categories.some(c=>c.id==="cat_learn"), "分类不复活");
  assert.equal(r2.state.cards.filter(c=>c.presetId==="learn-summary").length, 0, "卡不复活");
  // 其他分类不受影响
  assert.ok(r2.state.categories.some(c=>c.id==="cat_write"));
});

test("mergePresets：badges 随版本更新 + cardsWithPresetUpdate 查询", () => {
  const state = { version:1, revision:0, categories:[], cards:[], dismissedPresetIds:[], dismissedPresetCats:[] };
  const r1 = mergePresets(state, 1);
  const card = r1.state.cards.find(c=>c.presetId==="learn-summary");
  // 用户未修改：badges 变化跟随
  r1.state.cards.find(c=>c.presetId==="learn-summary").badges = [];
  const r2 = mergePresets(r1.state, 2);
  assert.deepEqual(r2.state.cards.find(c=>c.presetId==="learn-summary").badges, ["通用"]);
  // 用户修改过：打 presetHasUpdate 标记
  r2.state.cards.find(c=>c.presetId==="learn-summary").userModified = true;
  const r3 = mergePresets(r2.state, 3);
  assert.equal(r3.state.cards.find(c=>c.presetId==="learn-summary").presetHasUpdate, true);
  const updated = cardsWithPresetUpdate(r3.state);
  assert.equal(updated.length, 1);
  assert.equal(updated[0].presetId, "learn-summary");
});
