// mail.ts — 「发送邮箱」共用契约：浏览器只负责收集参数，发件由 host 侧 SMTP 完成。
// 邮箱与 SMTP 凭证只保存在本机（localStorage 可选记住），不进入任何导出文件。

export const MAIL_PATH = "/promptbox/mail";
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
  smtp: SmtpSettings;
}

export type MailValidation =
  | { ok: true; value: MailPayload }
  | { ok: false; code: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isEmail(value: unknown): value is string {
  return typeof value === "string" && value.length <= 254 && EMAIL_RE.test(value.trim());
}

/** host 侧入口校验：只返回固定错误 code，避免把内部信息透给浏览器。 */
export function validateMailPayload(raw: any): MailValidation {
  if (!raw || typeof raw !== "object") return { ok: false, code: "BAD_REQUEST" };
  if (!isEmail(raw.to)) return { ok: false, code: "BAD_RECIPIENT" };

  const subject = typeof raw.subject === "string" ? raw.subject.slice(0, 200) : "";
  const text = typeof raw.text === "string" ? raw.text.slice(0, 20000) : "";
  const smtp = raw.smtp || {};
  const host = typeof smtp.host === "string" ? smtp.host.trim() : "";
  const port = Number(smtp.port);
  const user = typeof smtp.user === "string" ? smtp.user.trim() : "";
  const pass = typeof smtp.pass === "string" ? smtp.pass : "";
  if (!host || host.length > 255) return { ok: false, code: "BAD_SMTP_HOST" };
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { ok: false, code: "BAD_SMTP_PORT" };
  if (!user || user.length > 320) return { ok: false, code: "BAD_SMTP_USER" };
  if (!pass) return { ok: false, code: "BAD_SMTP_PASS" };

  const list = Array.isArray(raw.attachments) ? raw.attachments : [];
  if (!list.length || list.length > 4) return { ok: false, code: "BAD_ATTACHMENTS" };
  const attachments: MailAttachment[] = [];
  for (const item of list) {
    const filename = typeof item?.filename === "string" ? item.filename.replace(/[\\/:*?"<>|]/g, "_").slice(0, 120) : "";
    const content = typeof item?.content === "string" ? item.content : "";
    if (!filename || !content) return { ok: false, code: "BAD_ATTACHMENTS" };
    if (!/^[A-Za-z0-9+/=\r\n]+$/.test(content)) return { ok: false, code: "BAD_ATTACHMENTS" };
    attachments.push({ filename, content });
  }

  return {
    ok: true,
    value: {
      to: raw.to.trim(),
      subject: subject || "PromptBox 备份",
      text,
      attachments,
      smtp: { host, port, secure: Boolean(smtp.secure), user, pass },
    },
  };
}
