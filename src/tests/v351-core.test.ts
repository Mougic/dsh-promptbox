// v351-core.test.ts — v3.5.1 同步错误真实分类/地址校验/诊断/聚合状态/host Origin 矩阵。
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { bootstrapState } from "../core/bootstrap.ts";
import { syncFailureMessage } from "../core/sync.ts";
import {
  buildSyncDiagnostic, defaultSyncPrefs, syncStatusText, type SyncPrefs,
} from "../core/sync-prefs.ts";
import {
  classifyFetchThrow, exchangePairCode, recordSyncRound, runExtLocalSync,
  validateDshBaseUrl,
} from "../core/sync-client.ts";
import { createSyncHandlers } from "../host/sync-route.ts";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? (map.get(k) as string) : null),
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

function prefs(over: Partial<SyncPrefs> = {}): SyncPrefs {
  return { ...defaultSyncPrefs(), deviceId: "ext-test", ...over };
}

function fakeFetch(status: number, body: any): typeof fetch {
  return (async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  })) as any;
}

test("错误分类矩阵：六类原因文案各异，不再一律确认 DSH 已打开", () => {
  const cases: Array<[any, string, RegExp]> = [
    ["connect", "CONNECTION_REFUSED", /连接被拒绝/],
    ["connect", "PREFLIGHT_FAILED", /预检.*CORS/],
    ["connect", "FORBIDDEN_ORIGIN", /Origin 不在扩展白名单/],
    ["connect", "ROUTE_NOT_REGISTERED", /路由未注册/],
    ["auth", "BAD_PAIR_CODE", /配对码错误或已过期/],
    ["auth", "BAD_TOKEN", /令牌已失效/],
    ["connect", "BAD_ADDRESS", /地址格式不正确/],
    ["connect", "BACKGROUND_UNAVAILABLE", /扩展后台未响应/],
  ];
  const messages = cases.map(([stage, code, re]) => {
    const msg = syncFailureMessage(stage, code);
    assert.match(msg, re, code);
    assert.ok(!msg.includes("确认 DSH 已打开"), `${code} 不得误导排查`);
    return msg;
  });
  assert.equal(new Set(messages).size, cases.length, "文案互不相同");
  // GitHub pull 404 是仓库/分支问题，不是 DSH 路由未注册
  assert.match(syncFailureMessage("pull", 404), /找不到目标仓库或分支/);
});

test("地址校验矩阵：loopback 放行归一，非 loopback/坏格式拒绝", () => {
  assert.equal(validateDshBaseUrl("http://127.0.0.1:3080"), "http://127.0.0.1:3080");
  assert.equal(validateDshBaseUrl("http://127.0.0.1:3080/"), "http://127.0.0.1:3080");
  assert.equal(validateDshBaseUrl("127.0.0.1:3080"), "http://127.0.0.1:3080");
  assert.equal(validateDshBaseUrl("localhost:4000"), "http://localhost:4000");
  assert.equal(validateDshBaseUrl("http://localhost:3080/dsh"), "http://localhost:3080/dsh");
  for (const bad of [
    "", "  ", "not a url", "https://127.0.0.1:3080", "http://192.168.1.2:3080",
    "http://example.com:3080", "http://user:pass@127.0.0.1:3080",
    "http://127.0.0.1:99999", "http://127.0.0.1:3080/?x=1", "ftp://127.0.0.1",
  ]) {
    assert.equal(validateDshBaseUrl(bad), null, bad);
  }
});

test("配对分类：错码/来源被拒/路由未注册/连接拒绝/预检各报各的，坏地址不发请求", async () => {
  const p = prefs();
  await assert.rejects(
    exchangePairCode({ prefs: p, code: "000000", fetchFn: fakeFetch(401, { code: "BAD_PAIR_CODE" }) }),
    (e: any) => e.message === "BAD_PAIR_CODE" && e.stage === "auth" && e.httpStatus === 401,
  );
  await assert.rejects(
    exchangePairCode({ prefs: p, code: "123456", fetchFn: fakeFetch(403, { code: "FORBIDDEN_ORIGIN" }) }),
    (e: any) => e.message === "FORBIDDEN_ORIGIN" && e.stage === "connect",
  );
  await assert.rejects(
    exchangePairCode({ prefs: p, code: "123456", fetchFn: fakeFetch(404, {}) }),
    (e: any) => e.message === "ROUTE_NOT_REGISTERED" && e.httpStatus === 404,
  );
  await assert.rejects(
    exchangePairCode({
      prefs: p, code: "123456",
      fetchFn: (async () => { throw Object.assign(new Error("PREFLIGHT_FAILED"), { code: "PREFLIGHT_FAILED" }); }) as any,
    }),
    (e: any) => e.message === "PREFLIGHT_FAILED",
  );
  await assert.rejects(
    exchangePairCode({
      prefs: p, code: "123456",
      fetchFn: (async () => { throw new TypeError("Failed to fetch"); }) as any,
    }),
    (e: any) => e.message === "CONNECTION_REFUSED",
  );
  let called = false;
  await assert.rejects(
    exchangePairCode({
      prefs: prefs({ dshBaseUrl: "http://example.com" }), code: "123456",
      fetchFn: (async () => { called = true; throw new Error("x"); }) as any,
    }),
    (e: any) => e.message === "BAD_ADDRESS",
  );
  assert.equal(called, false, "坏地址不发请求");
  assert.equal(classifyFetchThrow(new Error("whatever")), "CONNECTION_REFUSED");
});

test("本地同步失败：token 失效分类 + 保留上次成功时间 + 错误字段落盘", async () => {
  const storage = memoryStorage();
  const store = bootstrapState(storage);
  const p = prefs({ pairToken: "tok", lastSyncAt: 1700000000000, lastStatus: "ok" });
  const r = await runExtLocalSync({
    store, storage, prefs: p, fetchFn: fakeFetch(401, { code: "BAD_TOKEN" }),
  });
  assert.equal(r.ok, false);
  assert.equal(r.code, "BAD_TOKEN");
  assert.equal(r.httpStatus, 401);
  assert.match(r.message, /令牌已失效/);
  assert.equal(p.lastSyncAt, 1700000000000, "失败不抹上次成功时间");
  assert.equal(p.lastErrorCode, "BAD_TOKEN");
  assert.equal(p.lastErrorStage, "auth");
  assert.match(syncStatusText(p), /上次成功同步/, "状态文案同时给失败原因与上次成功");
});

test("多通道聚合：本地失败+GitHub 成功不得刷成假绿", () => {
  const storage = memoryStorage();
  const p = prefs({ githubEnabled: true });
  recordSyncRound(storage, p, [
    { ok: false, changed: 0, stage: "connect", code: "CONNECTION_REFUSED", message: "连接被拒绝" },
    { ok: true, changed: 0, stage: "done", message: "GitHub 备份已是最新" },
  ]);
  assert.equal(p.lastStatus, "error");
  assert.equal(p.lastErrorCode, "CONNECTION_REFUSED");
  assert.ok(p.lastMessage.includes("连接被拒绝") && p.lastMessage.includes("GitHub"));
  recordSyncRound(storage, p, [
    { ok: true, changed: 1, stage: "done", message: "本地同步完成" },
  ]);
  assert.equal(p.lastStatus, "ok");
  assert.equal(p.lastErrorCode, "");
});

test("同步诊断：含地址/阶段/HTTP/Origin/版本，绝不含 token/配对码/userinfo", () => {
  const p = prefs({
    pairToken: "pair-secret-token",
    githubToken: "gh-secret-token",
    githubEnabled: true,
    dshBaseUrl: "http://someone:hunter2@127.0.0.1:3080",
    lastStatus: "error",
    lastErrorCode: "CONNECTION_REFUSED",
    lastErrorStage: "connect",
    lastHttpStatus: 0,
    lastMessage: "连接被拒绝 pair-secret-token",
  });
  const text = buildSyncDiagnostic(p, {
    version: "3.5.1",
    originType: "content-script(网页 Origin) → background 中转",
  });
  for (const needle of ["3.5.1", "127.0.0.1:3080", "connect", "CONNECTION_REFUSED", "background"]) {
    assert.ok(text.includes(needle), needle);
  }
  for (const secret of ["pair-secret-token", "gh-secret-token", "hunter2", "someone"]) {
    assert.ok(!text.includes(secret), `诊断不得含 ${secret}`);
  }
});

test("host Origin 矩阵：扩展 Origin 放行 CORS，网页/空/伪造 Origin 一律 403 无 CORS 头", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "promptbox-origin-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const handlers = createSyncHandlers({ dir: path.join(root, ".dsh") });
  const call = async (origin?: string, method = "OPTIONS") => {
    const headers: Record<string, string> = { host: "127.0.0.1:3080" };
    if (origin !== undefined) headers.origin = origin;
    const req: any = {
      method, headers, socket: { remoteAddress: "127.0.0.1" },
      async *[Symbol.asyncIterator]() { /* 无 body */ },
    };
    const res: any = {
      statusCode: 0, headers: {} as Record<string, string>, text: "",
      setHeader(n: string, v: string) { this.headers[n.toLowerCase()] = v; },
      end(c?: string) { this.text = c ?? ""; },
    };
    await handlers.extension(req, res);
    return res;
  };
  for (const ok of ["chrome-extension://abcdefghijklmnopabcdefghijklmnop", "moz-extension://12345678-1234-1234-1234-123456789abc"]) {
    const res = await call(ok);
    assert.equal(res.statusCode, 204, ok);
    assert.equal(res.headers["access-control-allow-origin"], ok);
    assert.equal(res.headers["access-control-allow-private-network"], "true");
  }
  for (const bad of [
    "https://chat.deepseek.com", "https://chatgpt.com", "http://127.0.0.1:3080",
    "chrome-extension://", "chrome-extension://evil.example/path", "null", "",
  ]) {
    const res = await call(bad);
    assert.equal(res.statusCode, 403, bad || "(empty)");
    assert.equal(res.headers["access-control-allow-origin"], undefined, "不给 CORS 头");
    assert.equal(JSON.parse(res.text).code, "FORBIDDEN_ORIGIN");
  }
  const noOrigin = await call(undefined);
  assert.equal(noOrigin.statusCode, 403);
});
