// sync-bridge.ts — 同步网络层 background 中转（v3.5.1）。
//
// 根因：面板跑在 AI 网页 content script 里时 Origin 是网页域名，DSH host
// 只放行扩展 Origin，预检被拒后 fetch 抛错被误报「确认 DSH 已打开」。
// 修复：配对/本地同步/GitHub fetch 全部经 runtime.sendMessage 交给
// background（扩展 Origin + host_permissions 生效）执行，结果回传面板。
// host 侧 Origin 白名单不放松。
//
// 安全：background 只中转白名单目标——本机 loopback 的扩展同步路由、
// api.github.com 的 contents 路由；请求头只透传同步需要的四个。
// content script 不能把 background 当开放代理打任意地址。

export const SYNC_FETCH_MESSAGE = "promptbox:sync-fetch";

export interface SyncFetchRequest {
  url: string;
  method: string;
  headers?: Record<string, string>;
  body?: string;
}

export type SyncFetchResponse =
  | { ok: true; status: number; body: string }
  | { ok: false; code: string };

const ALLOWED_HEADERS = ["authorization", "content-type", "accept", "x-github-api-version"];

/** 中转目标白名单：DSH 扩展同步路由（loopback）或 GitHub contents API */
export function isAllowedSyncTarget(url: string, method: string): boolean {
  let u: URL;
  try {
    u = new URL(String(url || ""));
  } catch {
    return false;
  }
  const m = String(method || "GET").toUpperCase();
  if (u.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]", "::1"].includes(u.hostname)) {
    return m === "POST" && u.pathname.endsWith("/promptbox/sync/extension");
  }
  if (u.protocol === "https:" && u.hostname === "api.github.com") {
    return (m === "GET" || m === "PUT")
      && /^\/repos\/[^/]+\/[^/]+\/contents\/.+/.test(u.pathname);
  }
  return false;
}

function pickHeaders(headers?: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers || {})) {
    if (ALLOWED_HEADERS.includes(k.toLowerCase()) && typeof v === "string") out[k] = v;
  }
  return out;
}

/**
 * background 侧执行一次同步请求。fetch 抛错时探活区分真实原因：
 * 目标源能响应（no-cors 探活成功）= 预检/CORS 被拦；探活也失败 =
 * 连接被拒绝（服务没在监听）。两类文案完全不同，不再一律含糊报错。
 */
export async function handleSyncFetch(
  request: SyncFetchRequest,
  fetchFn: typeof fetch = fetch,
): Promise<SyncFetchResponse> {
  const url = String(request?.url || "");
  const method = String(request?.method || "GET").toUpperCase();
  if (!isAllowedSyncTarget(url, method)) {
    return { ok: false, code: "BAD_ADDRESS" };
  }
  try {
    const res = await fetchFn(url, {
      method,
      headers: pickHeaders(request.headers),
      body: typeof request.body === "string" ? request.body : undefined,
    });
    return { ok: true, status: res.status, body: await res.text() };
  } catch {
    try {
      // 简单请求探活：不带自定义头、no-cors，服务在监听就会 resolve（opaque）
      await fetchFn(new URL(url).origin + "/", { method: "GET", mode: "no-cors" } as RequestInit);
      return { ok: false, code: "PREFLIGHT_FAILED" };
    } catch {
      return { ok: false, code: "CONNECTION_REFUSED" };
    }
  }
}

type SendMessage = (message: any) => Promise<any>;

/** 默认 sendMessage：chrome/browser runtime，兼容 promise 与 callback 两种形态 */
function defaultSendMessage(message: any): Promise<any> {
  const g: any = globalThis as any;
  const runtime = g.browser?.runtime || g.chrome?.runtime;
  if (!runtime?.sendMessage) {
    return Promise.reject(Object.assign(new Error("BACKGROUND_UNAVAILABLE"), { code: "BACKGROUND_UNAVAILABLE" }));
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (fn: (v: any) => void, v: any) => {
      if (!settled) { settled = true; fn(v); }
    };
    try {
      const maybePromise = runtime.sendMessage(message, (response: any) => {
        const lastError = g.chrome?.runtime?.lastError;
        if (lastError) done(reject, Object.assign(new Error("BACKGROUND_UNAVAILABLE"), { code: "BACKGROUND_UNAVAILABLE" }));
        else done(resolve, response);
      });
      if (maybePromise && typeof maybePromise.then === "function") {
        maybePromise.then(
          (response: any) => done(resolve, response),
          () => done(reject, Object.assign(new Error("BACKGROUND_UNAVAILABLE"), { code: "BACKGROUND_UNAVAILABLE" })),
        );
      }
    } catch {
      done(reject, Object.assign(new Error("BACKGROUND_UNAVAILABLE"), { code: "BACKGROUND_UNAVAILABLE" }));
    }
  });
}

/**
 * 面板/popup 侧的 fetch 替身：签名与 fetch 兼容（同步客户端只用
 * status/ok/json），实际请求经消息中转到 background 执行。
 * 中转分类失败以带 code 的 Error 抛回，core 层据此给真实文案。
 */
export function createBackgroundFetch(sendMessage: SendMessage = defaultSendMessage): typeof fetch {
  const backgroundFetch = async (input: any, init: any = {}): Promise<any> => {
    const url = typeof input === "string" ? input : String(input?.url || "");
    const request: SyncFetchRequest = {
      url,
      method: String(init?.method || "GET").toUpperCase(),
      headers: pickHeaders(init?.headers || {}),
      body: typeof init?.body === "string" ? init.body : undefined,
    };
    let response: SyncFetchResponse;
    try {
      response = await sendMessage({ type: SYNC_FETCH_MESSAGE, request });
    } catch (e: any) {
      const code = String(e?.code || "BACKGROUND_UNAVAILABLE");
      throw Object.assign(new Error(code), { code });
    }
    if (!response || typeof response !== "object") {
      throw Object.assign(new Error("BACKGROUND_UNAVAILABLE"), { code: "BACKGROUND_UNAVAILABLE" });
    }
    if (!response.ok) {
      throw Object.assign(new Error(response.code), { code: response.code });
    }
    const body = response.body || "";
    return {
      ok: response.status >= 200 && response.status < 300,
      status: response.status,
      text: async () => body,
      json: async () => JSON.parse(body),
    };
  };
  return backgroundFetch as typeof fetch;
}

/** 诊断用发起端类型：content script（网页 Origin）还是扩展页（popup） */
export function syncOriginType(protocol: string): string {
  if (protocol === "chrome-extension:" || protocol === "moz-extension:") {
    return "extension-page(popup) → background 中转";
  }
  return "content-script(网页 Origin) → background 中转";
}
