// mail-route.ts — host 半体：SMTP 配置与发件。
// 授权码保存在 ~/.dsh/promptbox-mail.json（0600，仅本机），浏览器只拿到「是否已配置」与账号信息。
// 安全约束与润色路由一致：仅 loopback、校验 Host/Origin、限制 body、错误只回固定 code。
import type { IncomingMessage, ServerResponse } from "node:http";
import { createRequire } from "node:module";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import {
  MAIL_CONFIG_PATH, MAIL_HEALTH_PATH, MAIL_HOST_TIMEOUT_MS, MAIL_MAX_BODY, MAIL_PATH,
  classifyMailError, validateMailConfig, validateMailPayload, type MailConfig,
} from "../core/mail.ts";
import { guardRequest, readJsonBody, sendBodyError, sendJson } from "./http-guard.ts";
import { resolveService } from "./polish-route.ts";

export { MAIL_PATH, MAIL_CONFIG_PATH, MAIL_HEALTH_PATH };

export interface MailRouteInstallResult {
  registered: boolean;
  reason?: string;
  dispose?: () => void;
}

/**
 * 可注入依赖（B7 假 SMTP 补测）：生产默认走 nodemailer + ~/.dsh 配置文件；
 * 测试注入假 transporter 工厂与内存配置存储，覆盖发送/验证/配置主路径，
 * 不触真实 SMTP、不读用户配置。注入面只限本模块内部，不进 HTTP 协议。
 */
export interface MailRouteDeps {
  /** 返回 nodemailer 兼容对象（createTransport）或 null 表示组件不可用 */
  loadMailer?: () => any | null;
  readConfig?: () => Promise<MailConfig | null>;
  writeConfig?: (config: MailConfig) => Promise<boolean>;
  /** verify/sendMail 总超时（测试可缩短） */
  timeoutMs?: number;
}

function resolveDeps(deps: MailRouteDeps = {}): Required<MailRouteDeps> {
  return {
    loadMailer: deps.loadMailer || loadNodemailer,
    readConfig: deps.readConfig || (() => readConfigFile()),
    writeConfig: deps.writeConfig || ((config) => writeConfigFile(config)),
    timeoutMs: deps.timeoutMs ?? MAIL_HOST_TIMEOUT_MS,
  };
}

export function installMailRoute(ctx: any, deps: MailRouteDeps = {}): MailRouteInstallResult {
  const server = resolveService(ctx, "webServer");
  if (!server || typeof server.register !== "function") {
    return { registered: false, reason: "NO_WEB_SERVER" };
  }
  const disposers: (() => void)[] = [];
  try {
    for (const route of [
      { path: MAIL_PATH, handler: createMailHandler(deps) },
      { path: MAIL_CONFIG_PATH, handler: createConfigHandler(deps) },
      { path: MAIL_HEALTH_PATH, handler: createHealthHandler(deps) },
    ]) {
      const dispose = server.register({ kind: "exact", path: route.path, handler: route.handler });
      if (typeof dispose === "function") disposers.push(dispose);
    }
    return {
      registered: true,
      dispose: () => {
        for (const dispose of disposers.splice(0)) {
          try { dispose(); } catch { /* 释放失败不影响卸载 */ }
        }
      },
    };
  } catch {
    // 部分注册成功后失败：回滚已注册的，避免留半套路由且重试时撞重复路径
    for (const dispose of disposers.splice(0)) {
      try { dispose(); } catch { /* 同上 */ }
    }
    return { registered: false, reason: "REGISTER_FAILED" };
  }
}

/** 健康检查：路由通不通、邮件组件（nodemailer）能不能加载，guard 与其它路由同口径 */
export function createHealthHandler(deps: MailRouteDeps = {}) {
  const resolved = resolveDeps(deps);
  return async (req: IncomingMessage, res: ServerResponse) => {
    const guard = guardRequest(req, "GET", MAIL_MAX_BODY);
    if (guard) return sendJson(res, guard.status, { code: guard.code });
    return sendJson(res, 200, { ok: true, mailAvailable: resolved.loadMailer() !== null });
  };
}

export function mailAvailable(deps: MailRouteDeps = {}): boolean {
  return resolveDeps(deps).loadMailer() !== null;
}

// ---------- 发件 ----------

/** 给 verify/sendMail 加总超时：超时抛固定 code，调用方回 JSON 分类，绝不挂死/断连 */
export function withMailTimeout<T>(work: Promise<T>, ms: number = MAIL_HOST_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const err: any = new Error("MAIL_TIMEOUT");
      err.code = "MAIL_TIMEOUT";
      reject(err);
    }, ms);
  });
  return Promise.race([work, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

export function createMailHandler(deps: MailRouteDeps = {}) {
  const resolved = resolveDeps(deps);
  return async (req: IncomingMessage, res: ServerResponse) => {
    try {
      return await handleMail(req, res, resolved);
    } catch {
      // 任何未预期异常都回 JSON 分类，不让连接挂死或被宿主直接断开
      return sendJson(res, 500, { code: "SEND_FAILED" });
    }
  };
}

async function handleMail(req: IncomingMessage, res: ServerResponse, deps: Required<MailRouteDeps>) {
  const guard = guardRequest(req, "POST", MAIL_MAX_BODY);
  if (guard) return sendJson(res, guard.status, { code: guard.code });

  let raw: any;
  try {
    raw = await readJsonBody(req, MAIL_MAX_BODY);
  } catch (error: any) {
    return sendBodyError(res, error);
  }

  const checked = validateMailPayload(raw);
  if (!checked.ok) return sendJson(res, 400, { code: checked.code });

  const payload = checked.value;
  let smtp = payload.smtp;
  if (payload.useSaved) {
    const saved = await deps.readConfig();
    if (!saved) return sendJson(res, 409, { code: "NO_SAVED_CONFIG" });
    smtp = saved.smtp;
  }
  if (!smtp) return sendJson(res, 400, { code: "BAD_SMTP" });

  const nodemailer = deps.loadMailer();
  if (!nodemailer) return sendJson(res, 501, { code: "MAIL_UNAVAILABLE" });

  let transport: any;
  try {
    transport = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: { user: smtp.user, pass: smtp.pass },
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 30000,
    });
    // 发送测试先 verify：只验连接/登录，不发信。verify/sendMail 都套总超时：
    // SMTP 服务器不回话时也要在 MAIL_HOST_TIMEOUT_MS 内回 JSON 分类。
    if (payload.verifyOnly) {
      await withMailTimeout(transport.verify(), deps.timeoutMs);
      return sendJson(res, 200, { ok: true, verified: true });
    }
    await withMailTimeout(transport.sendMail({
      from: smtp.user,
      to: payload.to,
      subject: payload.subject,
      text: payload.text,
      attachments: payload.attachments.map((file) => ({ filename: file.filename, content: file.content, encoding: "base64" })),
    }), deps.timeoutMs);
    return sendJson(res, 200, { ok: true });
  } catch (error) {
    // 只回固定分类 code，绝不回传授权码或原始错误全文
    return sendJson(res, 502, { code: classifyMailError(error) });
  } finally {
    try { transport?.close?.(); } catch { /* 关闭失败不影响响应 */ }
  }
}

// ---------- 配置 ----------

export function createConfigHandler(deps: MailRouteDeps = {}) {
  const resolved = resolveDeps(deps);
  return async (req: IncomingMessage, res: ServerResponse) => {
    const method = (req.method || "").toUpperCase();
    const guard = guardRequest(req, method === "GET" ? "GET" : "POST", MAIL_MAX_BODY);
    if (guard) return sendJson(res, guard.status, { code: guard.code });

    if (method === "GET") {
      const saved = await resolved.readConfig();
      if (!saved) return sendJson(res, 200, { configured: false });
      return sendJson(res, 200, {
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
      raw = await readJsonBody(req, MAIL_MAX_BODY);
    } catch (error: any) {
      return sendBodyError(res, error);
    }
    const checked = validateMailConfig(raw);
    if (!checked.ok) return sendJson(res, 400, { code: checked.code });
    const ok = await resolved.writeConfig(checked.value);
    return ok ? sendJson(res, 200, { ok: true }) : sendJson(res, 500, { code: "CONFIG_WRITE_FAILED" });
  };
}

export function mailConfigPath(): string {
  return path.join(homedir(), ".dsh", "promptbox-mail.json");
}

export async function readConfigFile(file: string = mailConfigPath()): Promise<MailConfig | null> {
  try {
    const text = await readFile(file, "utf8");
    const parsed = JSON.parse(text);
    const checked = validateMailConfig(parsed);
    return checked.ok ? checked.value : null;
  } catch {
    return null;
  }
}

export async function writeConfigFile(config: MailConfig, file: string = mailConfigPath()): Promise<boolean> {
  try {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(config, null, 2), { encoding: "utf8", mode: 0o600 });
    await chmod(file, 0o600).catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}

// ---------- 公共 ----------

let nodemailerCache: any;
let nodemailerTried = false;

function loadNodemailer(): any {
  if (nodemailerTried) return nodemailerCache;
  nodemailerTried = true;
  try {
    const require = createRequire(import.meta.url);
    nodemailerCache = require("nodemailer");
  } catch {
    nodemailerCache = null;
  }
  return nodemailerCache;
}
