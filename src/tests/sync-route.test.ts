import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { SYNC_SCHEMA_VERSION } from "../core/sync.ts";
import {
  SYNC_EXT_PATH,
  SYNC_LOCAL_PATH,
  SYNC_PAIR_PATH,
  SYNC_UNPAIR_PATH,
  createSyncHandlers,
  installSyncRoute,
} from "../host/sync-route.ts";

const EXT_ORIGIN = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
const LOCAL_ORIGIN = "http://127.0.0.1:3080";

function snapshot(overrides: Record<string, any> = {}): any {
  return {
    schemaVersion: SYNC_SCHEMA_VERSION,
    exportedAt: 1000,
    deviceId: "device-a",
    categories: [{ id: "cat_1", name: "分类一", order: 0 }],
    cards: [
      {
        id: "pp_1", title: "卡一", prompt: "提示一", categoryId: "cat_1",
        tags: [], badges: [], order: 0, createdAt: 100, updatedAt: 100,
      },
    ],
    ...overrides,
  };
}

/** 假 req/res 直接调 handler：req 可异步迭代（readJsonBody 的读法），res 记录状态/头/正文 */
async function call(handler: any, opts: {
  method?: string;
  origin?: string;
  authorization?: string;
  body?: any;
  remoteAddress?: string;
  host?: string;
  headers?: Record<string, string>;
} = {}): Promise<{ status: number; headers: Record<string, string>; json: any; text: string }> {
  const headers: Record<string, string> = { host: opts.host ?? "127.0.0.1:3080" };
  if (opts.origin !== undefined) headers.origin = opts.origin;
  if (opts.authorization !== undefined) headers.authorization = opts.authorization;
  let raw: string | undefined;
  if (opts.body !== undefined) {
    raw = JSON.stringify(opts.body);
    headers["content-type"] = "application/json";
    headers["content-length"] = String(Buffer.byteLength(raw));
  }
  Object.assign(headers, opts.headers ?? {});
  const req: any = {
    method: opts.method ?? "GET",
    headers,
    socket: { remoteAddress: opts.remoteAddress ?? "127.0.0.1" },
    async *[Symbol.asyncIterator]() {
      if (raw !== undefined) yield Buffer.from(raw);
    },
  };
  const res: any = {
    statusCode: 0,
    headers: {} as Record<string, string>,
    writableEnded: false,
    headersSent: false,
    text: "",
    setHeader(name: string, value: string) { this.headers[name.toLowerCase()] = value; },
    end(chunk?: string) { this.text = chunk ?? ""; this.writableEnded = true; },
  };
  await handler(req, res);
  return {
    status: res.statusCode,
    headers: res.headers,
    json: res.text ? JSON.parse(res.text) : null,
    text: res.text,
  };
}

async function setup(t: any) {
  const root = await mkdtemp(path.join(tmpdir(), "promptbox-sync-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dir = path.join(root, ".dsh");
  let clock = 1_700_000_000_000;
  const handlers = createSyncHandlers({ dir, now: () => clock });
  return {
    dir,
    file: path.join(dir, "promptbox-sync.json"),
    handlers,
    now: () => clock,
    advance: (ms: number) => { clock += ms; },
  };
}

async function requestPairCode(handlers: any) {
  const res = await call(handlers.pair, { method: "POST", origin: LOCAL_ORIGIN });
  assert.equal(res.status, 200);
  return res.json;
}

async function pairAndExchange(handlers: any): Promise<string> {
  const { code } = await requestPairCode(handlers);
  const res = await call(handlers.extension, {
    method: "POST", origin: EXT_ORIGIN, body: { code },
  });
  assert.equal(res.status, 200);
  return res.json.token;
}

test("配对全流程：pair -> exchange -> 带 token POST/GET，原始 token 不落盘", async (t) => {
  const { dir, file, handlers, now } = await setup(t);

  const pair = await call(handlers.pair, { method: "POST", origin: LOCAL_ORIGIN });
  assert.equal(pair.status, 200);
  assert.match(pair.json.code, /^\d{6}$/);
  assert.equal(pair.json.expiresAt, now() + 5 * 60 * 1000);
  assert.equal(pair.headers["cache-control"], "no-store");

  const exchange = await call(handlers.extension, {
    method: "POST", origin: EXT_ORIGIN, body: { code: pair.json.code },
  });
  assert.equal(exchange.status, 200);
  assert.match(exchange.json.token, /^[0-9a-f]{64}$/);
  assert.equal(exchange.headers["access-control-allow-origin"], EXT_ORIGIN);
  assert.equal(exchange.headers["cache-control"], "no-store");
  const token = exchange.json.token;

  // 配对码用过即作废
  const reuse = await call(handlers.extension, {
    method: "POST", origin: EXT_ORIGIN, body: { code: pair.json.code },
  });
  assert.equal(reuse.status, 401);
  assert.equal(reuse.json.code, "BAD_PAIR_CODE");

  const auth = `Bearer ${token}`;
  const posted = await call(handlers.extension, {
    method: "POST", origin: EXT_ORIGIN, authorization: auth, body: { snapshot: snapshot() },
  });
  assert.equal(posted.status, 200);
  assert.equal(posted.json.ok, true);
  assert.equal(posted.json.snapshot.cards.length, 1);
  assert.equal(posted.json.snapshot.cards[0].id, "pp_1");

  const got = await call(handlers.extension, {
    method: "GET", origin: EXT_ORIGIN, authorization: auth,
  });
  assert.equal(got.status, 200);
  assert.deepEqual(got.json.snapshot, posted.json.snapshot);

  // 存储文件只有 hash、没有原始 token；文件 0600、目录 0700
  const stored = await readFile(file, "utf8");
  assert.ok(!stored.includes(token));
  assert.match(JSON.parse(stored).tokenHash, /^[0-9a-f]{64}$/);
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  assert.equal((await stat(dir)).mode & 0o777, 0o700);
});

test("错码 401；新码覆盖旧码", async (t) => {
  const { handlers } = await setup(t);
  const first = await requestPairCode(handlers);
  const wrong = first.code === "000000" ? "000001" : "000000";
  const bad = await call(handlers.extension, {
    method: "POST", origin: EXT_ORIGIN, body: { code: wrong },
  });
  assert.equal(bad.status, 401);
  assert.equal(bad.json.code, "BAD_PAIR_CODE");

  // 生成新码（极小概率与旧码相同则再生成，直到不同）
  let second = await requestPairCode(handlers);
  for (let i = 0; second.code === first.code && i < 5; i++) {
    second = await requestPairCode(handlers);
  }
  assert.notEqual(second.code, first.code);
  const stale = await call(handlers.extension, {
    method: "POST", origin: EXT_ORIGIN, body: { code: first.code },
  });
  assert.equal(stale.status, 401);
  assert.equal(stale.json.code, "BAD_PAIR_CODE");

  const ok = await call(handlers.extension, {
    method: "POST", origin: EXT_ORIGIN, body: { code: second.code },
  });
  assert.equal(ok.status, 200);
  assert.match(ok.json.token, /^[0-9a-f]{64}$/);
});

test("过期配对码 401（注入 now）", async (t) => {
  const { handlers, advance } = await setup(t);
  const { code } = await requestPairCode(handlers);
  advance(5 * 60 * 1000); // 到达过期时刻
  const res = await call(handlers.extension, {
    method: "POST", origin: EXT_ORIGIN, body: { code },
  });
  assert.equal(res.status, 401);
  assert.equal(res.json.code, "BAD_PAIR_CODE");
});

test("无 token / 错 token 401", async (t) => {
  const { handlers } = await setup(t);

  const noTokenGet = await call(handlers.extension, { method: "GET", origin: EXT_ORIGIN });
  assert.equal(noTokenGet.status, 401);
  assert.equal(noTokenGet.json.code, "BAD_TOKEN");

  const noTokenPost = await call(handlers.extension, {
    method: "POST", origin: EXT_ORIGIN, body: { snapshot: snapshot() },
  });
  assert.equal(noTokenPost.status, 401);
  assert.equal(noTokenPost.json.code, "BAD_PAIR_CODE");

  await pairAndExchange(handlers);
  const badToken = `Bearer ${"0".repeat(64)}`;
  const badGet = await call(handlers.extension, {
    method: "GET", origin: EXT_ORIGIN, authorization: badToken,
  });
  assert.equal(badGet.status, 401);
  assert.equal(badGet.json.code, "BAD_TOKEN");
  const badPost = await call(handlers.extension, {
    method: "POST", origin: EXT_ORIGIN, authorization: badToken, body: { snapshot: snapshot() },
  });
  assert.equal(badPost.status, 401);
  assert.equal(badPost.json.code, "BAD_TOKEN");
});

test("非扩展 Origin 403 且不给 CORS 头；非 loopback 同样拒绝", async (t) => {
  const { handlers } = await setup(t);
  for (const origin of ["https://evil.example", "http://127.0.0.1:3080", undefined]) {
    const res = await call(handlers.extension, { method: "GET", origin });
    assert.equal(res.status, 403);
    assert.equal(res.json.code, "FORBIDDEN_ORIGIN");
    assert.equal(res.headers["access-control-allow-origin"], undefined);
  }
  const post = await call(handlers.extension, {
    method: "POST", origin: "https://evil.example", body: { code: "123456" },
  });
  assert.equal(post.status, 403);
  assert.equal(post.json.code, "FORBIDDEN_ORIGIN");
  assert.equal(post.headers["access-control-allow-origin"], undefined);

  const remote = await call(handlers.extension, {
    method: "GET", origin: EXT_ORIGIN, remoteAddress: "192.168.1.9",
  });
  assert.equal(remote.status, 403);
  assert.equal(remote.json.code, "FORBIDDEN");
  const badHost = await call(handlers.extension, {
    method: "GET", origin: EXT_ORIGIN, host: "evil.example",
  });
  assert.equal(badHost.status, 403);
  assert.equal(badHost.json.code, "FORBIDDEN");
});

test("OPTIONS 预检带 CORS 与 Private-Network 头", async (t) => {
  const { handlers } = await setup(t);
  for (const origin of [EXT_ORIGIN, "moz-extension://12345678-1234-1234-1234-1234567890ab"]) {
    const res = await call(handlers.extension, { method: "OPTIONS", origin });
    assert.equal(res.status, 204);
    assert.equal(res.headers["access-control-allow-origin"], origin);
    assert.equal(res.headers["access-control-allow-methods"], "GET,POST,OPTIONS");
    assert.equal(res.headers["access-control-allow-headers"], "Authorization,Content-Type");
    assert.equal(res.headers["access-control-allow-private-network"], "true");
    assert.equal(res.headers["cache-control"], "no-store");
  }
});

test("local POST merge 后 GET 一致；非法快照 400", async (t) => {
  const { handlers } = await setup(t);

  const empty = await call(handlers.local, { method: "GET", origin: LOCAL_ORIGIN });
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.json, { ok: true, snapshot: null });

  const bad = await call(handlers.local, {
    method: "POST", origin: LOCAL_ORIGIN, body: { snapshot: { nope: true } },
  });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.code, "BAD_SNAPSHOT");

  const first = await call(handlers.local, {
    method: "POST", origin: LOCAL_ORIGIN, body: { snapshot: snapshot() },
  });
  assert.equal(first.status, 200);
  assert.equal(first.json.snapshot.cards.length, 1);

  // 第二份：pp_1 更新（updatedAt 更大）+ 新增 pp_2，合并后两张都在、pp_1 取新版
  const second = await call(handlers.local, {
    method: "POST",
    origin: LOCAL_ORIGIN,
    body: {
      snapshot: snapshot({
        exportedAt: 2000,
        deviceId: "device-b",
        cards: [
          {
            id: "pp_1", title: "卡一新版", prompt: "提示一新版", categoryId: "cat_1",
            tags: [], badges: [], order: 0, createdAt: 100, updatedAt: 200,
          },
          {
            id: "pp_2", title: "卡二", prompt: "提示二", categoryId: "cat_1",
            tags: [], badges: [], order: 1, createdAt: 150, updatedAt: 150,
          },
        ],
      }),
    },
  });
  assert.equal(second.status, 200);
  assert.equal(second.json.snapshot.cards.length, 2);
  assert.equal(second.json.snapshot.cards.find((c: any) => c.id === "pp_1").title, "卡一新版");

  const got = await call(handlers.local, { method: "GET", origin: LOCAL_ORIGIN });
  assert.equal(got.status, 200);
  assert.deepEqual(got.json.snapshot, second.json.snapshot);

  // local 只认 loopback 同源：扩展 Origin 与非 loopback 地址都被 guard 挡下
  const extOrigin = await call(handlers.local, { method: "GET", origin: EXT_ORIGIN });
  assert.equal(extOrigin.status, 403);
  const remote = await call(handlers.local, {
    method: "GET", origin: LOCAL_ORIGIN, remoteAddress: "10.0.0.2",
  });
  assert.equal(remote.status, 403);
});

test("快照含 token 字段被清洗，不落盘、不回显", async (t) => {
  const { file, handlers } = await setup(t);
  const secret = "SECRET_TOKEN_VALUE_123";
  const dirty = snapshot({ token: secret, githubToken: secret });
  dirty.cards[0].token = secret;
  dirty.cards[0].usageCount = 99;

  const res = await call(handlers.local, {
    method: "POST", origin: LOCAL_ORIGIN, body: { snapshot: dirty },
  });
  assert.equal(res.status, 200);
  assert.ok(!res.text.includes(secret));

  const stored = await readFile(file, "utf8");
  assert.ok(!stored.includes(secret));
  assert.ok(!stored.includes('"token"'));
  assert.ok(!stored.includes("usageCount"));
});

test("body 超过 16MB 回 413", async (t) => {
  const { handlers } = await setup(t);
  const tooLarge = String(16 * 1024 * 1024 + 1);
  const local = await call(handlers.local, {
    method: "POST", origin: LOCAL_ORIGIN,
    body: { snapshot: snapshot() }, headers: { "content-length": tooLarge },
  });
  assert.equal(local.status, 413);
  assert.equal(local.json.code, "BODY_TOO_LARGE");

  const ext = await call(handlers.extension, {
    method: "POST", origin: EXT_ORIGIN,
    body: { code: "123456" }, headers: { "content-length": tooLarge },
  });
  assert.equal(ext.status, 413);
  assert.equal(ext.json.code, "BODY_TOO_LARGE");
  assert.equal(ext.headers["access-control-allow-origin"], EXT_ORIGIN);
});

test("installSyncRoute：无 webServer 跳过；注册四条路由；部分失败回滚", () => {
  assert.deepEqual(installSyncRoute(null), { registered: false, reason: "NO_WEB_SERVER" });
  assert.deepEqual(installSyncRoute({}), { registered: false, reason: "NO_WEB_SERVER" });

  const registered: string[] = [];
  let disposed = 0;
  const server = {
    register(route: any) {
      registered.push(route.path);
      assert.equal(route.kind, "exact");
      assert.equal(typeof route.handler, "function");
      return () => { disposed++; };
    },
  };
  const ok = installSyncRoute({ webServer: server });
  assert.equal(ok.registered, true);
  assert.deepEqual(registered, [SYNC_LOCAL_PATH, SYNC_PAIR_PATH, SYNC_UNPAIR_PATH, SYNC_EXT_PATH]);
  ok.dispose?.();
  assert.equal(disposed, 4);

  // 第二条注册抛错：第一条的 disposer 被回滚调用
  let calls = 0;
  let rolledBack = 0;
  const flaky = {
    register() {
      calls++;
      if (calls === 2) throw new Error("duplicate path");
      return () => { rolledBack++; };
    },
  };
  const failed = installSyncRoute({ get: (name: string) => (name === "webServer" ? flaky : null) });
  assert.deepEqual(failed, { registered: false, reason: "REGISTER_FAILED" });
  assert.equal(rolledBack, 1);
});
