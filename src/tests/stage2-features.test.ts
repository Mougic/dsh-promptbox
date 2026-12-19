// stage2-features.test.ts — 阶段2 新语义：内联触发/{cursor}/必填/Profile/秘密/重复/i18n 单一源
// INV-77 内联触发判定；INV-78 {cursor}+必填拦截；INV-79 选区宏两边同口径；
// INV-80 Profile/秘密注释/重复检测；INV-83 i18n 单一数据源。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyInlineInsert, applyProfilePrefix, charCount, detectInlineTrigger,
  estimateTokens, extractCursor, finalizeInsertText, findDuplicateCards,
  missingRequiredVariables, normalizeInlineTrigger, pickerStep, stripSecretComments,
} from "../core/prompt-features.ts";
import {
  applySystemMacros, fillVariables, parseVariables, promptableVariables, shouldPromptVars,
} from "../client/logic.ts";
import { insertIntoComposer } from "../client/dom.ts";
import panelStrings from "../i18n/panel.json" with { type: "json" };
import sharedStrings from "../i18n/shared.json" with { type: "json" };
import zh from "../i18n/zh.json" with { type: "json" };
import en from "../i18n/en.json" with { type: "json" };
import presetsEn from "../i18n/presets.en.json" with { type: "json" };
// @ts-ignore 生成器为 .mjs，运行时导入校验生成结果不漂移
import { buildPresetsEn } from "../../scripts/gen-i18n.mjs";

// ---------- INV-77 内联触发 ----------
test("INV-77 内联触发：行首/空白后触发，词内 // 与 URL 不触发", () => {
  assert.deepEqual(detectInlineTrigger("//", "//"), { start: 0, query: "" });
  assert.deepEqual(detectInlineTrigger("草稿 //专家", "//"), { start: 3, query: "专家" });
  assert.deepEqual(detectInlineTrigger("第一行\n//总结", "//"), { start: 4, query: "总结" });
  assert.equal(detectInlineTrigger("看 https://example.com", "//"), null);
  assert.equal(detectInlineTrigger("a//b", "//"), null);
  assert.equal(detectInlineTrigger("//专家 ", "//"), null, "查询后打空格继续写正文不再唤起");
  assert.equal(detectInlineTrigger("没有触发", "//"), null);
  assert.deepEqual(detectInlineTrigger("@@翻译", "@@"), { start: 0, query: "翻译" }, "可配置触发词");
  assert.equal(normalizeInlineTrigger("  "), "//");
  assert.equal(normalizeInlineTrigger("a b"), "//");
  assert.equal(normalizeInlineTrigger("///"), "///");
});

test("INV-77 内联插入只替换触发段，草稿其余原样保留；Esc 不动草稿（纯判定）", () => {
  const draft = "前文 //专家 后文";
  const hit = detectInlineTrigger("前文 //专家", "//")!;
  const out = applyInlineInsert(draft, hit, "//", "插入内容");
  assert.equal(out.text, "前文 插入内容 后文");
  assert.equal(out.cursor, 3 + 4);
  const withCursor = applyInlineInsert(draft, hit, "//", "甲乙丙", 1);
  assert.equal(withCursor.cursor, 4);
});

test("属性：内联插入后草稿前缀/后缀不变（200 组）", () => {
  let seed = 0x51ab;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let k = 0; k < 200; k++) {
    const pre = "前".repeat(Math.floor(rnd() * 10));
    const post = "后".repeat(Math.floor(rnd() * 10));
    const query = "q".repeat(Math.floor(rnd() * 5));
    const draft = `${pre} //${query}${post ? " " + post : ""}`;
    const hit = detectInlineTrigger(`${pre} //${query}`, "//")!;
    const out = applyInlineInsert(draft, hit, "//", "X");
    assert.ok(out.text.startsWith(pre + " "), `#${k} 前缀`);
    if (post) assert.ok(out.text.endsWith(" " + post), `#${k} 后缀`);
  }
});

test("pickerStep 环形步进（内联/面板键盘共用）", () => {
  assert.equal(pickerStep(-1, 3, 1), 0);
  assert.equal(pickerStep(-1, 3, -1), 2);
  assert.equal(pickerStep(2, 3, 1), 0);
  assert.equal(pickerStep(0, 3, -1), 2);
  assert.equal(pickerStep(0, 0, 1), -1);
});

// ---------- INV-78 {cursor} + 必填 ----------
test("INV-78 {cursor} 第一个决定落点、其余移除；{{$cursor}} 同义", () => {
  assert.deepEqual(extractCursor("甲{cursor}乙"), { text: "甲乙", offset: 1 });
  assert.deepEqual(extractCursor("甲{cursor}乙{cursor}丙"), { text: "甲乙丙", offset: 1 });
  assert.deepEqual(extractCursor("甲{{$cursor}}乙"), { text: "甲乙", offset: 1 });
  assert.deepEqual(extractCursor("无宏"), { text: "无宏", offset: null });
  assert.deepEqual(extractCursor("{cursor}开头"), { text: "开头", offset: 0 });
});

test("INV-78 必填变量 {{变量!}} 解析与拦截；普通变量可空、有默认不拦", () => {
  const specs = promptableVariables("主题 {{主题!}} 备注 {{备注}} 语气 {{语气!=专业}} 格式 {{格式=[表格|清单]}}");
  assert.equal(specs.find((s) => s.name === "主题")?.required, true);
  assert.equal(specs.find((s) => s.name === "备注")?.required, false);
  assert.deepEqual(missingRequiredVariables(specs, { 主题: "  ", 备注: "" }), ["主题"]);
  assert.deepEqual(missingRequiredVariables(specs, { 主题: "x" }), []);
  // 同名混写：任一处必填即必填
  assert.equal(parseVariables("{{a}} {{a!}}")[0].required, true);
  // manualVars=false 时必填仍弹窗拦截，普通变量不弹
  assert.equal(shouldPromptVars({ manualVars: false, prompt: "{{主题!}}" }), true);
  assert.equal(shouldPromptVars({ manualVars: false, prompt: "{{主题}}" }), false);
  assert.equal(shouldPromptVars({ manualVars: undefined, prompt: "{{主题}}" }), true);
});

test("INV-78 textarea 填入后光标落 {cursor} 处（append/replace/选区）", () => {
  const make = (value: string, s = value.length, e = value.length) => {
    const el: any = {
      value, selectionStart: s, selectionEnd: e, focus() {},
      setRangeText(text: string, a: number, b: number) {
        this.value = this.value.slice(0, a) + text + this.value.slice(b);
        this.selectionStart = this.selectionEnd = a + text.length;
      },
      setSelectionRange(a: number, b: number) { this.selectionStart = a; this.selectionEnd = b; },
      dispatchEvent() { return true; },
    };
    return { el, kind: "textarea" as const };
  };
  const fin = finalizeInsertText("甲{cursor}乙");
  const c1 = make("旧");
  insertIntoComposer(c1 as any, fin.text, "replace", null, fin.cursorOffset);
  assert.equal(c1.el.value, "甲乙");
  assert.equal(c1.el.selectionStart, 1);
  const c2 = make("草稿");
  insertIntoComposer(c2 as any, fin.text, "append", null, fin.cursorOffset);
  assert.equal(c2.el.value, "草稿\n甲乙");
  assert.equal(c2.el.selectionStart, "草稿\n甲".length);
});

// ---------- INV-79 选区宏 ----------
test("INV-79 {{$selection}} 传选区填充、无选区为空串（DSH/扩展共用 fillVariables）", () => {
  const prompt = "改写：{{$selection}}（{{语气=专业}}）";
  assert.equal(fillVariables(prompt, {}, new Date(), "原文"), "改写：原文（专业）");
  assert.equal(fillVariables(prompt, {}, new Date(), ""), "改写：（专业）");
  assert.equal(applySystemMacros(prompt, new Date(), "原文"), "改写：原文（{{语气=专业}}）");
});

// ---------- INV-80 Profile / 秘密 / 重复 ----------
test("INV-80 Profile 前缀：开关关不加、开加一次、幂等", () => {
  assert.equal(applyProfilePrefix("正文", "前缀", false), "正文");
  assert.equal(applyProfilePrefix("正文", "前缀", true), "前缀\n\n正文");
  assert.equal(applyProfilePrefix("前缀\n\n正文", "前缀", true), "前缀\n\n正文");
  assert.equal(applyProfilePrefix("正文", "  ", true), "正文");
  const fin = finalizeInsertText("甲{cursor}乙", { profile: "前缀", profileEnabled: true });
  assert.equal(fin.text, "前缀\n\n甲乙");
  assert.equal(fin.cursorOffset, "前缀\n\n甲".length, "落点随前缀平移");
});

test("INV-80 秘密注释填入时剥离，普通注释保留", () => {
  assert.equal(stripSecretComments("甲<!-- secret: 不要外传 -->乙"), "甲乙");
  assert.equal(stripSecretComments("甲\n<!-- 秘密：内部备注\n第二行 -->\n乙"), "甲\n\n乙");
  assert.equal(stripSecretComments("甲<!-- 普通注释 -->乙"), "甲<!-- 普通注释 -->乙");
  assert.equal(finalizeInsertText("甲<!-- private: x -->乙").text, "甲乙");
});

test("INV-80 重复卡检测：正文相同/标题同且高度相似命中，自身与已删排除", () => {
  const cards = [
    { id: "a", title: "专家", prompt: "你是专家，请分析问题" },
    { id: "b", title: "别的", prompt: "完全不同的内容" },
    { id: "c", title: "专家", prompt: "你是专家，请分析问题", deletedAt: 1 },
  ];
  assert.deepEqual(findDuplicateCards(cards, { title: "新卡", prompt: "你是专家, 请分析问题!" }), ["a"]);
  assert.deepEqual(findDuplicateCards(cards, { title: "专家", prompt: "你是专家，请分析问题", excludeId: "a" }), []);
  assert.deepEqual(findDuplicateCards(cards, { title: "新", prompt: "全新内容 xyz" }), []);
  assert.deepEqual(findDuplicateCards(cards, { title: "新", prompt: "" }), []);
});

test("字数/Token 估算口径（B8 两边一致）", () => {
  assert.equal(charCount("中文ab"), 4);
  assert.equal(charCount(""), 0);
  assert.equal(estimateTokens(""), 0);
  assert.ok(estimateTokens("中文中文") >= 4);
});

// ---------- INV-83 i18n 单一数据源 ----------
test("INV-83 i18n：panel 中英键对齐、shared 两边共用、presets.en 生成不漂移", () => {
  assert.deepEqual(Object.keys(panelStrings.en).sort(), Object.keys(panelStrings.zh).sort());
  assert.deepEqual(Object.keys(sharedStrings.en).sort(), Object.keys(sharedStrings.zh).sort());
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort());
  for (const key of Object.keys(sharedStrings.zh)) {
    assert.ok(!(key in zh), `shared 键不应在 zh.json 重复维护: ${key}`);
  }
  assert.deepEqual(buildPresetsEn(), presetsEn, "presets.en.json 应由 gen-i18n 生成，改 presets.ts 后重跑生成器");
});
