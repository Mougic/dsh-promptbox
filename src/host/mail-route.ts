// mail-route.ts — host 半体：SMTP 配置与发件。
// 授权码保存在 ~/.dsh/promptbox-mail.json（0600，仅本机），浏览器只拿到「是否已配置」与账号信息。
// 安全约束与润色路由一致：仅 loopback、校验 Host/Origin、限制 body、错误只回固定 code。
import type { IncomingMessage, ServerResponse } from "node:http";
import { createRequire } from "node:module";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import {
  MAIL_CONFIG_PATH, MAIL_MAX_BODY, MAIL_PATH,
  validateMailConfig, validateMailPayload, type MailConfig,
} from "../core/mail.ts";
import { isLoopbackAddress, isLoopbackHostHeader, isLoopbackOrigin, resolveService } from "./polish-route.ts";

export { MAIL_PATH, MAIL_CONFIG_PATH };

export interface MailRouteInstallResult {
  registered: boolean;
  reason?: string;
  dispose?: () => void;
}

export function installMailRoute(ctx: any): MailRouteInstallResult {
  const server = resolveService(ctx, "webServer");
  if (!server || typeof server.register !== "function") {
    return { registered: false, reason: "NO_WEB_SERVER" };
  }
  try {
    const disposeMail = server.register({ kind: "exact", path: MAIL_PATH, handler: createMailHandler() });
    const disposeConfig = server.register({ kind: "exact", path: MAIL_CONFIG_PATH, handler: createConfigHandler() });
    return {
      registered: true,
      dispose: () => {
        if (typeof disposeMail === "function") disposeMail();
        if (typeof disposeConfig === "function") disposeConfig();
      },
    };
  } catch {
    return { registered: false, reason: "REGISTER_FAILED" };
  }
}

// ---------- 发件 ----------

export function createMailHandler() {
  return async (req: IncomingMessage, res: ServerResponse) => {
    const guard = guardRequest(req, "POST");
    if (guard) return send(res, guard.status, { code: guard.code });

    let raw: any;
    try {
      raw = await readBody(req);
    } catch (error: any) {
      return send(res, error && error.code === "TOO_LARGE" ? 413 : 400, {
        code: error && error.code === "TOO_LARGE" ? "BODY_TOO_LARGE" : "BAD_REQUEST",
      });
    }

    const checked = validateMailPayload(raw);
    if (!checked.ok) return send(res, 400, { code: checked.code });

    const payload = checked.value;
    let smtp = payload.smtp;
    if (payload.useSaved) {
      const saved = await readConfig();
      if (!saved) return send(res, 409, { code: "NO_SAVED_CONFIG" });
      smtp = saved.smtp;
    }
    if (!smtp) return send(res, 400, { code: "BAD_SMTP" });

    const nodemailer = loadNodemailer();
    if (!nodemailer) return send(res, 501, { code: "MAIL_UNAVAILABLE" });

    try {
      const transport = nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.secure,
        auth: { user: smtp.user, pass: smtp.pass },
        connectionTimeout: 15000,
        greetingTimeout: 15000,
        socketTimeout: 30000,
      });
      await transport.sendMail({
        from: smtp.user,
        to: payload.to,
        subject: payload.subject,
        text: payload.text,
        attachments: payload.attachments.map((file) => ({ filename: file.filename, content: file.content, encoding: "base64" })),
      });
      return send(res, 200, { ok: true });
    } catch {
      return send(res, 502, { code: "SEND_FAILED" });
    }
  };
}

// ---------- 配置 ----------

export function createConfigHandler() {
  return async (req: IncomingMessage, res: ServerResponse) => {
    const method = (req.method || "").toUpperCase();
    const guard = guardRequest(req, method === "GET" ? "GET" : "POST");
    if (guard) return send(res, guard.status, { code: guard.code });

    if (method === "GET") {
      const saved = await readConfig();
      if (!saved) return send(res, 200, { configured: false });
      return send(res, 200, {
        configured: true,
        to: saved.to || "",
        host: saved.smtp.host,
        port: saved.smtp.port,
        secure: saved.smtp.secure,
        user: saved.smtp.user,
      });
    }

    let raw: any;
    try {
      raw = await readBody(req);
    } catch (error: any) {
      return send(res, error && error.code === "TOO_LARGE" ? 413 : 400, {
        code: error && error.code === "TOO_LARGE" ? "BODY_TOO_LARGE" : "BAD_REQUEST",
      });
    }
    const checked = validateMailConfig(raw);
    if (!checked.ok) return send(res, 400, { code: checked.code });
    const ok = await writeConfig(checked.value);
    return ok ? send(res, 200, { ok: true }) : send(res, 500, { code: "CONFIG_WRITE_FAILED" });
  };
}

function configPath(): string {
  return path.join(homedir(), ".dsh", "promptbox-mail.json");
}

async function readConfig(): Promise<MailConfig | null> {
  try {
    const text = await readFile(configPath(), "utf8");
    const parsed = JSON.parse(text);
    const checked = validateMailConfig(parsed);
    return checked.ok ? checked.value : null;
  } catch {
    return null;
  }
}

async function writeConfig(config: MailConfig): Promise<boolean> {
  try {
    const file = configPath();
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(config, null, 2), { encoding: "utf8", mode: 0o600 });
    await chmod(file, 0o600).catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}

// ---------- 公共 ----------

interface Guard { status: number; code: string }

function guardRequest(req: IncomingMessage, method: "GET" | "POST"): Guard | null {
  if ((req.method || "").toUpperCase() !== method) return { status: 405, code: "METHOD_NOT_ALLOWED" };
  if (!isLoopbackAddress(req.socket?.remoteAddress)) return { status: 403, code: "FORBIDDEN" };
  if (!isLoopbackHostHeader(req.headers?.host)) return { status: 403, code: "FORBIDDEN" };
  if (!isLoopbackOrigin(req.headers?.origin)) return { status: 403, code: "FORBIDDEN" };
  const len = Number(req.headers?.["content-length"] ?? 0);
  if (Number.isFinite(len) && len > MAIL_MAX_BODY) return { status: 413, code: "BODY_TOO_LARGE" };
  return null;
}

function loadNodemailer(): any {
  try {
    const require = createRequire(import.meta.url);
    return require("nodemailer");
  } catch {
    return null;
  }
}

async function readBody(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === "string" ? Buffer.from(chunk) : (chunk as Buffer);
    size += buf.length;
    if (size > MAIL_MAX_BODY) {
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
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify(body));
  } catch {
    /* 客户端断开时忽略 */
  }
}
