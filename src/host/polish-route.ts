// polish-route.ts — host 半体：把「AI 润色」收敛成一条本地 HTTP 路由
// 设计约束（DSH 插件标准 §3.3 / §3.7）：
//   只接受 loopback 请求（挡住 DNS rebinding）、校验 Host 与 Origin、限制 body 大小、
//   错误只回固定 code（不泄漏内部 error.message）、响应 no-store、注册即返回 disposer。
// 模型调用统一走宿主已有的 llm 服务（ctx.llm.stream()），插件自身不持有任何凭证；
// 宿主不提供该服务时返回 501，浏览器半体自动降级为本地整理，不影响其它功能。
import type { IncomingMessage, ServerResponse } from "node:http";
import { buildPolishInstruction, extractText, POLISH_MAX_INPUT, POLISH_PATH } from "../core/polish.ts";

export { POLISH_PATH };
export const POLISH_MAX_BODY = 64 * 1024;

export interface RouteInstallResult {
  registered: boolean;
  reason?: string;
  dispose?: () => void;
}

interface Guard {
  status: number;
  code: string;
}

/** 从 Cordis 容器里取服务：新版用 ctx.get(name)，老版/直接挂载用属性访问。 */
export function resolveService(ctx: any, name: string): any {
  if (!ctx) return null;
  try {
    if (typeof ctx.get === "function") {
      const s = ctx.get(name);
      if (s) return s;
    }
  } catch {
    /* 服务不存在时 ctx.get 可能抛错 */
  }
  try {
    if (ctx[name]) return ctx[name];
  } catch {
    /* ignore */
  }
  return null;
}

/** 注册润色路由；宿主没有 webServer 服务时安静跳过（插件其余部分照常工作）。 */
export function installPolishRoute(ctx: any): RouteInstallResult {
  const server = resolveService(ctx, "webServer");
  if (!server || typeof server.register !== "function") {
    return { registered: false, reason: "NO_WEB_SERVER" };
  }
  try {
    const dispose = server.register({ kind: "exact", path: POLISH_PATH, handler: createHandler(ctx) });
    return { registered: true, dispose: typeof dispose === "function" ? dispose : undefined };
  } catch (error) {
    // 路由已存在（重复加载/热重载）不应当阻断插件启动
    return { registered: false, reason: "REGISTER_FAILED" };
  }
}

export function createHandler(ctx: any) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    const guard = checkRequest(req);
    if (guard) return send(res, guard.status, { code: guard.code });

    let payload: any;
    try {
      payload = await readJsonBody(req);
    } catch (error: any) {
      return send(res, error && error.code === "TOO_LARGE" ? 413 : 400, {
        code: error && error.code === "TOO_LARGE" ? "BODY_TOO_LARGE" : "BAD_REQUEST",
      });
    }

    const text = typeof payload?.text === "string" ? payload.text.slice(0, POLISH_MAX_INPUT) : "";
    if (!text.trim()) return send(res, 400, { code: "EMPTY_TEXT" });

    let result: { text: string; via: string } | null = null;
    try {
      result = await completeWithHost(ctx, buildPolishInstruction(text));
    } catch {
      result = null;
    }
    if (!result) return send(res, 501, { code: "LLM_UNAVAILABLE" });
    return send(res, 200, { text: result.text, via: result.via });
  };
}

// ---------- 请求校验 ----------

export function checkRequest(req: IncomingMessage): Guard | null {
  if ((req.method || "").toUpperCase() !== "POST") return { status: 405, code: "METHOD_NOT_ALLOWED" };
  if (!isLoopbackAddress(req.socket?.remoteAddress)) return { status: 403, code: "FORBIDDEN" };
  if (!isLoopbackHostHeader(req.headers?.host)) return { status: 403, code: "FORBIDDEN" };
  if (!isLoopbackOrigin(req.headers?.origin)) return { status: 403, code: "FORBIDDEN" };
  const len = Number(req.headers?.["content-length"] ?? 0);
  if (Number.isFinite(len) && len > POLISH_MAX_BODY) return { status: 413, code: "BODY_TOO_LARGE" };
  return null;
}

export function isLoopbackAddress(addr?: string | null): boolean {
  if (!addr) return false;
  const a = addr.replace(/^::ffff:/i, "");
  return a === "127.0.0.1" || a === "::1" || a.startsWith("127.");
}

export function isLoopbackHostHeader(host?: string | null): boolean {
  if (!host) return false;
  const name = host.replace(/:\d+$/, "").replace(/^\[|\]$/g, "").toLowerCase();
  return name === "localhost" || name === "127.0.0.1" || name === "::1" || name.startsWith("127.");
}

export function isLoopbackOrigin(origin?: string | null): boolean {
  if (!origin) return true; // 同源请求可能不带 Origin
  try {
    const u = new URL(origin);
    return (u.protocol === "http:" || u.protocol === "https:") && isLoopbackHostHeader(u.host);
  } catch {
    return false;
  }
}

async function readJsonBody(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === "string" ? Buffer.from(chunk) : (chunk as Buffer);
    size += buf.length;
    if (size > POLISH_MAX_BODY) {
      const err: any = new Error("BODY_TOO_LARGE");
      err.code = "TOO_LARGE";
      throw err;
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  return JSON.parse(raw);
}

function send(res: ServerResponse, status: number, body: any) {
  try {
    const payload = JSON.stringify(body);
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(payload);
  } catch {
    /* 客户端已断开时忽略 */
  }
}

// ---------- 模型调用 ----------

/**
 * 用宿主已配置的模型完成润色。
 * 宿主 llm 服务的调用形态在不同 DSH 版本间有差异，这里按「complete → stream → chat」
 * 依次尝试，全部不可用时返回 null（调用方回 501，前端降级本地整理）。
 */
export async function completeWithHost(ctx: any, instruction: string): Promise<{ text: string; via: string } | null> {
  const llm = resolveService(ctx, "llm");
  if (!llm) return null;

  for (const name of ["complete", "stream", "chat"] as const) {
    const fn = llm[name];
    if (typeof fn !== "function") continue;
    for (const arg of [{ messages: [{ role: "user", content: instruction }] }, instruction]) {
      try {
        const out = await collect(fn.call(llm, arg));
        const text = extractText(out);
        if (text) return { text, via: `llm.${name}` };
      } catch {
        /* 换下一种调用形态 */
      }
    }
  }
  return null;
}

// 把返回值统一收敛成「字符串或可解析对象」：兼容 Promise、异步迭代器与字符串数组
async function collect(out: any): Promise<any> {
  if (out && typeof out[Symbol.asyncIterator] === "function") {
    let acc = "";
    for await (const chunk of out) {
      if (typeof chunk === "string") acc += chunk;
      else {
        const t = extractText(chunk);
        if (t) acc += t;
      }
    }
    return acc;
  }
  const value = await out;
  if (Array.isArray(value) && value.every((v) => typeof v === "string")) return value.join("");
  return value;
}
