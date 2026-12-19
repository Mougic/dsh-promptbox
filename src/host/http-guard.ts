// http-guard.ts — 本地路由共用的安全闸门与 JSON 响应。
// 润色 / 发件 / SMTP 配置三条路由同一口径：仅 loopback、校验 Host 与 Origin、
// 限制 body 大小、错误只回固定 code（不泄漏内部 error.message）、响应 no-store。
import type { IncomingMessage, ServerResponse } from "node:http";

export interface Guard { status: number; code: string }

export function guardRequest(req: IncomingMessage, method: "GET" | "POST", maxBody: number): Guard | null {
  if ((req.method || "").toUpperCase() !== method) return { status: 405, code: "METHOD_NOT_ALLOWED" };
  if (!isLoopbackAddress(req.socket?.remoteAddress)) return { status: 403, code: "FORBIDDEN" };
  if (!isLoopbackHostHeader(req.headers?.host)) return { status: 403, code: "FORBIDDEN" };
  if (!isLoopbackOrigin(req.headers?.origin)) return { status: 403, code: "FORBIDDEN" };
  const len = Number(req.headers?.["content-length"] ?? 0);
  if (Number.isFinite(len) && len > maxBody) return { status: 413, code: "BODY_TOO_LARGE" };
  return null;
}

/** 严格 127.0.0.0/8：四段十进制数字、无前导零、每段 0-255（拒 127.evil.com 前缀绕过） */
export function isLoopbackIpv4(name: string): boolean {
  const parts = name.split(".");
  if (parts.length !== 4 || parts[0] !== "127") return false;
  return parts.every((part) =>
    /^(0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255);
}

export function isLoopbackAddress(addr?: string | null): boolean {
  if (!addr) return false;
  const a = addr.replace(/^::ffff:/i, "").toLowerCase();
  return a === "::1" || isLoopbackIpv4(a);
}

export function isLoopbackHostHeader(host?: string | null): boolean {
  if (!host || /\s/.test(host)) return false;
  let name = host.toLowerCase();
  if (name.startsWith("[")) {
    const close = name.indexOf("]");
    if (close < 0) return false;
    const rest = name.slice(close + 1);
    if (rest !== "" && !/^:\d{1,5}$/.test(rest)) return false;
    name = name.slice(1, close);
    return name === "::1";
  }
  const portMatch = /^(.*):(\d{1,5})$/.exec(name);
  if (portMatch) name = portMatch[1];
  else if (name.includes(":")) return name === "::1";
  return name === "localhost" || isLoopbackIpv4(name);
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

/** 读取 JSON body；超过 maxBody 抛出 code=TOO_LARGE（调用方用 sendBodyError 回 413） */
export async function readJsonBody(req: IncomingMessage, maxBody: number): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === "string" ? Buffer.from(chunk) : (chunk as Buffer);
    size += buf.length;
    if (size > maxBody) {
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

export function sendJson(res: ServerResponse, status: number, body: any): void {
  try {
    if ((res as any).writableEnded || (res as any).headersSent) return;
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify(body));
  } catch {
    /* 客户端断开时忽略 */
  }
}

/** body 读取失败的统一响应（413 / 400，细节不外泄） */
export function sendBodyError(res: ServerResponse, error: any): void {
  const tooLarge = error && error.code === "TOO_LARGE";
  sendJson(res, tooLarge ? 413 : 400, { code: tooLarge ? "BODY_TOO_LARGE" : "BAD_REQUEST" });
}
