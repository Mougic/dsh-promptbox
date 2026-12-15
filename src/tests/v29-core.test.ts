// v29-core.test.ts — v2.9 核心数据层：manualVars 三态、
// polish 模板 {{}} 化、预置分行与中英变量对应。含属性式随机测试（固定种子，可复现）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { Store, KEYS, migrate } from "../core/store.ts";
import { exportMarkdown, parseMarkdown, exportJson, parseJson } from "../core/transfer.ts";
import { PROMPT_TEMPLATE_LINES, promptTemplate, buildPolishInstruction, polishLocally } from "../core/polish.ts";
import { PRESET_CARDS } from "../core/presets.ts";

function memStorage() {
  const data = new Map();
  return {
    getItem(k) { return data.get(k) ?? null; },
    setItem(k, v) { data.set(k, v); },
    removeItem(k) { data.delete(k); },
  };
}

function emptyState() {
  return {
    version: 1, revision: 0, cards: [],
    categories: [
      { id: "cat_quick", name: "快捷区", builtin: "quick", order: 0 },
      { id: "cat_all", name: "全部", builtin: "all", order: 1 },
      { id: "cat_import", name: "新导入", builtin: "import", order: 999900 },
    ],
    dismissedPresetIds: [],
  };
}

// 与 client/logic.ts extractVariables 同口径的自查正则（变量名 trim、去重保序、空名忽略）
function extractVars(text) {
  const out = [];
  const seen = new Set();
  for (const m of String(text || "").matchAll(/\{\{([^{}]*)\}\}/g)) {
    const name = m[1].trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
  }
  return out;
}

// ---------- manualVars 三态：保存 ----------
test("manualVars：addCard 三态保存，非法值净化为自动（undefined）", () => {
  const store = new Store(memStorage(), emptyState());
  const t = store.addCard({ title: "弹窗", prompt: "{{内容}}", manualVars: true });
  const f = store.addCard({ title: "原样", prompt: "{{内容}}", manualVars: false });
  const auto = store.addCard({ title: "自动", prompt: "{{内容}}" });
  const bad = store.addCard({ title: "非法", prompt: "x", manualVars: "yes" });
  assert.equal(t.manualVars, true);
  assert.equal(f.manualVars, false);
  assert.equal(auto.manualVars, undefined);
  assert.equal(bad.manualVars, undefined);
});

test("manualVars：updateCard 设置/切换/null 清除回自动，非法值忽略", () => {
  const store = new Store(memStorage(), emptyState());
  const c = store.addCard({ title: "卡", prompt: "{{内容}}" });
  store.updateCard(c.id, { manualVars: false });
  assert.equal(c.manualVars, false);
  store.updateCard(c.id, { manualVars: true });
  assert.equal(c.manualVars, true);
  store.updateCard(c.id, { manualVars: "nope" });
  assert.equal(c.manualVars, true, "非法值不改动原设置");
  store.updateCard(c.id, { manualVars: null });
  assert.equal("manualVars" in c, false, "null 清除显式设置，回到自动判定");
});

test("manualVars：落盘后重读不丢；旧数据（无字段）不被强制赋值", () => {
  const storage = memStorage();
  const store = new Store(storage, emptyState());
  store.addCard({ title: "弹窗", prompt: "{{a}}", manualVars: true });
  store.addCard({ title: "原样", prompt: "{{a}}", manualVars: false });
  store.addCard({ title: "自动", prompt: "{{a}}" });
  const reloaded = Store.load(storage);
  const byTitle = Object.fromEntries(reloaded.cards.map((c) => [c.title, c]));
  assert.equal(byTitle["弹窗"].manualVars, true);
  assert.equal(byTitle["原样"].manualVars, false);
  assert.equal("manualVars" in byTitle["自动"], false, "自动态不写字段");

  // v0 旧结构迁移：卡片不带 manualVars（=自动），正文原样保留
  const old = JSON.stringify({ categories: ["学习"], cards: [{ id: "c1", title: "旧卡", content: "【内容】", category: "学习" }] });
  const migrated = migrate(old, memStorage(), 1);
  assert.equal("manualVars" in migrated.cards[0], false);
  assert.equal(migrated.cards[0].prompt, "【内容】");
});

test("manualVars：收藏副本与复制卡继承，importCards 保留", () => {
  const store = new Store(memStorage(), emptyState());
  const src = store.addCard({ title: "源", prompt: "{{a}}", manualVars: false });
  const fav = store.favoriteCard(src.id);
  assert.equal(fav.manualVars, false, "快捷区副本继承 manualVars");
  const dup = store.duplicateCard(src.id);
  assert.equal(dup.manualVars, false, "复制卡继承 manualVars");

  const r = store.importCards(
    [{ title: "导入弹窗", prompt: "{{a}}", manualVars: true }, { title: "导入非法", prompt: "x", manualVars: 1 }],
    [], "merge",
  );
  assert.equal(r.added[0].manualVars, true);
  assert.equal(r.added[1].manualVars, undefined, "导入非法值净化");
});

// ---------- manualVars 三态：导入导出回环 ----------
function transferState() {
  const s = emptyState();
  s.cards = [
    { id: "pp1", title: "弹窗卡", prompt: "总结 {{内容}}", categoryId: "cat_import", tags: [], badges: [], order: 100, createdAt: 1, updatedAt: 1, usageCount: 0, manualVars: true },
    { id: "pp2", title: "原样卡", prompt: "总结 {{内容}}", categoryId: "cat_import", tags: [], badges: [], order: 200, createdAt: 1, updatedAt: 1, usageCount: 0, manualVars: false },
    { id: "pp3", title: "自动卡", prompt: "总结 {{内容}}", categoryId: "cat_import", tags: [], badges: [], order: 300, createdAt: 1, updatedAt: 1, usageCount: 0 },
  ];
  return s;
}

test("manualVars：JSON 导出→解析回环三态不丢，非法值净化", () => {
  const parsed = parseJson(exportJson(transferState()));
  assert.equal(parsed.ok, true);
  const byId = Object.fromEntries(parsed.data.cards.map((c) => [c.id, c]));
  assert.equal(byId.pp1.manualVars, true);
  assert.equal(byId.pp2.manualVars, false);
  assert.equal("manualVars" in byId.pp3, false);

  const dirty = JSON.stringify({ version: 1, categories: [], cards: [
    { id: "a", title: "x", prompt: "p", manualVars: "true" },
    { id: "b", title: "y", prompt: "p", manualVars: false },
  ], deletedCards: [{ id: "c", title: "z", prompt: "p", manualVars: 0 }] });
  const cleaned = parseJson(dirty);
  assert.equal("manualVars" in cleaned.data.cards[0], false, "字符串净化掉");
  assert.equal(cleaned.data.cards[1].manualVars, false);
  assert.equal("manualVars" in cleaned.data.deletedCards[0], false, "deletedCards 同样净化");
});

test("manualVars：Markdown meta 回环三态不丢，非法 meta 值净化，导出定界格式不变", () => {
  const md = exportMarkdown(transferState());
  assert.ok(md.includes("**输入**：【总结 {{内容}}】"), "导出定界 **输入**：【…】保持不变");
  const { cards } = parseMarkdown(md);
  const byId = Object.fromEntries(cards.map((c) => [c.id, c]));
  assert.equal(byId.pp1.manualVars, true);
  assert.equal(byId.pp2.manualVars, false);
  assert.equal(byId.pp3.manualVars, undefined);

  const dirtyMd = [
    "# PromptBox Export", "", "## 分类：新导入", "### 脏卡",
    '{/* promptbox:card {"id":"pp9","tags":[],"badges":[],"manualVars":"yes"} */}',
    "**输入**：【正文】", "",
  ].join("\n");
  const dirty = parseMarkdown(dirtyMd);
  assert.equal(dirty.cards[0].manualVars, undefined, "meta 非法值不入卡");
});

// ---------- polish 模板 {{}} 化 ----------
test("polish：骨架统一 {{}}、顺序不变、参考示例可选语义保留", () => {
  assert.deepEqual(PROMPT_TEMPLATE_LINES, [
    "{{角色}}：", "{{背景/上下文}}：", "{{任务目标}}：", "{{输入内容}}：",
    "{{约束要求}}：", "  - 字数：", "  - 语气风格：", "  - 禁止事项：",
    "{{输出格式}}：", "{{验收标准}}：", "{{参考示例}}（可选）",
  ]);
  const local = polishLocally("帮我写总结");
  assert.ok(!local.text.includes("【"), "本地降级骨架零【");
  assert.deepEqual(extractVars(local.text),
    ["角色", "背景/上下文", "任务目标", "输入内容", "约束要求", "输出格式", "验收标准", "参考示例"]);
  const lines = local.text.split("\n");
  assert.equal(lines[lines.indexOf("{{输入内容}}：") + 1], "帮我写总结", "原文紧跟 {{输入内容}}");
  assert.equal(promptTemplate(""), PROMPT_TEMPLATE_LINES.join("\n"));
});

test("polish：给宿主 AI 的指令骨架 {{}} 化并要求旧【】改写", () => {
  const text = buildPolishInstruction("帮我总结【内容】");
  const skeleton = text.split("待整理内容：")[0];
  for (const line of PROMPT_TEMPLATE_LINES) assert.ok(skeleton.includes(line), "缺骨架行 " + line);
  assert.ok(skeleton.includes("保留 {{}} 占位符原样"));
  assert.ok(skeleton.includes("统一改写为 {{}} 形式"));
  assert.ok(text.endsWith("帮我总结【内容】"), "用户原文原样附在指令末尾");
});

// ---------- 预置梳理 ----------
test("预置：35 条零【、中英变量数量对应", () => {
  assert.equal(PRESET_CARDS.length, 35);
  for (const c of PRESET_CARDS) {
    for (const field of ["title", "titleEn", "prompt", "promptEn"]) {
      assert.ok(!String(c[field]).includes("【"), c.presetId + " " + field + " 含【");
      assert.ok(!String(c[field]).includes("】"), c.presetId + " " + field + " 含】");
    }
    const zh = extractVars(c.prompt);
    const en = extractVars(c.promptEn);
    assert.ok(zh.length > 0, c.presetId + " 中文无变量");
    assert.equal(zh.length, en.length, c.presetId + " 中英变量数量不一致");
  }
});
