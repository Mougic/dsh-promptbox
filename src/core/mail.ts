// mail.ts — 「发送邮箱」共用契约：浏览器收集参数，发件与凭证保存都在 host 侧完成。
// 授权码不再写入 localStorage；host 把它存到 ~/.dsh/promptbox-mail.json（仅本机、0600）。

export const MAIL_PATH = "/promptbox/mail";
export const MAIL_CONFIG_PATH = "/promptbox/mail-config";
/** md + json 两份备份的 base64，留出足够余量 */
export const MAIL_MAX_BODY = 8 * 1024 * 1024;

export interface SmtpSettings {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
}

export interface MailAttachment {
  filename: string;
  /** base64（不含 data: 前缀） */
  content: string;
}

export interface MailPayload {
  to: string;
  subject: string;
  text: string;
  attachments: MailAttachment[];
  /** 直接带 SMTP 参数发送 */
  smtp?: SmtpSettings;
  /** 使用 host 已保存的 SMTP 设置（授权码不出宿主） */
  useSaved?: boolean;
  /** 只验证 SMTP 连接/登录（transport.verify），不发信；此时 to/attachments 可省略 */
  verifyOnly?: boolean;
}

export interface MailConfig {
  to?: string;
  smtp: SmtpSettings;
}

export type MailValidation =
  | { ok: true; value: MailPayload }
  | { ok: false; code: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isEmail(value: unknown): value is string {
  return typeof value === "string" && value.length <= 254 && EMAIL_RE.test(value.trim());
}

type SmtpRead = { ok: true; value: SmtpSettings } | { ok: false; code: string };

function readSmtp(raw: any): SmtpRead {
  const smtp = raw || {};
  const host = typeof smtp.host === "string" ? smtp.host.trim() : "";
  const port = Number(smtp.port);
  const user = typeof smtp.user === "string" ? smtp.user.trim() : "";
  // 授权码去空格：用户从邮箱网页复制常带空格分组，移除全部空白字符后再用/存
  const pass = typeof smtp.pass === "string" ? smtp.pass.replace(/\s+/g, "") : "";
  const secure = Boolean(smtp.secure);
  if (!host || host.length > 255) return { ok: false, code: "BAD_SMTP" };
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { ok: false, code: "BAD_SMTP" };
  if (!user || user.length > 320) return { ok: false, code: "BAD_SMTP" };
  if (!pass) return { ok: false, code: "BAD_SMTP" };
  // 端口/SSL 组合：465 为隐式 TLS 必须 secure=true；587 为 STARTTLS 必须 secure=false；其他端口不强制
  if ((port === 465 && !secure) || (port === 587 && secure)) return { ok: false, code: "BAD_TLS_COMBO" };
  return { ok: true, value: { host, port, secure, user, pass } };
}

/** host 侧入口校验：只返回固定错误 code，避免把内部信息透给浏览器。 */
export function validateMailPayload(raw: any): MailValidation {
  if (!raw || typeof raw !== "object") return { ok: false, code: "BAD_REQUEST" };
  const verifyOnly = raw.verifyOnly === true;
  // verifyOnly 只验连接不发信：收件人可省略，但给了就必须合法；附件不校验、不回带
  const to = typeof raw.to === "string" ? raw.to.trim() : "";
  if (to ? !isEmail(to) : !verifyOnly) return { ok: false, code: "BAD_RECIPIENT" };

  const useSaved = raw.useSaved === true;
  // useSaved 时随带的 smtp 不参与发送、不校验（host 改用已保存配置，保存/读取时已校验）
  const read = useSaved ? null : readSmtp(raw.smtp);
  if (read && !read.ok) return { ok: false, code: read.code };
  const smtp = read?.ok ? read.value : undefined;
  if (!useSaved && !smtp) return { ok: false, code: "BAD_SMTP" };

  const subject = typeof raw.subject === "string" ? raw.subject.slice(0, 200) : "";
  const text = typeof raw.text === "string" ? raw.text.slice(0, 20000) : "";

  const attachments: MailAttachment[] = [];
  if (!verifyOnly) {
    const list = Array.isArray(raw.attachments) ? raw.attachments : [];
    if (!list.length || list.length > 4) return { ok: false, code: "BAD_ATTACHMENTS" };
    for (const item of list) {
      const filename = typeof item?.filename === "string" ? item.filename.replace(/[\\/:*?"<>|]/g, "_").slice(0, 120) : "";
      const content = typeof item?.content === "string" ? item.content : "";
      if (!filename || !content) return { ok: false, code: "BAD_ATTACHMENTS" };
      if (!/^[A-Za-z0-9+/=\r\n]+$/.test(content)) return { ok: false, code: "BAD_ATTACHMENTS" };
      attachments.push({ filename, content });
    }
  }

  return {
    ok: true,
    value: {
      to,
      subject: subject || "PromptBox 备份",
      text,
      attachments,
      smtp,
      useSaved,
      verifyOnly,
    },
  };
}

export type ConfigValidation =
  | { ok: true; value: MailConfig }
  | { ok: false; code: string };

export function validateMailConfig(raw: any): ConfigValidation {
  if (!raw || typeof raw !== "object") return { ok: false, code: "BAD_REQUEST" };
  const read = readSmtp(raw.smtp);
  if (!read.ok) return { ok: false, code: read.code };
  const to = raw.to === undefined ? undefined : String(raw.to).trim();
  if (to && !isEmail(to)) return { ok: false, code: "BAD_RECIPIENT" };
  return { ok: true, value: { to: to || undefined, smtp: read.value } };
}

// ---------- 发件错误分类 ----------
const CONNECT_CODES = new Set([
  "ECONNECTION", "ETIMEDOUT", "ESOCKET", "EDNS", "ECONNREFUSED", "ECONNRESET",
  "ENOTFOUND", "EAI_AGAIN", "EPIPE", "EHOSTUNREACH", "ENETUNREACH", "ERR_SOCKET_CONNECTION_TIMEOUT",
]);
const TLS_CODES = new Set([
  "ETLS", "ESTARTTLS", "DEPTH_ZERO_SELF_SIGNED_CERT", "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "CERT_HAS_EXPIRED", "CERT_NOT_YET_VALID", "ERR_TLS_CERT_ALTNAME_INVALID",
]);

/**
 * 把 nodemailer 发件/验证失败归为固定错误 code（纯函数）。
 * 只回分类 code，绝不回传授权码或原始错误全文（message 仅在内部做 TLS 关键词判定）。
 * 判定顺序：认证 → TLS（连接类 code 常包裹证书错误，故先于连接）→ 收件人被拒 → 连接 → 兜底。
 */
export function classifyMailError(err: unknown): string {
  if (!err || typeof err !== "object") return "SEND_FAILED";
  const e = err as Record<string, unknown>;
  const code = typeof e.code === "string" ? e.code.toUpperCase() : "";
  const responseCode = typeof e.responseCode === "number" ? e.responseCode : Number(e.responseCode) || 0;
  const command = typeof e.command === "string" ? e.command.toUpperCase() : "";

  // 认证失败：EAUTH / 535（及 530 需认证、534 机制过弱）/ AUTH 命令被 5xx 拒
  if (code === "EAUTH" || responseCode === 535 || responseCode === 530 || responseCode === 534) {
    return "MAIL_AUTH_FAILED";
  }
  if (command.startsWith("AUTH") && responseCode >= 500) return "MAIL_AUTH_FAILED";

  // TLS/证书失败
  const detail = `${typeof e.message === "string" ? e.message : ""} ${typeof e.response === "string" ? e.response : ""}`.toLowerCase();
  if (
    TLS_CODES.has(code) || code.includes("CERT") || code.startsWith("ERR_SSL") || code.startsWith("ERR_TLS") ||
    /certificate|self[- ]signed|unable to verify|tls|ssl|handshake|starttls/.test(detail)
  ) {
    return "MAIL_TLS_FAILED";
  }

  // 收件人/信封被拒：EENVELOPE / 550 等 / RCPT 命令被 5xx 拒 / rejected 列表非空
  if (
    code === "EENVELOPE" || [550, 551, 552, 553].includes(responseCode) ||
    (command.startsWith("RCPT") && responseCode >= 500) ||
    (Array.isArray(e.rejected) && e.rejected.length > 0)
  ) {
    return "MAIL_REJECTED";
  }

  // 连接类失败
  if (CONNECT_CODES.has(code)) return "MAIL_CONNECT_FAILED";

  // nodemailer 有时把根因包在 cause 里
  if (e.cause && e.cause !== err) {
    const inner = classifyMailError(e.cause);
    if (inner !== "SEND_FAILED") return inner;
  }
  return "SEND_FAILED";
}
