// mail-route.test.ts — B7 假 SMTP 注入补测：发送/验证/配置/健康主路径全覆盖。
// 不触真实 SMTP、不读用户配置：transporter 与配置存储全部注入假实现。
// INV-82 mail-route 假 SMTP 覆盖。
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import {
  createConfigHandler, createHealthHandler, createMailHandler, installMailRoute,
  mailAvailable, readConfigFile, withMailTimeout, writeConfigFile,
} from "../host/mail-route.ts";

const SMTP = { host: "smtp.example.com", port: 465, secure: true, user: "me@example.com", pass: "fake-pass" };

function fakeReq(method: string, body?: unknown, headers: Record<string, string> = {}) {
  const raw = body === undefined ? "" : typeof body === "string" ? body : JSON.stringify(body);
  const req: any = Readable.from(raw ? [Buffer.from(raw)] : []);
  req.method = method;
  req.headers = { host: "127.0.0.1:3080", "content-length": String(Buffer.byteLength(raw)), ...headers };
  req.socket = { remoteAddress: "127.0.0.1" };
  return req;
}

function fakeRes() {
  const res: any = {
    statusCode: 0, headers: {} as Record<string, string>, body: "", writableEnded: false, headersSent: false,
    setHeader(k: string, v: string) { this.headers[k] = v; },
    end(chunk?: string) { this.body = chunk || ""; this.writableEnded = true; },
  };
  return res;
}

async function call(handler: any, req: any) {
  const res = fakeRes();
  await handler(req, res);
  return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null, headers: res.headers };
}

/** 假 SMTP：记录 createTransport 参数与 sendMail 内容，可注入失败 */
function fakeMailer(behavior: { verifyError?: any; sendError?: any; hang?: boolean } = {}) {
  const calls: any = { transports: [], sent: [], verified: 0, closed: 0 };
  const mailer = {
    createTransport(opts: any) {
      calls.transports.push(opts);
      return {
        async verify() {
          calls.verified += 1;
          if (behavior.hang) return new Promise(() => {});
          if (behavior.verifyError) throw behavior.verifyError;
        },
        async sendMail(msg: any) {
          calls.sent.push(msg);
          if (behavior.hang) return new Promise(() => {});
          if (behavior.sendError) throw behavior.sendError;
          return { messageId: "fake-1" };
        },
        close() { calls.closed += 1; },
      };
    },
  };
  return { mailer, calls };
}

const sendPayload = {
  to: "me@example.com", subject: "备份", text: "正文",
  attachments: [{ filename: "promptbox.md", content: Buffer.from("# hi").toString("base64") }],
  smtp: SMTP,
};

test("INV-82 健康检查：组件可用/不可用与 guard", async () => {
  const ok = await call(createHealthHandler({ loadMailer: () => fakeMailer().mailer }), fakeReq("GET"));
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.json, { ok: true, mailAvailable: true });
  const no = await call(createHealthHandler({ loadMailer: () => null }), fakeReq("GET"));
  assert.equal(no.json.mailAvailable, false);
  assert.equal(mailAvailable({ loadMailer: () => null }), false);
  const bad = await call(createHealthHandler({ loadMailer: () => null }), fakeReq("POST"));
  assert.equal(bad.status, 405);
});

test("INV-82 发送成功：假 SMTP 收到附件与账号，响应不含授权码", async () => {
  const { mailer, calls } = fakeMailer();
  const out = await call(createMailHandler({ loadMailer: () => mailer }), fakeReq("POST", sendPayload));
  assert.equal(out.status, 200);
  assert.deepEqual(out.json, { ok: true });
  assert.equal(calls.transports[0].host, SMTP.host);
  assert.equal(calls.transports[0].auth.user, SMTP.user);
  assert.equal(calls.sent[0].to, "me@example.com");
  assert.equal(calls.sent[0].attachments[0].filename, "promptbox.md");
  assert.equal(calls.sent[0].attachments[0].encoding, "base64");
  assert.equal(calls.closed, 1, "transport 必关闭");
  assert.ok(!JSON.stringify(out.json).includes(SMTP.pass));
});

test("INV-82 verifyOnly 只验连接不发信", async () => {
  const { mailer, calls } = fakeMailer();
  const out = await call(
    createMailHandler({ loadMailer: () => mailer }),
    fakeReq("POST", { verifyOnly: true, smtp: SMTP }),
  );
  assert.equal(out.status, 200);
  assert.deepEqual(out.json, { ok: true, verified: true });
  assert.equal(calls.verified, 1);
  assert.equal(calls.sent.length, 0);
});

test("INV-82 发送失败分类：认证/TLS/连接/拒收只回固定 code", async () => {
  const cases: Array<[any, string]> = [
    [{ code: "EAUTH", responseCode: 535, message: "bad pass fake-pass" }, "MAIL_AUTH_FAILED"],
    [{ code: "ECONNREFUSED" }, "MAIL_CONNECT_FAILED"],
    [{ code: "ETLS", message: "certificate expired" }, "MAIL_TLS_FAILED"],
    [{ responseCode: 550, command: "RCPT TO" }, "MAIL_REJECTED"],
    [new Error("boom fake-pass"), "SEND_FAILED"],
  ];
  for (const [error, code] of cases) {
    const { mailer } = fakeMailer({ sendError: error });
    const out = await call(createMailHandler({ loadMailer: () => mailer }), fakeReq("POST", sendPayload));
    assert.equal(out.status, 502, code);
    assert.equal(out.json.code, code);
    assert.ok(!JSON.stringify(out.json).includes("fake-pass"), "不回传授权码/原始错误");
  }
});

test("INV-82 SMTP 不回话走总超时分类，不挂死", async () => {
  const { mailer } = fakeMailer({ hang: true });
  const out = await call(
    createMailHandler({ loadMailer: () => mailer, timeoutMs: 30 }),
    fakeReq("POST", { verifyOnly: true, smtp: SMTP }),
  );
  assert.equal(out.status, 502);
  assert.equal(out.json.code, "MAIL_TIMEOUT");
  await assert.rejects(withMailTimeout(new Promise(() => {}), 20), /MAIL_TIMEOUT/);
  assert.equal(await withMailTimeout(Promise.resolve(7), 1000), 7);
});

test("INV-82 useSaved：无保存配置 409，有保存配置用保存的 SMTP", async () => {
  const { mailer, calls } = fakeMailer();
  const none = await call(
    createMailHandler({ loadMailer: () => mailer, readConfig: async () => null }),
    fakeReq("POST", { ...sendPayload, smtp: undefined, useSaved: true }),
  );
  assert.equal(none.status, 409);
  assert.equal(none.json.code, "NO_SAVED_CONFIG");
  const saved = await call(
    createMailHandler({
      loadMailer: () => mailer,
      readConfig: async () => ({ to: "me@example.com", smtp: SMTP }),
    }),
    fakeReq("POST", { ...sendPayload, smtp: undefined, useSaved: true }),
  );
  assert.equal(saved.status, 200);
  assert.equal(calls.transports.at(-1).host, SMTP.host);
});

test("INV-82 组件不可用 501、坏 payload 400、坏 JSON 400、guard 403", async () => {
  const unavailable = await call(createMailHandler({ loadMailer: () => null }), fakeReq("POST", sendPayload));
  assert.equal(unavailable.status, 501);
  assert.equal(unavailable.json.code, "MAIL_UNAVAILABLE");
  const badPayload = await call(
    createMailHandler({ loadMailer: () => fakeMailer().mailer }),
    fakeReq("POST", { to: "not-an-email", smtp: SMTP, attachments: [] }),
  );
  assert.equal(badPayload.status, 400);
  const badJson = await call(
    createMailHandler({ loadMailer: () => fakeMailer().mailer }),
    fakeReq("POST", "{not json"),
  );
  assert.equal(badJson.status, 400);
  const foreign = fakeReq("POST", sendPayload, { host: "evil.example.com" });
  const guarded = await call(createMailHandler({ loadMailer: () => fakeMailer().mailer }), foreign);
  assert.equal(guarded.status, 403);
});

test("INV-82 配置读写：保存后 GET 不回授权码，写失败 500", async () => {
  let stored: any = null;
  const handler = createConfigHandler({
    readConfig: async () => stored,
    writeConfig: async (config) => { stored = config; return true; },
  });
  const before = await call(handler, fakeReq("GET"));
  assert.deepEqual(before.json, { configured: false });
  const saved = await call(handler, fakeReq("POST", { to: "me@example.com", smtp: SMTP }));
  assert.equal(saved.status, 200);
  const after = await call(handler, fakeReq("GET"));
  assert.equal(after.json.configured, true);
  assert.equal(after.json.user, SMTP.user);
  assert.ok(!("pass" in after.json) && !JSON.stringify(after.json).includes(SMTP.pass));
  const bad = await call(handler, fakeReq("POST", { smtp: { host: "" } }));
  assert.equal(bad.status, 400);
  const failWrite = createConfigHandler({ writeConfig: async () => false, readConfig: async () => null });
  const failed = await call(failWrite, fakeReq("POST", { smtp: SMTP }));
  assert.equal(failed.status, 500);
  assert.equal(failed.json.code, "CONFIG_WRITE_FAILED");
});

test("INV-82 配置文件落盘 0600 且可读回，损坏文件容错 null", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "pb-mail-"));
  const file = path.join(dir, "sub", "promptbox-mail.json");
  assert.equal(await writeConfigFile({ to: "me@example.com", smtp: SMTP }, file), true);
  const mode = (await stat(file)).mode & 0o777;
  assert.equal(mode, 0o600);
  const read = await readConfigFile(file);
  assert.equal(read?.smtp.host, SMTP.host);
  assert.equal(await readConfigFile(path.join(dir, "missing.json")), null);
  const { writeFile } = await import("node:fs/promises");
  await writeFile(file, "{broken", "utf8");
  assert.equal(await readConfigFile(file), null);
  assert.ok((await readFile(file, "utf8")).includes("broken"));
});

test("INV-82 installMailRoute：注册三路由、dispose 释放、失败回滚", () => {
  const registered: string[] = [];
  let disposed = 0;
  const ctx = {
    get: (name: string) => name === "webServer" ? {
      register(route: any) {
        registered.push(route.path);
        return () => { disposed += 1; };
      },
    } : null,
  };
  const result = installMailRoute(ctx, { loadMailer: () => fakeMailer().mailer });
  assert.equal(result.registered, true);
  assert.equal(registered.length, 3);
  result.dispose?.();
  assert.equal(disposed, 3);

  assert.equal(installMailRoute({}).registered, false);
  let calls = 0;
  const flaky = {
    get: () => ({
      register() {
        calls += 1;
        if (calls === 2) throw new Error("dup");
        return () => { disposed += 1; };
      },
    }),
  };
  const before = disposed;
  assert.equal(installMailRoute(flaky).registered, false);
  assert.equal(disposed, before + 1, "部分注册失败回滚已注册路由");
});
