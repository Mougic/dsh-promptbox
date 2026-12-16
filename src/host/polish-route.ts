// polish-route.ts — host 半体：把「AI 润色」收敛成一条本地 HTTP 路由
// 设计约束（DSH 插件标准 §3.3 / §3.7）：
//   只接受 loopback 请求（挡住 DNS rebinding）、校验 Host 与 Origin、限制 body 大小、
//   错误只回固定 code（不泄漏内部 error.message）、响应 no-store、注册即返回 disposer。
// 模型调用统一走宿主已有的 llm 服务（ctx.llm.stream()），插件自身不持有任何凭证；
// 宿主不提供该服务时返回 501，浏览器半体自动降级为本地整理，不影响其它功能。
import type { IncomingMessage, ServerResponse } from "node:http";
import { buildPolishInstruction, extractText, POLISH_MAX_INPUT, POLISH_PATH } from "../core/polish.ts";
import { guardRequest, readJsonBody, sendBodyError, sendJson, type Guard } from "./http-guard.ts";

export { POLISH_PATH };
export { isLoopbackAddress, isLoopbackHostHeader, isLoopbackOrigin } from "./http-guard.ts";
export const POLISH_MAX_BODY = 64 * 1024;

export interface RouteInstallResult {
  registered: boolean;
  reason?: string;
  dispose?: () => void;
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
    if (guard) return sendJson(res, guard.status, { code: guard.code });

    let payload: any;
    try {
      payload = await readJsonBody(req, POLISH_MAX_BODY);
    } catch (error: any) {
      return sendBodyError(res, error);
    }

    const text = typeof payload?.text === "string" ? payload.text.slice(0, POLISH_MAX_INPUT) : "";
    if (!text.trim()) return sendJson(res, 400, { code: "EMPTY_TEXT" });

    let result: { text: string; via: string } | null = null;
    try {
      result = await completeWithHost(ctx, buildPolishInstruction(text, payload?.locale === "en" ? "en" : "zh"));
    } catch {
      result = null;
    }
    if (!result) return sendJson(res, 501, { code: "LLM_UNAVAILABLE" });
    return sendJson(res, 200, { text: result.text, via: result.via });
  };
}

// ---------- 请求校验 ----------

/** 润色路由的请求闸门（POST + 64KB 上限），供单测直接调用 */
export function checkRequest(req: IncomingMessage): Guard | null {
  return guardRequest(req, "POST", POLISH_MAX_BODY);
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
