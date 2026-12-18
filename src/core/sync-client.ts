// sync-client.ts — 卡片同步客户端（v3.4，DSH 插件与浏览器扩展共用）。
// 本地直连为主：DSH 客户端同源调 host /promptbox/sync/local；
// 扩展跨源调 {dshBaseUrl}/promptbox/sync/extension（配对令牌）。
// v3.5.1：扩展侧 fetch 必须经 background 中转（fetchFn 由调用方注入
// createBackgroundFetch），content script 直发会被 host Origin 白名单拒。
// GitHub 私有备份为备：开关默认关，用户主动开启后才走 syncWithGithub。
// 只同步卡片快照（sync.ts 白名单），设置与令牌永不进快照。
import {
  applySyncSnapshot,
  extractSyncSnapshot,
  syncFailureMessage,
  validateSyncSnapshot,
  type SyncSnapshot,
  type SyncStage,
} from "./sync.ts";
import { syncWithGithub } from "./github-sync.ts";
import {
  saveSyncPrefs,
  type SyncPrefs,
} from "./sync-prefs.ts";
import type { StorageLike, Store } from "./store.ts";

export const SYNC_LOCAL_PATH = "/promptbox/sync/local";
export const SYNC_PAIR_PATH = "/promptbox/sync/pair";
export const SYNC_EXT_PATH = "/promptbox/sync/extension";

export interface SyncRunResult {
  ok: boolean;
  changed: number;
  message: string;
  stage: SyncStage;
  /** 失败错误码（CONNECTION_REFUSED/BAD_TOKEN 等），成功为空 */
  code?: string;
  /** 失败 HTTP 状态（无则 0/缺省） */
  httpStatus?: number;
}

function fail(stage: SyncStage, code: string, httpStatus = 0): SyncRunResult {
  return {
    ok: false, changed: 0, stage, code, httpStatus,
    message: syncFailureMessage(stage, code),
  };
}

function record(
  storage: StorageLike,
  prefs: SyncPrefs,
  result: SyncRunResult,
): SyncRunResult {
  prefs.lastStatus = result.ok ? "ok" : "error";
  prefs.lastMessage = result.message;
  if (result.ok) {
    prefs.lastSyncAt = Date.now();
    prefs.lastErrorCode = "";
    prefs.lastErrorStage = "";
    prefs.lastHttpStatus = 0;
  } else {
    // 失败保留 lastSyncAt（上次成功时间），只记失败阶段/错误码/HTTP 状态
    prefs.lastErrorCode = result.code || "";
    prefs.lastErrorStage = result.stage;
    prefs.lastHttpStatus = result.httpStatus || 0;
  }
  saveSyncPrefs(storage, prefs);
  return result;
}

/**
 * 一轮多通道（本地+GitHub）结果聚合落盘：任一失败整体记 error（防假绿），
 * 文案拼全部通道；任一成功更新上次成功时间。单通道也走这里口径一致。
 */
export function recordSyncRound(
  storage: StorageLike,
  prefs: SyncPrefs,
  results: SyncRunResult[],
): void {
  if (!results.length) return;
  const failed = results.find((r) => !r.ok);
  prefs.lastStatus = failed ? "error" : "ok";
  prefs.lastMessage = results.map((r) => r.message).join("；");
  if (results.some((r) => r.ok)) prefs.lastSyncAt = Date.now();
  prefs.lastErrorCode = failed?.code || "";
  prefs.lastErrorStage = failed?.stage || "";
  prefs.lastHttpStatus = failed?.httpStatus || 0;
  saveSyncPrefs(storage, prefs);
}

/** 已知可直达文案的 fetch 抛错码（background 中转分类后带回） */
const KNOWN_FETCH_CODES = new Set([
  "CONNECTION_REFUSED", "PREFLIGHT_FAILED", "CORS_BLOCKED",
  "BACKGROUND_UNAVAILABLE", "BAD_ADDRESS",
]);

/**
 * fetch 抛错分类：中转层已分类的码原样用；未分类的抛错（同源直连时
 * 服务未监听/网络断）归连接被拒绝，不再一律报含糊的连不上。
 */
export function classifyFetchThrow(error: any): string {
  const code = String(error?.code || error?.message || "");
  return KNOWN_FETCH_CODES.has(code) ? code : "CONNECTION_REFUSED";
}

type SyncThrow = Error & { stage: SyncStage; httpStatus?: number };

function syncThrow(stage: SyncStage, code: string, httpStatus = 0): SyncThrow {
  return Object.assign(new Error(code), { stage, httpStatus });
}

/**
 * DSH 地址校验/归一：只接受本机 loopback http 地址（host 路由也只服务
 * loopback）；裸 host:port 自动补 http://；带子路径前缀保留。
 * 格式错返回 null，调用方报 BAD_ADDRESS，不发请求。
 */
export function validateDshBaseUrl(raw: string): string | null {
  let text = String(raw || "").trim();
  if (!text || /\s/.test(text)) return null;
  if (/^(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?(\/\S*)?$/.test(text)) {
    text = "http://" + text;
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "http:") return null;
  if (!["127.0.0.1", "localhost", "[::1]", "::1"].includes(url.hostname)) return null;
  if (url.username || url.password || url.search || url.hash) return null;
  if (url.port && (Number(url.port) < 1 || Number(url.port) > 65535)) return null;
  return (url.origin + url.pathname).replace(/\/+$/, "");
}

/** 把合并后的快照应用回本地 store 并落盘；无变化不写盘 */
function applyAndSave(store: Store, snapshot: SyncSnapshot): number {
  const { changed } = applySyncSnapshot(store.state, snapshot);
  if (changed > 0) {
    try {
      store.save();
    } catch {
      /* 存储满等：内存已合并，落盘失败由上层状态如实呈现 */
      throw Object.assign(new Error("LOCAL_SAVE_FAILED"), { stage: "merge" as SyncStage });
    }
  }
  return changed;
}

async function postSnapshot(
  fetchFn: typeof fetch,
  url: string,
  snapshot: SyncSnapshot,
  headers: Record<string, string>,
): Promise<SyncSnapshot> {
  let res: Response;
  try {
    res = await fetchFn(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({ snapshot }),
    });
  } catch (e: any) {
    throw syncThrow("connect", classifyFetchThrow(e));
  }
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    /* 非 JSON 响应按阶段失败处理 */
  }
  if (!res.ok) {
    // 按真实原因分类：来源被拒/配对码/token/路由未注册各报各的
    const code = String(data?.code || "");
    if (code === "FORBIDDEN_ORIGIN" || code === "FORBIDDEN") {
      throw syncThrow("connect", "FORBIDDEN_ORIGIN", res.status);
    }
    if (code === "BAD_PAIR_CODE" || code === "BAD_TOKEN") {
      throw syncThrow("auth", code, res.status);
    }
    if (res.status === 401 || res.status === 403) {
      throw syncThrow("auth", code || "UNAUTHORIZED", res.status);
    }
    // 404/405 且非本插件 JSON code：本地路由未注册（POST 撞宿主静态回退），
    // 不是 GitHub 拒绝推送——分类必须如实，否则用户会去查 Token/仓库名
    const routeMissing = (res.status === 404 || res.status === 405)
      && code !== "METHOD_NOT_ALLOWED";
    throw syncThrow(
      routeMissing ? "connect" : "push",
      routeMissing ? "ROUTE_NOT_REGISTERED" : code || `HTTP_${res.status}`,
      res.status,
    );
  }
  const merged = validateSyncSnapshot(data?.snapshot);
  if (!merged) {
    throw syncThrow("pull", "BAD_SNAPSHOT", res.status);
  }
  return merged;
}

/** DSH 客户端：同源本地直连同步一轮（推本地快照，拿回合并结果应用） */
export async function runDshLocalSync(opts: {
  store: Store;
  storage: StorageLike;
  prefs: SyncPrefs;
  fetchFn?: typeof fetch;
  /** 同源路径前缀（DSH 子路径部署时由调用方探测传入，默认空） */
  pathPrefix?: string;
}): Promise<SyncRunResult> {
  const { store, storage, prefs } = opts;
  const fetchFn = opts.fetchFn || fetch;
  try {
    const local = extractSyncSnapshot(store.state, prefs.deviceId);
    const merged = await postSnapshot(
      fetchFn,
      `${opts.pathPrefix || ""}${SYNC_LOCAL_PATH}`,
      local,
      {},
    );
    const changed = applyAndSave(store, merged);
    return record(storage, prefs, {
      ok: true,
      changed,
      stage: "done",
      message: changed > 0 ? `本地同步完成，更新 ${changed} 张卡片` : "本地同步完成，已是最新",
    });
  } catch (e: any) {
    return record(storage, prefs, fail(e?.stage || "connect", String(e?.message || "UNKNOWN"), Number(e?.httpStatus || 0)));
  }
}

/** DSH 客户端：生成扩展配对码（5 分钟有效） */
export async function requestPairCode(opts: {
  fetchFn?: typeof fetch;
  pathPrefix?: string;
}): Promise<{ code: string; expiresAt: number }> {
  const fetchFn = opts.fetchFn || fetch;
  let res: Response;
  try {
    res = await fetchFn(`${opts.pathPrefix || ""}${SYNC_PAIR_PATH}`, { method: "POST" });
  } catch (e: any) {
    throw syncThrow("connect", classifyFetchThrow(e));
  }
  const data: any = await res.json().catch(() => null);
  if (!res.ok || !data?.code) {
    const routeMissing = (res.status === 404 || res.status === 405)
      && data?.code !== "METHOD_NOT_ALLOWED";
    throw syncThrow(
      routeMissing ? "connect" : "auth",
      routeMissing ? "ROUTE_NOT_REGISTERED" : String(data?.code || `HTTP_${res.status}`),
      res.status,
    );
  }
  return { code: String(data.code), expiresAt: Number(data.expiresAt || 0) };
}

/**
 * 扩展：用配对码换令牌（令牌只存本机 prefs）。
 * fetchFn 必填：扩展侧必须传 background 中转 fetch（createBackgroundFetch），
 * content script 直发会被 host Origin 白名单拒（v3.5.1 根因修复）。
 */
export async function exchangePairCode(opts: {
  prefs: SyncPrefs;
  code: string;
  fetchFn: typeof fetch;
}): Promise<string> {
  const base = validateDshBaseUrl(opts.prefs.dshBaseUrl);
  if (!base) throw syncThrow("connect", "BAD_ADDRESS");
  let res: Response;
  try {
    res = await opts.fetchFn(`${base}${SYNC_EXT_PATH}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: opts.code.trim() }),
    });
  } catch (e: any) {
    throw syncThrow("connect", classifyFetchThrow(e));
  }
  const data: any = await res.json().catch(() => null);
  if (!res.ok || !data?.token) {
    const code = String(data?.code || "");
    if (code === "FORBIDDEN_ORIGIN" || code === "FORBIDDEN") {
      throw syncThrow("connect", "FORBIDDEN_ORIGIN", res.status);
    }
    if (code === "BAD_PAIR_CODE") throw syncThrow("auth", code, res.status);
    const routeMissing = (res.status === 404 || res.status === 405)
      && code !== "METHOD_NOT_ALLOWED";
    throw syncThrow(
      routeMissing ? "connect" : "auth",
      routeMissing ? "ROUTE_NOT_REGISTERED" : code || `HTTP_${res.status}`,
      res.status,
    );
  }
  return String(data.token);
}

/**
 * 扩展：本地直连同步一轮（DSH 未开时失败如实分类，本地缓存照常可用）。
 * fetchFn 必填且必须是 background 中转 fetch，理由同 exchangePairCode。
 */
export async function runExtLocalSync(opts: {
  store: Store;
  storage: StorageLike;
  prefs: SyncPrefs;
  fetchFn: typeof fetch;
}): Promise<SyncRunResult> {
  const { store, storage, prefs } = opts;
  const fetchFn = opts.fetchFn;
  if (!prefs.pairToken) {
    return record(storage, prefs, fail("auth", "NOT_PAIRED"));
  }
  try {
    const base = validateDshBaseUrl(prefs.dshBaseUrl);
    if (!base) throw syncThrow("connect", "BAD_ADDRESS");
    const local = extractSyncSnapshot(store.state, prefs.deviceId);
    const merged = await postSnapshot(fetchFn, `${base}${SYNC_EXT_PATH}`, local, {
      Authorization: `Bearer ${prefs.pairToken}`,
    });
    const changed = applyAndSave(store, merged);
    return record(storage, prefs, {
      ok: true,
      changed,
      stage: "done",
      message: changed > 0 ? `本地同步完成，更新 ${changed} 张卡片` : "本地同步完成，已是最新",
    });
  } catch (e: any) {
    return record(storage, prefs, fail(e?.stage || "connect", String(e?.message || "UNKNOWN"), Number(e?.httpStatus || 0)));
  }
}

/** GitHub 私有备份同步一轮（开关关或未填齐时直接跳过，不报错） */
export async function runGithubSync(opts: {
  store: Store;
  storage: StorageLike;
  prefs: SyncPrefs;
  fetchFn?: typeof fetch;
}): Promise<SyncRunResult> {
  const { store, storage, prefs } = opts;
  if (!prefs.githubEnabled) {
    return { ok: true, changed: 0, stage: "done", message: "GitHub 备份未开启" };
  }
  if (!prefs.githubOwner || !prefs.githubRepo || !prefs.githubToken) {
    return record(storage, prefs, fail("auth", "GITHUB_NOT_CONFIGURED"));
  }
  try {
    const local = extractSyncSnapshot(store.state, prefs.deviceId);
    const { snapshot, pushed } = await syncWithGithub({
      config: {
        owner: prefs.githubOwner,
        repo: prefs.githubRepo,
        branch: prefs.githubBranch || "main",
        path: "cards.json",
        token: prefs.githubToken,
      },
      local,
      fetchFn: opts.fetchFn,
    });
    const changed = applyAndSave(store, snapshot);
    return record(storage, prefs, {
      ok: true,
      changed,
      stage: "done",
      message: pushed
        ? `GitHub 备份同步完成（已提交${changed ? `，本地更新 ${changed} 张` : ""}）`
        : "GitHub 备份已是最新",
    });
  } catch (e: any) {
    // github-sync 的 Error.message 是中文说明、code 才是分类码/HTTP 状态
    const code = e?.code !== undefined ? String(e.code) : String(e?.message || "UNKNOWN");
    const httpStatus = typeof e?.code === "number" ? e.code : 0;
    return record(storage, prefs, fail(e?.stage || "pull", code, httpStatus));
  }
}
