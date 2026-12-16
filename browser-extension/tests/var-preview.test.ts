// var-preview.test.ts — 扩展变量填写实时预览：默认值/单选/宏/记忆预填、未填占位高亮。
import { test } from "node:test";
import assert from "node:assert/strict";
import { initialVarValues, variableFormHtml, variablePreviewHtml } from "../src/panel-view.ts";
import { promptableVariables } from "../../src/client/logic.ts";

const prompt =
  "翻译：{{内容}}\n目标：{{语言=[中文|英文]}}\n风格：{{风格=正式}}\n日期：{{$date}} {{$time}}";
const now = new Date(2026, 11, 16, 15, 30);

test("预览：默认值/单选第一项/宏自动填，未填占位高亮保留", () => {
  const specs = promptableVariables(prompt);
  const values = initialVarValues(specs, {});
  assert.deepEqual(values, { 内容: "", 语言: "中文", 风格: "正式" });
  const html = variablePreviewHtml(prompt, values, now);
  assert.ok(html.includes('<mark class="pb-var-unfilled">{{内容}}</mark>'), html);
  assert.ok(html.includes("目标：中文"));
  assert.ok(html.includes("风格：正式"));
  assert.ok(html.includes("日期：2026-12-16 15:30"));
  assert.ok(!html.includes("{{$date}}"));
});

test("预览：记忆预填优先于默认值，输入即时反映", () => {
  const specs = promptableVariables(prompt);
  const remembered = initialVarValues(specs, { 内容: "hello", 风格: "口语", 语言: "英文" });
  assert.deepEqual(remembered, { 内容: "hello", 语言: "英文", 风格: "口语" });
  const html = variablePreviewHtml(prompt, remembered, now);
  assert.ok(html.includes("翻译：hello"));
  assert.ok(html.includes("目标：英文"));
  assert.ok(!html.includes("pb-var-unfilled"));
  // 用户改输入后预览随值变化；清掉默认值如实显示占位，不偷套默认
  const edited = variablePreviewHtml(prompt, { ...remembered, 内容: "world", 风格: "" }, now);
  assert.ok(edited.includes("翻译：world"));
  assert.ok(edited.includes('<mark class="pb-var-unfilled">{{风格}}</mark>'));
});

test("预览：值与正文 HTML 转义，不注入标记", () => {
  const html = variablePreviewHtml("x {{a}} <b>", { a: "<script>alert(1)</script>" }, now);
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(html.includes("&lt;b&gt;"));
});

test("变量表单含填入预览区，初始预览与预填一致", () => {
  const card = { id: "c1", title: "翻译卡" };
  const html = variableFormHtml(card, promptableVariables(prompt), { 内容: "hi" }, prompt);
  assert.ok(html.includes("填入预览"));
  assert.ok(html.includes("data-var-preview"));
  assert.ok(html.includes("翻译：hi"));
  assert.ok(html.includes("目标：中文"));
});
