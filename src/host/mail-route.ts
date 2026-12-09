// mail-route.ts — host 半体：用本机 SMTP 把 md + json 备份发到指定邮箱。
// 安全约束与润色路由一致：仅 loopback、校验 Host/Origin、限制 body、错误只回固定 code。
// nodemailer 通过运行时 require 加载，不参与 front-end 打包；未安装时回 501 而不是让插件启动失败。
import type { IncomingMessage, ServerResponse } from "node:http";
import { createRequire } from "node:module";
import { MAIL_MAX_BODY, MAIL_PATH, validateMailPayload } from "../core/mail.ts";
import { isLoopbackAddress, isLoopbackHostHeader, isLoopbackOrigin, resolveService } from "./polish-route.ts";

export { MAIL_PATH };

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
    const dispose = server.register({ kind: "exact", path: MAIL_PATH, handler: createMailHandler() });
    return { registered: true, dispose: typeof dispose === "function" ? dispose : undefined };
  } catch {
    return { registered: false, reason: "REGISTER_FAILED" };
  }
}

export function createMailHandler() {
  return async (req: IncomingMessage, res: ServerResponse) => {
    if ((req.method || "").toUpperCase() !== "POST") return send(res, 405, { code: "METHOD_NOT_ALLOWED" });
    if (!isLoopbackAddress(req.socket?.remoteAddress)) return send(res, 403, { code: "FORBIDDEN" });
    if (!isLoopbackHostHeader(req.headers?.host)) return send(res, 403, { code: "FORBIDDEN" });
    if (!isLoopbackOrigin(req.headers?.origin)) return send(res, 403, { code: "FORBIDDEN" });
    const len = Number(req.headers?.["content-length"] ?? 0);
    if (Number.isFinite(len) && len > MAIL_MAX_BODY) return send(res, 413, { code: "BODY_TOO_LARGE" });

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

    const nodemailer = loadNodemailer();
    if (!nodemailer) return send(res, 501, { code: "MAIL_UNAVAILABLE" });

    const { smtp, to, subject, text, attachments } = checked.value;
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
        to,
        subject,
        text,
        attachments: attachments.map((file) => ({ filename: file.filename, content: file.content, encoding: "base64" })),
      });
      return send(res, 200, { ok: true });
    } catch {
      return send(res, 502, { code: "SEND_FAILED" });
    }
  };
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
