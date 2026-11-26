// spike.test.ts — M0 三级降级路径验证（假 DOM 模拟宿主能力开关）
// 规格要求：官方 API → DOM 回退 → 不可用，逐级下降；能力矩阵见 docs/capability-matrix.md
import { test } from "node:test";
import assert from "node:assert/strict";
import { probeCapabilities, getLocale, insertDraft, findTrailingButton } from "../host/host-adapter.ts";

// 假 DOM 构造器：可配置能力开关
function fakeDom(opts = {}) {
  const el = (props) => ({ ...props });
  return {
    documentElement: { lang: opts.docLang || "" },
    querySelector(sel) {
      if (sel === "textarea") return opts.textarea ? el({ setRangeText(t, s, e, m) { opts.log?.push(["setRangeText", t]); }, dispatchEvent() {}, value: "", selectionEnd: 0 }) : null;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === "button") return opts.aiBtn ? [el({ textContent: "AI 控制电脑" })] : [];
      return [];
    },
    querySelectorAll_dataMessageId: opts.userMsg ? 1 : 0,
  };
}

test("Spike：全部能力缺失 → 全 false（不可用降级）", () => {
  const caps = probeCapabilities(null, fakeDom({}));
  assert.deepEqual(caps, { locale: false, draftApi: false, trailingSlot: false, userSlot: false });
  // insertDraft 三级全断
  const r = insertDraft(null, "x", "append", null);
  assert.equal(r.via, "none");
  assert.equal(r.ok, false);
});

test("Spike：仅 DOM 回退可用 → locale/draftApi/trailingSlot 为 true（二级降级）", () => {
  const caps = probeCapabilities(null, fakeDom({ docLang: "zh-CN", textarea: true, aiBtn: true }));
  assert.equal(caps.locale, true, "documentElement.lang 兜底");
  assert.equal(caps.draftApi, true, "setRangeText 兜底");
  assert.equal(caps.trailingSlot, true, "AI 控制电脑按钮兜底");
  assert.equal(caps.userSlot, false, "无 message-id 时不可用");
});

test("Spike：官方 API 全可用 → 全 true（一级命中）", () => {
  const ctx = { locale: "zh", getDraft() {}, insertDraft() {}, registerTrailingSlot() {}, chat: { node: {} } };
  const caps = probeCapabilities(ctx, fakeDom({ docLang: "", textarea: true }));
  assert.deepEqual(caps, { locale: true,draftApi: true, trailingSlot: true, userSlot: true });
});

test("Spike：getLocale 优先级 ctx.locale > documentElement.lang > null", () => {
  assert.equal(getLocale({ locale: "en" }, fakeDom({ docLang: "zh-CN" })), "en", "ctx 优先");
  assert.equal(getLocale(null, fakeDom({ docLang: "zh-CN" })), "zh", "DOM 兜底");
  assert.equal(getLocale(null, fakeDom({})), null, "全无 → null");
});

test("Spike：insertDraft 三级通道按优先级", () => {
  // 一级：ctx.insertDraft（官方 API）
  const apiLog = [];
  const ctx1 = { insertDraft(t) { apiLog.push(t); return true; } };
  const r1 = insertDraft(null, "文本", "append", ctx1);
  assert.equal(r1.via, "api");
  assert.equal(r1.ok, true);
  assert.deepEqual(apiLog, ["文本"]);
  // 二级：setRangeText（DOM 回退）
  const log = [];
  const domTextarea = {
    value: "", selectionEnd: 0,
    setRangeText(t) { log.push(t); this.value = t; },
    dispatchEvent() {},
  };
  const r2 = insertDraft(domTextarea, "文本2", "append", null);
  assert.equal(r2.via, "setRangeText");
  assert.equal(r2.ok, true);
  assert.deepEqual(log, ["文本2"]);
  // 三级：全不可用
  const r3 = insertDraft(null, "x", "append", null);
  assert.equal(r3.via, "none");
  assert.equal(r3.ok, false);
});