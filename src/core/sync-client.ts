// sync-client.ts — 卡片同步客户端（v3.4，DSH 插件与浏览器扩展共用）。
// 本地直连为主：DSH 客户端同源调 host /promptbox/sync/local；
// 扩展跨源调 {dshBaseUrl}/promptbox/sync/extension（配对令牌）。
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
}

function fail(stage: SyncStage, code: string): SyncRunResult {
  return { ok: false, changed: 0, stage, message: syncFailureMessage(stage, code) };
}

function record(
  storage: StorageLike,
  prefs: SyncPrefs,
  result: SyncRunResult,
): SyncRunResult {
  prefs.lastStatus = result.ok ? "ok" : "error";
  prefs.lastMessage = result.message;
  if (result.ok) prefs.lastSyncAt = Date.now();
  saveSyncPrefs(storage, prefs);
  return result;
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
  } catch {
    throw Object.assign(new Error("UNREACHABLE"), { stage: "connect" as SyncStage });
  }
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    /* 非 JSON 响应按阶段失败处理 */
  }
  if (res.status === 401 || res.status === 403) {
    throw Object.assign(new Error(String(data?.code || "UNAUTHORIZED")), {
      stage: "auth" as SyncStage,
    });
  }
  if (!res.ok) {
    // 404/405 且非本插件 JSON code：本地路由未注册（POST 撞宿主静态回退），
    // 不是 GitHub 拒绝推送——分类必须如实，否则用户会去查 Token/仓库名
    const routeMissing = (res.status === 404 || res.status === 405)
      && data?.code !== "METHOD_NOT_ALLOWED";
    throw Object.assign(
      new Error(routeMissing ? "ROUTE_NOT_REGISTERED" : String(data?.code || `HTTP_${res.status}`)),
      { stage: (routeMissing ? "connect" : "push") as SyncStage },
    );
  }
  const merged = validateSyncSnapshot(data?.snapshot);
  if (!merged) {
    throw Object.assign(new Error("BAD_SNAPSHOT"), { stage: "pull" as SyncStage });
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
    return record(storage, prefs, fail(e?.stage || "connect", String(e?.message || "UNKNOWN")));
  }
}

/** DSH 客户端：生成扩展配对码（5 分钟有效） */
export async function requestPairCode(opts: {
  fetchFn?: typeof fetch;
  pathPrefix?: string;
}): Promise<{ code: string; expiresAt: number }> {
  const fetchFn = opts.fetchFn || fetch;
  const res = await fetchFn(`${opts.pathPrefix || ""}${SYNC_PAIR_PATH}`, { method: "POST" });
  const data: any = await res.json().catch(() => null);
  if (!res.ok || !data?.code) {
    const routeMissing = (res.status === 404 || res.status === 405)
      && data?.code !== "METHOD_NOT_ALLOWED";
    throw Object.assign(
      new Error(routeMissing ? "ROUTE_NOT_REGISTERED" : String(data?.code || `HTTP_${res.status}`)),
      { stage: "auth" as SyncStage },
    );
  }
  return { code: String(data.code), expiresAt: Number(data.expiresAt || 0) };
}

/** 扩展：用配对码换令牌（令牌只存本机 prefs） */
export async function exchangePairCode(opts: {
  prefs: SyncPrefs;
  code: string;
  fetchFn?: typeof fetch;
}): Promise<string> {
  const fetchFn = opts.fetchFn || fetch;
  const base = opts.prefs.dshBaseUrl.replace(/\/+$/, "");
  let res: Response;
  try {
    res = await fetchFn(`${base}${SYNC_EXT_PATH}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: opts.code.trim() }),
    });
  } catch {
    throw Object.assign(new Error("UNREACHABLE"), { stage: "connect" as SyncStage });
  }
  const data: any = await res.json().catch(() => null);
  if (!res.ok || !data?.token) {
    throw Object.assign(new Error(String(data?.code || `HTTP_${res.status}`)), {
      stage: "auth" as SyncStage,
    });
  }
  return String(data.token);
}

/** 扩展：本地直连同步一轮（DSH 未开时失败如实报 connect 阶段，本地缓存照常可用） */
export async function runExtLocalSync(opts: {
  store: Store;
  storage: StorageLike;
  prefs: SyncPrefs;
  fetchFn?: typeof fetch;
}): Promise<SyncRunResult> {
  const { store, storage, prefs } = opts;
  const fetchFn = opts.fetchFn || fetch;
  if (!prefs.pairToken) {
    return record(storage, prefs, fail("auth", "NOT_PAIRED"));
  }
  try {
    const base = prefs.dshBaseUrl.replace(/\/+$/, "");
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
    return record(storage, prefs, fail(e?.stage || "connect", String(e?.message || "UNKNOWN")));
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
    return record(storage, prefs, fail(e?.stage || "pull", String(e?.message || "UNKNOWN")));
  }
}
