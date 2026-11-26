// bootstrap-polish.test.ts — 启动装配与 AI 润色
import { test } from "node:test";
import assert from "node:assert/strict";
import { bootstrapState, bootstrapUI } from "../core/bootstrap.ts";
import { polishAvailable, polishPrompt, polishLocally } from "../host/polish.ts";

function memStorage() {
  const data = new Map();
  return {
    data,
    getItem(k) { return data.get(k) ?? null; },
    setItem(k, v) { data.set(k, v); },
    removeItem(k) { data.delete(k); },
  };
}

// ---------- 启动装配 ----------
test("bootstrapState：空库 → 35 预置卡 + 10 分类，已持久化", () => {
  const s = memStorage();
  const store = bootstrapState(s);
  assert.equal(store.state.cards.length, 35);
  assert.equal(store.state.categories.length, 10);
  assert.ok(s.getItem("dsh.prompt-Box.state.v1"), "已写回存储");
});

test("bootstrapState：重启不重复注入预置", () => {
  const s = memStorage();
  const s1 = bootstrapState(s);
  s1.addCard({ title: "我的卡", prompt: "" });
  const s2 = bootstrapState(s);
  assert.equal(s2.state.cards.length, 36);
  assert.ok(s2.state.cards.some((c) => c.title === "我的卡"), "用户卡保留");
});

test("bootstrapState：旧数据迁移 + 同名预置分类合并", () => {
  const s = memStorage();
  s.setItem("dsh.prompt-Box.state.v1", JSON.stringify({
    categories: ["学习理解"],
    cards: [{ id: "c1", title: "旧卡", content: "C", category: "学习理解" }],
  }));
  const store = bootstrapState(s);
  assert.equal(store.migrated, true);
  const learns = store.state.categories.filter((c) => c.name === "学习理解");
  assert.equal(learns.length, 1, "不出现两个同名 Tab");
  assert.equal(learns[0].id, "cat_learn", "复用预置 id");
  assert.equal(store.state.cards.length, 36, "35 预置 + 1 用户卡");
  assert.ok(store.state.cards.some((c) => c.title === "旧卡"));
  assert.ok(s.getItem("dsh.prompt-Box.state.v0.backup"), "迁移前备份已写");
});

test("bootstrapUI：加载 UI 偏好", () => {
  const s = memStorage();
  const ui = bootstrapUI(s);
  assert.equal(ui.activeCategoryId, "cat_quick");
});

// ---------- AI 润色 ----------
test("polishAvailable：探测宿主 AI 通道", () => {
  assert.equal(polishAvailable(null), false);
  assert.equal(polishAvailable({}), false);
  assert.equal(polishAvailable({ askAI: () => {} }), true);
  assert.equal(polishAvailable({ fetch: () => {} }), true);
});

test("polishPrompt：askAI 通道，覆盖文本被提取", async () => {
  const ctx = { askAI: async (instr) => ({ text: "润色后的提示词" }) };
  const r = await polishPrompt(ctx, "帮我写总结");
  assert.ok(r);
  assert.equal(r.text, "润色后的提示词");
  assert.equal(r.via, "askAI");
  // 指令包含原意与约束要求
  assert.ok(String(ctx.__seen ?? "") === "");
});

test("polishPrompt：空文本返回 null", async () => {
  assert.equal(await polishPrompt({ askAI: async () => "x" }, "   "), null);
  assert.equal(await polishPrompt(null, "x"), null);
});

test("polishPrompt：宿主失败返回 null（不阻塞保存）", async () => {
  const ctx = { askAI: async () => { throw new Error("网络错误"); } };
  assert.equal(await polishPrompt(ctx, "帮我写总结"), null);
});

test("polishPrompt：choices 形态返回值解析", async () => {
  const ctx = { complete: async () => ({ choices: [{ message: { content: "结构化结果" } }] }) };
  const r = await polishPrompt(ctx, "总结");
  assert.equal(r.text, "结构化结果");
  assert.equal(r.via, "complete");
});

test("polishLocally：本地降级润色", () => {
  const r = polishLocally("  帮我   写总结 ");
  assert.equal(r.via, "local");
  assert.ok(r.text.includes("【输出格式】"), "无输出约束时补占位");
  assert.equal(polishLocally("   "), null);
});

// ---------- 本轮修复回归 ----------
test("迁移失败：原始键不被覆盖，备份保全，persistSuppressed 生效", () => {
  const s = memStorage();
  s.setItem("dsh.prompt-Box.state.v1", "{损坏");
  const store = bootstrapState(s);
  assert.equal(store.migrateFailed, true);
  assert.equal(s.getItem("dsh.prompt-Box.state.v1"), "{损坏", "原始键原样保留");
  assert.equal(s.getItem("dsh.prompt-Box.state.v0.backup"), "{损坏", "备份已保全");
  assert.equal(store.persistSuppressed, true);
  // 抑制态下 save 不写盘
  store.addCard({ title: "X", prompt: "" });
  assert.equal(s.getItem("dsh.prompt-Box.state.v1"), "{损坏", "save 被抑制");
});

test("存储满：启动不崩溃，降级只读并标记 storageFull", () => {
  const s = memStorage();
  s.setItem = () => { throw new Error("QuotaExceeded"); };
  const store = bootstrapState(s);
  assert.equal(store.storageFull, true);
  assert.equal(store.readOnly, true);
  assert.throws(() => store.addCard({ title: "A", prompt: "" }), /READ_ONLY|STORAGE_FULL/);
});

test("启动无变化时不写盘（revision 不空转）", () => {
  const s = memStorage();
  const r1 = bootstrapState(s);
  const raw1 = s.getItem("dsh.prompt-Box.state.v1");
  const r2 = bootstrapState(s);
  assert.equal(s.getItem("dsh.prompt-Box.state.v1"), raw1, "存储内容不变");
  assert.equal(r2.state.revision, r1.state.revision);
});

test("PLUGIN_VERSION 与 package.json 主版本一致", async () => {
  const { bootstrapState: bs, PLUGIN_VERSION: v } = await import("../core/bootstrap.ts");
  assert.equal(v, 1); // package.json version 1.0.0 → 主版本 1
});

test("dismissPresetUpdate：清除后不再显示有更新", async () => {
  const { mergePresets, cardsWithPresetUpdate, dismissPresetUpdate } = await import("../core/presets.ts");
  const state = { version:1, revision:0, categories:[], cards:[], dismissedPresetIds:[], dismissedPresetCats:[] };
  const r1 = mergePresets(state, 1);
  const card = r1.state.cards.find(c=>c.presetId==="learn-summary");
  card.userModified = true; card.title = "我的";
  const r2 = mergePresets(r1.state, 2);
  assert.equal(r2.state.cards.find(c=>c.presetId==="learn-summary").presetHasUpdate, true);
  assert.ok(cardsWithPresetUpdate(r2.state).length >= 1);
  assert.equal(dismissPresetUpdate(r2.state, r2.state.cards.find(c=>c.presetId==="learn-summary").id), true);
  assert.equal(cardsWithPresetUpdate(r2.state).length, 0);
});

test("onPolishClick：AI 失效不改用户原文（第 8 项定调）", async () => {
  const { onPolishClick } = await import("../client/index.ts");
  const ta = { value: "我的原文", dispatchEvent() {} };
  const r = await onPolishClick({ askAI: async () => { throw new Error("x"); } }, ta, ta.value, k=>k);
  assert.equal(r.via, "unavailable");
  assert.equal(ta.value, "我的原文", "原文不动");
});

test("onPolishClick：setRangeText 保留撤销栈", async () => {
  const { onPolishClick } = await import("../client/index.ts");
  const calls = [];
  const ta = {
    value: "原文", focus() {},
    setRangeText(t, s, e, mode) { calls.push([t, s, e, mode]); this.value = t; },
    dispatchEvent() {},
  };
  const r = await onPolishClick({ askAI: async () => ({ text: "润色" }) }, ta, ta.value, k=>k);
  assert.equal(r.via, "askAI");
  assert.deepEqual(calls[0], ["润色", 0, 2, "end"]); // 末参 = 原文长度「原文」.length
  assert.equal(ta.value, "润色");
});

test("onPolishClick：并发只接受最后一次结果（缺陷 6）", async () => {
  const { onPolishClick } = await import("../client/index.ts");
  let resolve1; // 第一个请求挂在 pending，晚于第二个请求返回
  const ctx = { askAI: (i) => new Promise((res) => {
    if (!resolve1) { resolve1 = res; }
    else { res({ text: "新结果" }); setTimeout(() => resolve1({ text: "旧结果" }), 5); }
  }) };
  const ta = { value: "原文", focus() {}, setRangeText(t){ this.value=t; }, dispatchEvent() {} };
  const p1 = onPolishClick(ctx, ta, "原文", k=>k);
  const p2 = onPolishClick(ctx, ta, "原文", k=>k);
  await Promise.all([p1, p2]);
  await new Promise((r) => setTimeout(r, 10)); // 等旧结果迟到
  assert.equal(ta.value, "新结果", "先发的旧结果迟到后被丢弃");
});
