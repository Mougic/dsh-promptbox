// transfer.test.ts — 导入导出回环测试
import { test } from "node:test";
import assert from "node:assert/strict";
import { exportMarkdown, parseMarkdown, exportJson, parseJson, escapeHtml, sanitizeJson, mdFilename, encodeMeta, decodeMeta } from "../core/transfer.ts";

function sampleState() {
  return {
    version: 1, revision: 3,
    categories: [
      { id: "cat_quick", name: "快捷区", builtin: "quick", order: 0 },
      { id: "cat_all", name: "全部", builtin: "all", order: 1 },
      { id: "c1", name: "学习理解", order: 100 },
      { id: "c2", name: "内容创作", order: 200 },
      { id: "cat_import", name: "新导入", builtin: "import", order: 999900 },
    ],
    cards: [
      { id: "pp1", title: "总结摘要", prompt: "【粘贴内容】\n请总结", categoryId: "c1", tags: ["学习"], badges: ["🌟"], order: 100, createdAt: 1, updatedAt: 1, usageCount: 0 },
      { id: "pp2", title: "营销文案", prompt: "写文案", categoryId: "c2", tags: [], badges: [], order: 100, createdAt: 1, updatedAt: 1, usageCount: 0 },
      { id: "pp3", title: "删除卡", prompt: "x", categoryId: "c1", tags: [], badges: [], order: 300, deletedAt: 99 },
    ],
  };
}

test("md 导出含 meta 与 card 元数据注释", () => {
  const md = exportMarkdown(sampleState());
  assert.ok(md.includes("# PromptBox Export"));
  assert.ok(md.includes("promptbox:meta"));
  assert.ok(md.includes("promptbox:card"));
  assert.ok(md.includes("## 分类：学习理解"));
  assert.ok(md.includes("### 总结摘要"));
  assert.ok(md.includes("【请总结】") || md.includes("【粘贴内容】"));
});

test("md 回环：导出→解析→还原标题与正文", () => {
  const md = exportMarkdown(sampleState());
  const { cards, errors } = parseMarkdown(md);
  assert.equal(errors.length, 0);
  assert.deepEqual(cards.map((c) => c.title), ["总结摘要", "营销文案"]);
  assert.ok(cards[0].prompt.includes("请总结"));
});

test("宽松解析：无元数据注释时按 ## / ### 兜底", () => {
  const md = "## 分类：学习理解\n### 手写标题\n**输入**：【正文】";
  const { cards } = parseMarkdown(md);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].title, "手写标题");
  assert.equal(cards[0].prompt, "正文");
});

test("escapeHtml 与 sanitizeJson 安全", () => {
  assert.equal(escapeHtml('<img src=x onerror=alert(1)>'), "&lt;img src=x onerror=alert(1)&gt;");
  const evil = JSON.parse('{"a":1,"__proto__":{"x":1},"sub":{"constructor":{}}}');
  const clean = sanitizeJson(evil);
  assert.equal(clean.__proto__, undefined);
  assert.equal(clean.sub.constructor, undefined);
});

test("json 回环与格式校验", () => {
  const st = sampleState();
  const json = exportJson(st, null);
  const r = parseJson(json);
  assert.ok(r.ok);
  assert.equal(r.data.cards.length, 2); // 不含已删卡
  assert.equal(r.data.deletedCards.length, 1);
  assert.equal(parseJson("not json").ok, false);
  assert.equal(parseJson('{"foo":1}').ok, false);
});

test("文件名格式", () => {
  assert.match(mdFilename(new Date(2026, 0, 2, 3, 4).getTime()), /^promptbox-20260102-0304\.md$/);
});

test("md 回环保留元数据（presetId/tags/badges/titleEn）", () => {
  const st = sampleState();
  st.cards[0].presetId = "learn-summary";
  st.cards[0].titleEn = "Summarize";
  st.cards[0].tags = ["学习"];
  const md = exportMarkdown(st);
  const { cards } = parseMarkdown(md);
  assert.equal(cards[0].presetId, "learn-summary");
  assert.equal(cards[0].titleEn, "Summarize");
  assert.deepEqual(cards[0].tags, ["学习"]);
  assert.deepEqual(cards[0].badges, ["🌟"]);
});

test("元数据中的注释终止符被转义，解析后可还原", () => {
  const meta = encodeMeta({ id: "x", prompt: "a --> b */ c" });
  assert.ok(!meta.includes("*/"));
  assert.equal(decodeMeta(meta).prompt, "a --> b */ c");
});

test("json 回环保留分类与元数据", () => {
  const st = sampleState();
  st.cards[0].presetId = "learn-summary";
  const r = parseJson(exportJson(st, null));
  assert.ok(r.ok);
  assert.equal(r.data.cards[0].presetId, "learn-summary");
  assert.equal(r.data.categories.length, 5);
});

test("徽标颜色随 md 备份导出并回读（非法色值被丢弃）", () => {
  const st = sampleState();
  st.ui = { tagColors: { 学习: "#3B82F6", 坏值: "red" } };
  const parsed = parseMarkdown(exportMarkdown(st));
  assert.deepEqual(parsed.tagColors, { 学习: "#3b82f6" });
});

test("徽标颜色随 json 备份导出并回读", () => {
  const st = sampleState();
  st.ui = { tagColors: { 学习: "#3B82F6" } };
  const r = parseJson(exportJson(st, null));
  assert.ok(r.ok);
  assert.equal(r.data.ui.tagColors.学习, "#3b82f6");
  assert.equal(parseJson(exportJson(sampleState(), null)).data.ui, undefined);
});
