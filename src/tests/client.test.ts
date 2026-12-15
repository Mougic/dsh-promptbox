// client.test.ts — 浏览器半体的可测部分（DOM 用鸭子类型桩，不需要 jsdom）
import { test } from "node:test";
import assert from "node:assert/strict";
import { composerIsEmpty, composerText, insertIntoComposer, type Composer } from "../client/dom.ts";
import {
  activeCards, allTags, categoryCards, categoryCount, formatTime, previewText,
  railCategories, recentlyDeleted, resolveLocale, stepIndex, visibleCards,
} from "../client/logic.ts";

function textareaComposer(value: string, selectionEnd = value.length) {
  const calls: any[] = [];
  const el: any = {
    value,
    selectionEnd,
    focus() {},
    setRangeText(text: string, start: number, end: number, mode: string) {
      calls.push([text, start, end, mode]);
      this.value = this.value.slice(0, start) + text + this.value.slice(end);
      this.selectionEnd = start + text.length;
    },
    dispatchEvent(ev: any) { calls.push(["event", ev.type]); return true; },
  };
  return { composer: { el, kind: "textarea" } as Composer, calls };
}

test("insertIntoComposer：textarea 用 setRangeText，replace 覆盖全文并保留撤销栈", () => {
  const { composer, calls } = textareaComposer("旧内容");
  const r = insertIntoComposer(composer, "新提示词", "replace");
  assert.equal(r.via, "setRangeText");
  assert.equal(r.ok, true);
  assert.deepEqual(calls[0], ["新提示词", 0, 3, "end"]);
  assert.equal(composer.el.value, "新提示词");
  assert.ok(calls.some((c) => c[0] === "event" && c[1] === "input"), "派发 input 事件通知宿主");
});

test("insertIntoComposer：textarea 追加到真末尾并加换行分隔，不受光标/选区影响", () => {
  const { composer } = textareaComposer("前缀", 2);
  insertIntoComposer(composer, "ABC", "append");
  assert.equal(composer.el.value, "前缀\nABC");
});

test("insertIntoComposer：contenteditable 走 execCommand，失败退回赋值", () => {
  const execCalls: any[] = [];
  const el: any = {
    textContent: "原文",
    focus() {},
    dispatchEvent() {},
    ownerDocument: { execCommand(cmd: string, _ui: boolean, val?: string) { execCalls.push([cmd, val]); if (cmd === "insertText") el.textContent = val; return true; } },
  };
  const r = insertIntoComposer({ el, kind: "editable" } as Composer, "新", "replace");
  assert.equal(r.via, "execCommand");
  assert.deepEqual(execCalls[0], ["selectAll", undefined]);

  const fallbackEl: any = { textContent: "原文", focus() {}, dispatchEvent() {}, ownerDocument: {} };
  const r2 = insertIntoComposer({ el: fallbackEl, kind: "editable" } as Composer, "新", "replace");
  assert.equal(r2.via, "assign");
  assert.equal(fallbackEl.textContent, "新");
});

test("composerText / composerIsEmpty：textarea 与 contenteditable 两种形态", () => {
  assert.equal(composerText({ el: { value: "abc" } as any, kind: "textarea" }), "abc");
  assert.equal(composerText({ el: { innerText: "abc" } as any, kind: "editable" }), "abc");
  assert.equal(composerIsEmpty({ el: { value: "   " } as any, kind: "textarea" }), true);
  assert.equal(composerIsEmpty({ el: { value: "x" } as any, kind: "textarea" }), false);
});

// ---------- 面板纯逻辑 ----------
function sampleState() {
  return {
    version: 1 as const,
    revision: 1,
    categories: [
      { id: "cat_quick", name: "快捷区", nameEn: "Quick", builtin: "quick" as const, order: 0 },
      { id: "cat_all", name: "全部", builtin: "all" as const, order: 1 },
      { id: "cat_learn", name: "学习理解", builtin: "primary" as const, order: 100 },
    ],
    cards: [
      { id: "a", title: "总结", prompt: "请总结【内容】", categoryId: "cat_learn", tags: ["学习"], badges: [], order: 100, createdAt: 1, updatedAt: 1, usageCount: 0 },
      { id: "b", title: "翻译", prompt: "请翻译", categoryId: "cat_learn", tags: ["语言"], badges: [], order: 200, createdAt: 1, updatedAt: 1, usageCount: 0 },
      { id: "c", title: "已删", prompt: "x", categoryId: "cat_learn", tags: [], badges: [], order: 300, createdAt: 1, updatedAt: 1, usageCount: 0, deletedAt: 5 },
    ],
  } as any;
}

test("railCategories：虚拟 Tab「全部」置顶，其余按 order", () => {
  const rail = railCategories(sampleState()).map((c) => c.id);
  assert.equal(rail[0], "cat_all");
  assert.deepEqual(rail.slice(1), ["cat_quick", "cat_learn"]);
});

test("visibleCards：分类 / 标签 / 多关键词 AND，且排除已删除", () => {
  const state = sampleState();
  assert.deepEqual(activeCards(state).map((c) => c.id), ["a", "b"]);
  assert.equal(categoryCards(state, "cat_learn").length, 2);
  assert.deepEqual(visibleCards(state, { categoryId: "cat_learn", query: "", tag: "" }).map((c) => c.id), ["a", "b"]);
  assert.deepEqual(visibleCards(state, { categoryId: "cat_learn", query: "", tag: "语言" }).map((c) => c.id), ["b"]);
  assert.deepEqual(visibleCards(state, { categoryId: "cat_all", query: "请 翻译", tag: "" }).map((c) => c.id), ["b"]);
  assert.deepEqual(visibleCards(state, { categoryId: "cat_all", query: "总结", tag: "语言" }), []);
  assert.equal(categoryCount(state, "cat_learn"), 2);
});

test("allTags / recentlyDeleted", () => {
  assert.deepEqual(allTags(sampleState()), ["学习", "语言"]);
  assert.deepEqual(recentlyDeleted(sampleState()).map((c) => c.id), ["c"]);
});

test("stepIndex：环形移动，空列表返回 -1", () => {
  assert.equal(stepIndex(-1, 3, 1), 0);
  assert.equal(stepIndex(2, 3, 1), 0);
  assert.equal(stepIndex(0, 3, -1), 2);
  assert.equal(stepIndex(0, 0, 1), -1);
});

test("previewText：压平换行并截断", () => {
  assert.equal(previewText("a\n\nb   c"), "a b c");
  assert.equal(previewText("x".repeat(200), 10).length, 11);
});

test("resolveLocale：显式选择 > 文档语言 > 浏览器语言 > zh", () => {
  assert.equal(resolveLocale("en", "zh-CN", "zh-CN"), "en");
  assert.equal(resolveLocale("auto", "zh-CN", "en-US"), "zh");
  assert.equal(resolveLocale("auto", "", "en-US"), "en");
  assert.equal(resolveLocale("auto", undefined, undefined), "zh");
});

test("formatTime：空值与正常时间戳", () => {
  assert.equal(formatTime(0, "zh"), "—");
  assert.match(formatTime(Date.UTC(2026, 0, 2, 3, 4), "zh"), /^2026-01-02/);
});
