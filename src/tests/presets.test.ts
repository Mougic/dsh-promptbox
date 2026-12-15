// presets.test.ts — v3.0 预置数据与首装注入（35 卡 / 10 分类，只首装注入）
import { test } from "node:test";
import assert from "node:assert/strict";
import * as presets from "../core/presets.ts";
import { PRESET_TABS, PRESET_CARDS, PRESET_IDS, seedPresets } from "../core/presets.ts";

// 用户预置表顺序（快捷区在前），presetId 沿用稳定映射
const EXPECTED_IDS = [
  "quick-expert", "quick-system", "quick-translate", "quick-format", "quick-checklist",
  "learn-summary", "learn-translate", "learn-framework", "learn-plan",
  "write-marketing", "write-workplace", "write-rewrite", "write-structured",
  "analyze-compare", "analyze-socratic", "analyze-debate", "analyze-attribution", "analyze-panel", "analyze-experiment",
  "ideate-brainstorm", "ideate-requirement", "ideate-story", "ideate-analogy",
  "execute-code", "execute-doc", "execute-data", "execute-plan",
  "deconstruct-object", "deconstruct-reverse", "deconstruct-benchmark", "deconstruct-failure",
  "teach-dual", "teach-course", "teach-quiz", "teach-expression",
];

const EXPECTED_COUNTS: Record<string, number> = {
  cat_quick: 5, cat_learn: 4, cat_write: 4, cat_analyze: 6,
  cat_ideate: 4, cat_execute: 4, cat_deconstruct: 4, cat_teach: 4,
};

test("35 卡 / 10 分类：顺序、分类计数、无重复标题、presetId 固定映射齐全", () => {
  assert.equal(PRESET_TABS.length, 10);
  assert.equal(PRESET_CARDS.length, 35);
  assert.deepEqual(PRESET_CARDS.map((c) => c.presetId), EXPECTED_IDS, "卡片顺序与用户表一致（快捷区在前）");
  assert.deepEqual([...PRESET_IDS].sort(), [...EXPECTED_IDS].sort());
  assert.equal(new Set(PRESET_CARDS.map((c) => c.title)).size, 35, "无重复标题");
  for (const [catId, n] of Object.entries(EXPECTED_COUNTS)) {
    assert.equal(PRESET_CARDS.filter((c) => c.categoryId === catId).length, n, catId + " 卡数");
  }
  // 全部 / 新导入不挂预置卡
  assert.equal(PRESET_CARDS.filter((c) => c.categoryId === "cat_all" || c.categoryId === "cat_import").length, 0);
});

test("分类名保留 emoji 前缀，nameEn 同样保留 emoji 前缀", () => {
  assert.deepEqual(
    PRESET_TABS.map((t) => t.name),
    ["⚡ 快捷区", "全部", "📖 学习理解", "✍ 内容创作", "🔍 分析判断",
     "💡 构思设计", "⚙ 工程执行", "🔧 拆解复刻", "🎓 教学表达", "新导入"],
  );
  for (const t of PRESET_TABS) {
    assert.ok(t.nameEn, "缺 nameEn: " + t.id);
    const emoji = t.name.match(/^\S+ /)?.[0];
    if (emoji && /[^\x00-\x7F]/.test(emoji) && t.builtin !== "all" && t.builtin !== "import") {
      assert.ok(t.nameEn.startsWith(emoji), "nameEn 应保留 emoji 前缀: " + t.id);
    }
  }
});

test("标题/提示词/标签逐字照录（抽查）且 badgesEn 一一对应", () => {
  const byId = new Map(PRESET_CARDS.map((c) => [c.presetId, c]));
  assert.equal(byId.get("quick-expert").title, "专家角色预选");
  assert.equal(
    byId.get("quick-expert").prompt,
    "场景：{{领域 + 问题类型}}\n禁止：先不作答。\n步骤：\n" +
    "1. 匹配该细分领域顶尖专家（在世 / 历史均可，允许小众，但必须深耕该方向）\n" +
    "2. 信息不足时，提 2 个定位问题确认\n输出：\n1. 专家姓名 + 细分领域\n" +
    "2. 选择理由（三句话内）\n之后：引导我描述详细问题",
  );
  assert.deepEqual(byId.get("quick-expert").badges, ["专家模拟", "角色匹配", "领域研讨", "视角代入"]);
  assert.equal(byId.get("quick-format").prompt.split("\n")[0], "结果：整理为 {{表格 / JSON/Markdown/ 清单}}");
  assert.deepEqual(byId.get("quick-system").badges, ["🧠 高频", "全局规则"]);
  assert.equal(byId.get("learn-framework").title, "基础框架认知构建");
  assert.ok(byId.get("learn-framework").prompt.endsWith("约束：通俗不堆资料；5000—8000 字，宁精勿水"));
  assert.equal(byId.get("analyze-debate").title, "AI 压力辩论");
  assert.equal(byId.get("deconstruct-benchmark").title, "标杆拆解 - 提炼可复用方法");
  assert.equal(byId.get("teach-dual").badges.length, 5);
  for (const c of PRESET_CARDS) {
    assert.ok(c.title && c.prompt, "中文标题/正文非空: " + c.presetId);
    assert.ok(c.titleEn && c.promptEn, "英文标题/正文非空: " + c.presetId);
    assert.equal(c.badgesEn.length, c.badges.length, "badgesEn 与 badges 一一对应: " + c.presetId);
    assert.ok(c.badges.every((b: string) => b.trim()) && c.badgesEn.every((b: string) => b.trim()));
  }
});

test("order 类内递增", () => {
  for (const catId of Object.keys(EXPECTED_COUNTS)) {
    const orders = PRESET_CARDS.filter((c) => c.categoryId === catId).map((c) => c.order);
    for (let i = 1; i < orders.length; i++) assert.ok(orders[i] > orders[i - 1], catId + " order 递增");
  }
});

test("seedPresets：首装注入全部预置分类与 35 卡，字段完整", () => {
  // 模拟 emptyState：只有快捷区/全部/新导入（无 emoji 名）、无卡
  const state = {
    version: 1, revision: 0,
    categories: [
      { id: "cat_quick", name: "快捷区", nameEn: "Quick Access", builtin: "quick", order: 0 },
      { id: "cat_all", name: "全部", nameEn: "All", builtin: "all", order: 1 },
      { id: "cat_import", name: "新导入", nameEn: "New Imports", builtin: "import", order: 999900 },
    ],
    cards: [],
    dismissedPresetIds: [],
  };
  const { state: seeded } = seedPresets(state, 3);
  assert.equal(seeded.categories.length, 10);
  assert.deepEqual(seeded.categories.map((c: any) => c.name), PRESET_TABS.map((t) => t.name), "分类名 emoji 不被覆盖");
  assert.equal(seeded.cards.length, 35);
  assert.deepEqual(seeded.cards.map((c: any) => c.presetId), EXPECTED_IDS);
  for (const [catId, n] of Object.entries(EXPECTED_COUNTS)) {
    assert.equal(seeded.cards.filter((c: any) => c.categoryId === catId).length, n, catId + " 注入卡数");
  }
  const first = seeded.cards[0];
  assert.equal(first.id, "pp_quick-expert");
  assert.equal(first.presetVersion, 3);
  assert.equal(first.userModified, false);
  assert.deepEqual(first.tags, []);
  assert.equal(first.usageCount, 0);
  assert.ok(first.createdAt > 0 && first.createdAt === first.updatedAt);
  assert.equal(first.presetHash, undefined, "不再写内容指纹");
  assert.equal(first.presetHasUpdate, undefined, "不再写有更新标记");
  for (const c of seeded.cards) {
    const p = PRESET_CARDS.find((x) => x.presetId === c.presetId);
    assert.equal(c.id, "pp_" + c.presetId);
    assert.equal(c.title, p.title);
    assert.equal(c.titleEn, p.titleEn);
    assert.equal(c.prompt, p.prompt);
    assert.equal(c.promptEn, p.promptEn);
    assert.deepEqual(c.badges, p.badges);
    assert.deepEqual(c.badgesEn, p.badgesEn);
  }
  // 注入的是拷贝：改种子卡不污染预置定义
  first.badges.push("污染");
  first.badgesEn.push("pollution");
  assert.ok(!PRESET_CARDS[0].badges.includes("污染"));
  assert.ok(!PRESET_CARDS[0].badgesEn.includes("pollution"));
});

test("升级合并死代码已删除", () => {
  for (const name of ["mergePresets", "cardsWithPresetUpdate", "dismissPresetUpdate", "presetSignature"]) {
    assert.ok(!(name in presets), name + " 不应再导出");
  }
});
