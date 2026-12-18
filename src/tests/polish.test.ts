// polish.test.ts — 润色纯逻辑 + host 路由的请求校验（不依赖真实网络）
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPolishInstruction, extractText, polishLocally } from "../core/polish.ts";
import {
  checkRequest, isLoopbackAddress, isLoopbackHostHeader, isLoopbackOrigin, installPolishRoute,
} from "../host/polish-route.ts";

test("buildPolishInstruction：保留占位符与「只出正文」约束", () => {
  const text = buildPolishInstruction("帮我总结【内容】");
  assert.ok(text.includes("帮我总结【内容】"));
  assert.ok(text.includes("只输出润色后的提示词正文"));
  assert.ok(text.includes("保留 {{}} 占位符"));
  assert.ok(text.includes("统一改写为 {{}} 形式"), "旧【】占位符改写为 {{}}");
});

test("extractText：兼容字符串 / text / content / choices 形态", () => {
  assert.equal(extractText("  a "), "a");
  assert.equal(extractText({ text: "b" }), "b");
  assert.equal(extractText({ content: "c" }), "c");
  assert.equal(extractText({ choices: [{ message: { content: "d" } }] }), "d");
  assert.equal(extractText({}), null);
  assert.equal(extractText(null), null);
});

test("polishLocally：套用标准提示词模板，空输入返回模板骨架", () => {
  const r = polishLocally("  帮我   写总结 ");
  assert.equal(r.via, "local");
  for (const field of ["{{角色}}：", "{{背景/上下文}}：", "{{任务目标}}：", "{{输入内容}}：", "{{约束要求}}：", "{{输出格式}}：", "{{验收标准}}：", "{{参考示例}}（可选）"]) {
    assert.ok(r.text.includes(field), "缺字段 " + field);
  }
  assert.ok(r.text.includes("帮我   写总结"), "原文完整进入 {{输入内容}}");
  assert.ok(polishLocally("   ").text.includes("{{输入内容}}："));
});

test("请求校验：只放行 loopback 的 POST", () => {
  const base = { method: "POST", socket: { remoteAddress: "127.0.0.1" }, headers: { host: "127.0.0.1:3080" } };
  assert.equal(checkRequest(base as any), null, "本机 POST 放行");
  assert.equal(checkRequest({ ...base, method: "GET" } as any).code, "METHOD_NOT_ALLOWED");
  assert.equal(checkRequest({ ...base, socket: { remoteAddress: "10.0.0.2" } } as any).code, "FORBIDDEN");
  assert.equal(checkRequest({ ...base, headers: { host: "evil.example.com" } } as any).code, "FORBIDDEN");
  assert.equal(checkRequest({ ...base, headers: { host: "127.0.0.1", origin: "https://evil.example.com" } } as any).code, "FORBIDDEN");
  assert.equal(checkRequest({ ...base, headers: { host: "127.0.0.1", "content-length": "999999" } } as any).code, "BODY_TOO_LARGE");
});

test("loopback 判定：IPv6 映射地址与畸形 Origin", () => {
  assert.equal(isLoopbackAddress("::ffff:127.0.0.1"), true);
  assert.equal(isLoopbackAddress("::1"), true);
  assert.equal(isLoopbackAddress("192.168.1.2"), false);
  assert.equal(isLoopbackHostHeader("localhost:3080"), true);
  assert.equal(isLoopbackHostHeader("[::1]:3080"), true);
  assert.equal(isLoopbackHostHeader("example.com"), false);
  assert.equal(isLoopbackOrigin(undefined), true, "同源请求可不带 Origin");
  assert.equal(isLoopbackOrigin("http://localhost:3080"), true);
  assert.equal(isLoopbackOrigin("not a url"), false);
});

test("installPolishRoute：宿主没有 webServer 时安静跳过", () => {
  assert.deepEqual(installPolishRoute({}).registered, false);
  assert.equal(installPolishRoute({}).reason, "NO_WEB_SERVER");
});

test("host apply：注册成功时把 disposer 交给 ctx.effect，卸载即释放路由", async () => {
  let disposed = false;
  const effects: any[] = [];
  const ctx = {
    webServer: {
      register(route: any) {
        assert.equal(route.kind, "exact");
        assert.equal(route.path, "/promptbox/api/polish");
        assert.equal(typeof route.handler, "function");
        return () => { disposed = true; };
      },
    },
    effect(fn: () => () => void) { effects.push(fn()); },
  };
  const { apply, name } = await import("../host/index.ts");
  assert.equal(name, "dsh-promptbox");
  const result = apply(ctx);
  assert.equal(result.polishRoute, true);
  assert.equal(effects.length, 3, "三条路由的 disposer 都交给 ctx.effect");
  effects.forEach((fn) => fn());
  assert.equal(disposed, true);
});

test("host apply：宿主没有 webServer 时安静降级", async () => {
  const { apply } = await import("../host/index.ts");
  const result = apply({});
  assert.equal(result.polishRoute, false);
  assert.equal(result.reason, "NO_WEB_SERVER");
});

test("installPolishRoute：重复注册抛错时不外溢", () => {
  const ctx = { webServer: { register() { throw new Error("duplicate"); } }, get: () => null };
  const r = installPolishRoute(ctx);
  assert.equal(r.registered, false);
  assert.equal(r.reason, "REGISTER_FAILED");
});
