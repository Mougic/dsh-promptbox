// mail.ts — 「发送邮箱」共用契约：浏览器收集参数，发件与凭证保存都在 host 侧完成。
// 授权码不再写入 localStorage；host 把它存到 ~/.dsh/promptbox-mail.json（仅本机、0600）。

export const MAIL_PATH = "/promptbox/mail";
export const MAIL_CONFIG_PATH = "/promptbox/mail-config";
/** 健康检查：GET 返回 { ok: true, mailAvailable }，供客户端探活区分路由故障类别 */
export const MAIL_HEALTH_PATH = "/promptbox/mail/health";

/**
 * 本地路由的候选路径（纯函数）：绝对路径优先；宿主部署在子路径下
 * （如页面在 /dsh/...）时，再拼一个带首段前缀的候选重试。
 * 页面本身就在根路径或已在 /promptbox 下时只返回绝对路径。
 */
export function routeCandidates(path: string, pathname: string): string[] {
  const first = (pathname || "").split("/").filter(Boolean)[0];
  if (!first || path.startsWith(`/${first}/`)) return [path];
  return [path, `/${first}${path}`];
}

/** 探活故障分类：界面据此区分提示，诊断 JSON 里写 category */
export type RouteProbeCategory =
  | "ok"               // 路由通且邮件组件可用
  | "unreachable"      // fetch 抛错且候选路径全失败：路径不可达
  | "not-registered"   // HTTP 404：路由未注册（宿主半体未加载/注册失败，需重启宿主）
  | "guard-blocked"    // HTTP 403：guard 拦截（非 loopback / Origin 不合规）
  | "mail-unavailable" // 路由通但 nodemailer 不可加载：邮件组件未装
  | "http-error";      // 其他 HTTP 状态

/** 客户端发送请求超时（毫秒）：须大于 host 侧总超时，保证先拿到 host 的 JSON 分类回包 */
export const MAIL_CLIENT_SEND_TIMEOUT_MS = 50000;
/** 客户端探活/配置请求超时（毫秒） */
export const MAIL_CLIENT_ROUTE_TIMEOUT_MS = 15000;
/** host 侧 verify/sendMail 总超时（毫秒）：超时回 JSON {code:"MAIL_TIMEOUT"}，不挂死不断连 */
export const MAIL_HOST_TIMEOUT_MS = 40000;

/**
 * 发送流水线阶段：export 生成备份内容 → encode base64 → serialize 请求体 → fetch 发请求。
 * fetch 之前的阶段抛错与通道无关，绝不能误分类为 unreachable
 * （v3.1.0 真机故障：异常卡片让导出抛 TypeError，却提示「通道路径不可达」）。
 */
export type MailSendStage = "export" | "encode" | "serialize" | "fetch";

/**
 * 一次发送/验证尝试的真实失败类别（与探活类别严格分离）。
 * 界面文案只能由本次尝试的 stage/status/code/抛错决定，绝不能借用探活结果：
 * 探活 ok 时 fetch 抛错是 "unreachable"，导出抛错是 "export-failed"，都不是「通道正常」。
 */
export type MailFailureKind =
  | "export-failed"    // fetch 前生成备份/编码/序列化失败：备份内容生成失败
  | "unreachable"      // fetch 本身抛错：本地路由路径不可达
  | "timeout"          // 客户端 AbortController 超时或 host 回 MAIL_TIMEOUT
  | "not-registered"   // HTTP 404
  | "guard-blocked"    // HTTP 403
  | "mail-unavailable" // HTTP 501 / MAIL_UNAVAILABLE
  | "auth"             // SMTP 认证失败
  | "connect"          // SMTP 连接失败
  | "tls"              // SMTP TLS/证书失败（含端口/SSL 组合错误）
  | "rejected"         // SMTP 拒收
  | "no-saved-config"  // useSaved 但宿主无已保存配置
  | "too-large"        // HTTP 413 / BODY_TOO_LARGE
  | "bad-request"      // HTTP 400 参数校验失败
  | "http-error"       // 其他 HTTP 状态
  | "send-failed";     // host 兜底 SEND_FAILED / 未知

export function classifyMailSendFailure(input: {
  threw?: boolean;
  timedOut?: boolean;
  errorName?: string;
  status?: number;
  code?: string;
  stage?: MailSendStage;
}): MailFailureKind {
  // fetch 前阶段（导出/编码/序列化）失败：与通道无关，单独分类
  if (input.stage && input.stage !== "fetch") return "export-failed";
  if (input.timedOut || input.errorName === "TimeoutError" || input.errorName === "AbortError") return "timeout";
  if (input.threw) return "unreachable";
  const code = String(input.code || "").toUpperCase();
  if (code === "MAIL_TIMEOUT") return "timeout";
  // 404=路由未注册；405 且非本插件 JSON code（METHOD_NOT_ALLOWED）=
  // POST 撞宿主静态文件回退，同样是路由未注册，绝不能误报 SMTP/授权码
  if (input.status === 404) return "not-registered";
  if (input.status === 405 && code !== "METHOD_NOT_ALLOWED") return "not-registered";
  if (input.status === 403) return "guard-blocked";
  if (input.status === 501 || code === "MAIL_UNAVAILABLE") return "mail-unavailable";
  if (code === "MAIL_AUTH_FAILED") return "auth";
  if (code === "MAIL_CONNECT_FAILED") return "connect";
  if (code === "MAIL_TLS_FAILED" || code === "BAD_TLS_COMBO") return "tls";
  if (code === "MAIL_REJECTED") return "rejected";
  if (code === "NO_SAVED_CONFIG") return "no-saved-config";
  if (input.status === 413 || code === "BODY_TOO_LARGE") return "too-large";
  if (input.status === 400) return "bad-request";
  if (typeof input.status === "number" && input.status >= 400) return "http-error";
  return "send-failed";
}

/**
 * 发送/保存失败类别 → 界面文案键映射。只看本次尝试的 kind/status/code，
 * 与探活结果无关：fetch 抛错显示「路径不可达/超时」，
 * 导出阶段失败显示「备份内容生成失败」，永不显示「通道正常」。
 */
export function mailFailureMessage(
  t: (key: string) => string,
  kind?: MailFailureKind,
  status?: number,
  code?: string,
): string {
  switch (kind) {
    case "export-failed": return t("mail.errExportFailed");
    case "unreachable": return t("mail.routeUnreachable");
    case "timeout": return t("mail.errTimeout");
    case "not-registered": return t("mail.routeNotRegistered");
    case "guard-blocked": return t("mail.routeGuardBlocked");
    case "mail-unavailable": return t("mail.routeMailUnavailable");
    case "auth": return t("mail.errAuth");
    case "connect": return t("mail.errConnect");
    case "tls": return code === "BAD_TLS_COMBO" ? t("mail.errTlsCombo") : t("mail.errTls");
    case "rejected": return t("mail.errRejected");
    case "no-saved-config": return t("mail.noSaved");
    case "too-large": return t("mail.tooLarge");
    case "bad-request": return t("mail.badSmtp");
    default: return status ? `${t("mail.failed")} (HTTP ${status})` : t("mail.failed");
  }
}

/** 探活类别 → 状态色调：正常绿、其余红（进行中由界面用 info） */
export function routeStatusTone(category: RouteProbeCategory): "success" | "error" {
  return category === "ok" ? "success" : "error";
}

/** 手动发送/验证结果 → 状态色调：成功绿、失败红 */
export function mailResultTone(ok: boolean): "success" | "error" {
  return ok ? "success" : "error";
}

export function classifyRouteProbe(input: {
  threw: boolean;
  status?: number;
  mailAvailable?: boolean;
}): RouteProbeCategory {
  if (input.threw) return "unreachable";
  if (input.status === 404 || input.status === 405) return "not-registered";
  if (input.status === 403) return "guard-blocked";
  if (input.status !== undefined && input.status >= 200 && input.status < 300) {
    return input.mailAvailable === false ? "mail-unavailable" : "ok";
  }
  return "http-error";
}

/** 诊断用邮箱打码：保留首字符与域名，不泄漏完整地址 */
export function maskEmail(email: string): string {
  const at = (email || "").indexOf("@");
  if (at <= 0) return email ? "***" : "";
  return `${email[0]}***${email.slice(at)}`;
}

/** 带阶段标记的发送前错误：上层据 stage 分类，诊断记录失败阶段 */
export interface MailStageError extends Error {
  stage: MailSendStage;
  cause?: unknown;
}

export function mailStageError(stage: MailSendStage, cause: unknown): MailStageError {
  const err = new Error(
    cause instanceof Error ? cause.message : String(cause ?? "MAIL_STAGE_FAILED"),
  ) as MailStageError;
  err.name = cause instanceof Error && cause.name ? cause.name : "Error";
  err.stage = stage;
  err.cause = cause;
  return err;
}

export function mailErrorStage(error: unknown): MailSendStage | undefined {
  const stage = (error as any)?.stage;
  return stage === "export" || stage === "encode" || stage === "serialize" || stage === "fetch"
    ? stage
    : undefined;
}

/**
 * 诊断用脱敏错误信息：只保留错误名与截断后的 message，
 * 邮箱、疑似授权码/长令牌一律打码，绝不带卡片正文与凭证。
 */
export function sanitizeMailDiagnosticError(error: unknown): { errorName: string; errorMessage: string } {
  const errorName = error instanceof Error && error.name ? String(error.name) : "Error";
  let message = error instanceof Error ? String(error.message || "") : String(error ?? "");
  message = message
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[email]")
    .replace(/(pass(?:word)?|授权码|token|secret)\s*[:=]\s*\S+/gi, "$1=[redacted]")
    .replace(/[A-Za-z0-9+/=_-]{24,}/g, "[redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
  return { errorName, errorMessage: message };
}

/** UTF-8 文本 → base64（分块，避免大备份触发参数上限） */
export function bytesToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * 分阶段准备邮件附件：
 * - verifyOnly 只验连接，绝不生成备份快照（异常卡片不能挡住验证连接）；
 * - 正式发送先 export 生成 md/json，再 encode 为 base64；
 * - 任一阶段抛错都带 stage 标记抛出，上层分类为 export-failed 而非 unreachable。
 */
export function prepareMailAttachments(input: {
  verifyOnly: boolean;
  stamp: string;
  testBody: string;
  snapshot: () => { md: string; json: string };
}): MailAttachment[] {
  if (input.verifyOnly) {
    try {
      return [{ filename: "promptbox-test.md", content: bytesToBase64(input.testBody) }];
    } catch (error) {
      throw mailStageError("encode", error);
    }
  }
  let content: { md: string; json: string };
  try {
    content = input.snapshot();
    if (!content || typeof content.md !== "string" || typeof content.json !== "string") {
      throw new TypeError("backup snapshot is not text");
    }
  } catch (error) {
    throw mailStageError("export", error);
  }
  try {
    return [
      { filename: `promptbox-${input.stamp}.md`, content: bytesToBase64(content.md) },
      { filename: `promptbox-${input.stamp}.json`, content: bytesToBase64(content.json) },
    ];
  } catch (error) {
    throw mailStageError("encode", error);
  }
}

/** 序列化发送请求体：循环引用等在此抛错，标记 serialize 阶段 */
export function serializeMailPayload(payload: unknown): string {
  try {
    return JSON.stringify(payload);
  } catch (error) {
    throw mailStageError("serialize", error);
  }
}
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

  // host 总超时（withTimeout 抛出的固定 code）：单独分类，界面提示超时而非笼统连接失败。
  // nodemailer 自身 ETIMEDOUT 仍归连接失败（历史口径不变）。
  if (code === "MAIL_TIMEOUT") return "MAIL_TIMEOUT";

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
