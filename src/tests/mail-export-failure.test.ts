// mail-export-failure.test.ts — 邮件发送 TypeError 回归（v3.1.0 真机故障）：
// 探活 ok、发送/验证全报 unreachable 且诊断无 POST 记录，根因是 fetch 前
// snapshotContent 导出异常卡片抛 TypeError，被误分类为通道不可达。
// 本文件固化：异常数据导出不抛错、verify 不触发 snapshot、
// 导出失败分类 export-failed、诊断含 stage 且脱敏。
import { test } from "node:test";
import assert from "node:assert/strict";
import { exportJson, exportMarkdown, parseJson, parseMarkdown } from "../core/transfer.ts";
import {
  classifyMailSendFailure, mailErrorStage, mailFailureMessage, prepareMailAttachments,
  sanitizeMailDiagnosticError, serializeMailPayload,
} from "../core/mail.ts";
import { Store } from "../core/store.ts";
import zh from "../i18n/zh.json" with { type: "json" };
import en from "../i18n/en.json" with { type: "json" };

function baseState(): any {
  return {
    version: 1, revision: 1,
    categories: [
      { id: "c1", name: "学习理解", order: 100 },
      { id: "cat_import", name: "新导入", builtin: "import", order: 999900 },
    ],
    cards: [
      { id: "ok1", title: "正常卡", prompt: "正常正文", categoryId: "c1", tags: ["学习"], badges: [], order: 100, createdAt: 1, updatedAt: 1, usageCount: 0 },
    ],
  };
}

const badCardVariants: Array<[string, (s: any) => void]> = [
  ["正文缺失", (s) => { delete s.cards[0].prompt; }],
  ["正文为数字", (s) => { s.cards[0].prompt = 123; }],
  ["正文为对象", (s) => { s.cards[0].prompt = { text: "对象正文" }; }],
  ["正文为 null", (s) => { s.cards[0].prompt = null; }],
  ["标题缺失", (s) => { delete s.cards[0].title; }],
  ["空卡 null", (s) => { s.cards.push(null); }],
  ["卡为字符串", (s) => { s.cards.push("坏卡"); }],
  ["分类 null", (s) => { s.categories.push(null); }],
  ["tags 循环引用", (s) => { const t: any[] = []; t.push(t); s.cards[0].tags = t; }],
  ["卡片循环引用", (s) => { s.cards[0].self = s.cards[0]; }],
  ["order 为 BigInt", (s) => { s.cards[0].order = 10n; }],
  ["tags 为字符串", (s) => { s.cards[0].tags = "单个标签"; }],
  ["badges 为数字", (s) => { s.cards[0].badges = 7; }],
];

test("异常卡片数据导出 md/json 永不抛错，正常卡不受影响", () => {
  for (const [name, mutate] of badCardVariants) {
    const s = baseState();
    s.cards.push({ id: "ok2", title: "第二张正常卡", prompt: "第二份正文", categoryId: "c1", tags: [], badges: [], order: 200, createdAt: 1, updatedAt: 1, usageCount: 0 });
    mutate(s);
    let md = "";
    let json = "";
    assert.doesNotThrow(() => { md = exportMarkdown(s); }, `${name} md`);
    assert.doesNotThrow(() => { json = exportJson(s, null); }, `${name} json`);
    assert.ok(md.includes("第二张正常卡"), `${name} md 正常卡保留`);
    const parsed = parseJson(json);
    assert.ok(parsed.ok, `${name} json 可回读`);
    assert.ok(parsed.data.cards.some((c: any) => c.title === "第二张正常卡"), `${name} json 正常卡保留`);
    assert.doesNotThrow(() => parseMarkdown(md), `${name} md 可回读`);
  }
});

test("state 本身异常（cards/categories 非数组、state 为 null）导出不抛错", () => {
  for (const s of [null, undefined, {}, { cards: {}, categories: "x" }, { cards: null, categories: null }]) {
    assert.doesNotThrow(() => exportMarkdown(s as any));
    assert.doesNotThrow(() => exportJson(s as any, null));
  }
});

test("属性：随机异常字段注入，导出恒不抛错且 JSON 可回读", () => {
  let seed = 0xBADC0DE;
  const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const junk: any[] = [undefined, null, 0, 42, true, {}, [], { text: "x" }, 10n, "文本", ["a", 1, null]];
  for (let i = 0; i < 200; i++) {
    const s = baseState();
    const card: any = { id: `bad${i}`, categoryId: "c1" };
    for (const field of ["title", "prompt", "titleEn", "promptEn", "tags", "badges", "tagsEn", "badgesEn", "order", "createdAt", "manualVars"]) {
      card[field] = junk[Math.floor(rand() * junk.length)];
    }
    if (rand() < 0.3) card.self = card;
    s.cards.push(card);
    assert.doesNotThrow(() => exportMarkdown(s), `#${i} md`);
    const json = exportJson(s, null);
    assert.ok(parseJson(json).ok, `#${i} json 回读`);
  }
});

test("入库归一化：导入异常正文/标签后存为字符串，导出不抛错", () => {
  const mem = new Map<string, string>();
  const storage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
    removeItem: (k: string) => { mem.delete(k); },
  };
  const store = new Store(storage as any, baseState());
  const { added } = store.importCards([
    { title: "数字正文", prompt: 123, tags: "单个" },
    { title: "对象正文", prompt: { text: "对象里的正文" }, badges: 7 },
    { title: "缺正文" },
  ], [], "merge");
  assert.equal(added.length, 3);
  for (const c of added) assert.equal(typeof c.prompt, "string");
  assert.equal(added[0].prompt, "123");
  assert.equal(added[1].prompt, "对象里的正文");
  assert.doesNotThrow(() => exportMarkdown(store.state));
  assert.doesNotThrow(() => exportJson(store.state, null));
});

test("verifyOnly 不触发 snapshot，异常库也能验证连接", () => {
  let snapshotCalls = 0;
  const attachments = prepareMailAttachments({
    verifyOnly: true,
    stamp: "2026-12-16-13-00-00",
    testBody: "test",
    snapshot: () => { snapshotCalls++; throw new TypeError("c.prompt.split is not a function"); },
  });
  assert.equal(snapshotCalls, 0, "验证连接绝不生成备份快照");
  assert.equal(attachments.length, 1);
  assert.equal(attachments[0].filename, "promptbox-test.md");
});

test("正式发送 snapshot 抛错：stage=export，分类 export-failed 而非 unreachable", () => {
  let caught: any = null;
  try {
    prepareMailAttachments({
      verifyOnly: false,
      stamp: "2026-12-16-13-00-00",
      testBody: "test",
      snapshot: () => { throw new TypeError("Cannot read properties of undefined (reading 'split')"); },
    });
  } catch (error) {
    caught = error;
  }
  assert.ok(caught, "应抛带 stage 的错误");
  assert.equal(mailErrorStage(caught), "export");
  assert.equal(
    classifyMailSendFailure({ threw: true, stage: mailErrorStage(caught), errorName: caught.name }),
    "export-failed",
  );
});

test("serialize 循环引用：stage=serialize，分类 export-failed", () => {
  const payload: any = { to: "a@b.co" };
  payload.self = payload;
  let caught: any = null;
  try { serializeMailPayload(payload); } catch (error) { caught = error; }
  assert.equal(mailErrorStage(caught), "serialize");
  assert.equal(classifyMailSendFailure({ threw: true, stage: "serialize" }), "export-failed");
  assert.equal(classifyMailSendFailure({ threw: true, stage: "encode" }), "export-failed");
});

test("分类：unreachable 只留给 fetch 本身抛错", () => {
  assert.equal(classifyMailSendFailure({ threw: true, stage: "fetch", errorName: "TypeError" }), "unreachable");
  assert.equal(classifyMailSendFailure({ threw: true, stage: "fetch", errorName: "TimeoutError" }), "timeout");
  for (const stage of ["export", "encode", "serialize"] as const) {
    assert.equal(classifyMailSendFailure({ threw: true, stage, errorName: "TypeError" }), "export-failed", stage);
  }
});

test("诊断脱敏：errorName 保留，message 截断且不含邮箱/授权码/长令牌", () => {
  const err = new TypeError(
    `send to someone@example.com failed pass=hunter2secret token ${"A".repeat(40)} ${"长".repeat(300)}`,
  );
  const diag = sanitizeMailDiagnosticError(err);
  assert.equal(diag.errorName, "TypeError");
  assert.ok(!diag.errorMessage.includes("someone@example.com"), "不含邮箱");
  assert.ok(!diag.errorMessage.includes("hunter2secret"), "不含授权码");
  assert.ok(!diag.errorMessage.includes("A".repeat(40)), "不含长令牌");
  assert.ok(diag.errorMessage.length <= 160, "截断");
});

test("界面文案：export-failed 显示备份内容生成失败，中英键齐", () => {
  const tZh = (key: string) => (zh as any)[key] ?? key;
  const tEn = (key: string) => (en as any)[key] ?? key;
  assert.ok(mailFailureMessage(tZh as any, "export-failed").includes("备份内容生成失败"));
  assert.ok(mailFailureMessage(tEn as any, "export-failed").includes("backup content"));
  assert.ok(!mailFailureMessage(tZh as any, "export-failed").includes("不可达"));
});
