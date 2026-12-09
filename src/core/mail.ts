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

function readSmtp(raw: any): SmtpSettings | null {
  const smtp = raw || {};
  const host = typeof smtp.host === "string" ? smtp.host.trim() : "";
  const port = Number(smtp.port);
  const user = typeof smtp.user === "string" ? smtp.user.trim() : "";
  const pass = typeof smtp.pass === "string" ? smtp.pass : "";
  if (!host || host.length > 255) return null;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  if (!user || user.length > 320) return null;
  if (!pass) return null;
  return { host, port, secure: Boolean(smtp.secure), user, pass };
}

/** host 侧入口校验：只返回固定错误 code，避免把内部信息透给浏览器。 */
export function validateMailPayload(raw: any): MailValidation {
  if (!raw || typeof raw !== "object") return { ok: false, code: "BAD_REQUEST" };
  if (!isEmail(raw.to)) return { ok: false, code: "BAD_RECIPIENT" };

  const useSaved = raw.useSaved === true;
  const smtp = readSmtp(raw.smtp) ?? undefined;
  if (!useSaved && !smtp) return { ok: false, code: "BAD_SMTP" };

  const subject = typeof raw.subject === "string" ? raw.subject.slice(0, 200) : "";
  const text = typeof raw.text === "string" ? raw.text.slice(0, 20000) : "";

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
      smtp,
      useSaved,
    },
  };
}

export type ConfigValidation =
  | { ok: true; value: MailConfig }
  | { ok: false; code: string };

export function validateMailConfig(raw: any): ConfigValidation {
  if (!raw || typeof raw !== "object") return { ok: false, code: "BAD_REQUEST" };
  const smtp = readSmtp(raw.smtp);
  if (!smtp) return { ok: false, code: "BAD_SMTP" };
  const to = raw.to === undefined ? undefined : String(raw.to).trim();
  if (to && !isEmail(to)) return { ok: false, code: "BAD_RECIPIENT" };
  return { ok: true, value: { to: to || undefined, smtp } };
}
