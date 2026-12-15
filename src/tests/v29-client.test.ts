// v29-client.test.ts — v2.9 客户端/路由纯逻辑：manualVars 判定、Token 估算、
// 变量值记忆、选区替换计算、邮件路由候选路径与探活分类、诊断打码。
import { test } from "node:test";
import assert from "node:assert/strict";
import { shouldPromptVars, estimateTokens, loadVarMemory, saveVarMemory } from "../client/logic.ts";
import { computeReplaceResult, snapshotComposerSelection, insertIntoComposer, type Composer } from "../client/dom.ts";
import { routeCandidates, classifyRouteProbe, maskEmail } from "../core/mail.ts";

function memStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
    removeItem: (k: string) => { data.delete(k); },
    data,
  };
}

test("shouldPromptVars：manualVars 三态判定", () => {
  assert.equal(shouldPromptVars({ manualVars: false, prompt: "{{x}}" }), false);
  assert.equal(shouldPromptVars({ manualVars: true, prompt: "{{x}}" }), true);
  assert.equal(shouldPromptVars({ manualVars: true, prompt: "无变量" }), false);
  assert.equal(shouldPromptVars({ prompt: "{{x}}" }), true);
  assert.equal(shouldPromptVars({ prompt: "无变量" }), false);
});

test("estimateTokens：中文约1字1 token、英文约4字符1 token、非空至少1", () => {
  assert.equal(estimateTokens(""), 0);
  assert.equal(estimateTokens("你好世界"), 4);
  assert.equal(estimateTokens("abcdefgh"), 2);
  assert.equal(estimateTokens("a"), 1);
  assert.ok(estimateTokens("你好 hello world 这是一个测试") >= 8);
});

test("变量值记忆：按卡往返、空值不记、损坏容错", () => {
  const s = memStorage();
  saveVarMemory(s, "card1", { 内容: "abc", 格式: "" });
  assert.deepEqual(loadVarMemory(s, "card1"), { 内容: "abc" });
  assert.deepEqual(loadVarMemory(s, "card2"), {});
  saveVarMemory(s, "card1", {});
  assert.deepEqual(loadVarMemory(s, "card1"), {});
  s.data.set("dsh.promptbox.varMemory.v1", "{损坏");
  assert.deepEqual(loadVarMemory(s, "card1"), {});
});

test("computeReplaceResult：手动选区只换选区，无选区/越界全量", () => {
  assert.equal(computeReplaceResult("hello world", "XX", 6, 11), "hello XX");
  assert.equal(computeReplaceResult("hello", "XX", 2, 2), "XX");
  assert.equal(computeReplaceResult("hello", "XX", -1, 99), "XX");
  assert.equal(computeReplaceResult("", "XX", 0, 0), "XX");
  // 属性：随机选区替换后长度与前后缀保持
  let seed = 42;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = 0; i < 200; i++) {
    const len = 1 + Math.floor(rnd() * 20);
    const existing = "a".repeat(len);
    const start = Math.floor(rnd() * len);
    const end = start + 1 + Math.floor(rnd() * (len - start));
    const out = computeReplaceResult(existing, "ZZ", start, end);
    assert.equal(out.length, len - (end - start) + 2);
    assert.equal(out.slice(0, start), existing.slice(0, start));
    assert.equal(out.slice(start + 2), existing.slice(end));
  }
});

test("选区快照+替换：textarea 手动选区只换选区，无选区全量", () => {
  const mk = (value: string, s: number, e: number) => {
    const el: any = {
      value, selectionStart: s, selectionEnd: e, focus() {},
      dispatchEvent() { return true; },
      setRangeText(text: string, a: number, b: number) { this.value = this.value.slice(0, a) + text + this.value.slice(b); },
    };
    return { el, kind: "textarea" } as Composer;
  };
  const c1 = mk("hello world", 6, 11);
  const snap1 = snapshotComposerSelection(c1);
  assert.equal(snap1.manual, true);
  insertIntoComposer(c1, "XX", "replace", snap1);
  assert.equal((c1.el as any).value, "hello XX");

  const c2 = mk("hello world", 3, 3);
  const snap2 = snapshotComposerSelection(c2);
  assert.equal(snap2.manual, false);
  insertIntoComposer(c2, "XX", "replace", snap2);
  assert.equal((c2.el as any).value, "XX");
});

test("contenteditable 静默失效（execCommand 返回 true 不改文本）自动降级并标记", () => {
  const el: any = {
    textContent: "原文", innerText: "原文", focus() {}, dispatchEvent() { return true; },
    ownerDocument: { execCommand() { return true; } },
  };
  const r = insertIntoComposer({ el, kind: "editable" } as Composer, "新", "replace");
  assert.equal(el.textContent, "新");
  assert.equal(r.degraded, true);
  assert.equal(r.ok, true);
});

test("routeCandidates：根路径只给绝对路径，子路径加候选", () => {
  assert.deepEqual(routeCandidates("/promptbox/mail", "/"), ["/promptbox/mail"]);
  assert.deepEqual(routeCandidates("/promptbox/mail", "/dsh/chat"), ["/promptbox/mail", "/dsh/promptbox/mail"]);
  assert.deepEqual(routeCandidates("/promptbox/mail", "/promptbox/x"), ["/promptbox/mail"]);
});

test("classifyRouteProbe：四类故障可区分", () => {
  assert.equal(classifyRouteProbe({ threw: true }), "unreachable");
  assert.equal(classifyRouteProbe({ threw: false, status: 404 }), "not-registered");
  assert.equal(classifyRouteProbe({ threw: false, status: 403 }), "guard-blocked");
  assert.equal(classifyRouteProbe({ threw: false, status: 200, mailAvailable: false }), "mail-unavailable");
  assert.equal(classifyRouteProbe({ threw: false, status: 200, mailAvailable: true }), "ok");
  assert.equal(classifyRouteProbe({ threw: false, status: 500 }), "http-error");
});

test("maskEmail：诊断打码不泄漏完整地址", () => {
  assert.equal(maskEmail("someone@example.com"), "s***@example.com");
  assert.equal(maskEmail(""), "");
  assert.equal(maskEmail("notanemail"), "***");
});
