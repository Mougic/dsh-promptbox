// sync-prefs.ts — 卡片同步的本机偏好（v3.4）。
// 只存本机：deviceId、本地直连开关/地址/配对令牌、GitHub 备份开关与 Token。
// 这些字段绝不进入同步快照（快照白名单在 sync.ts），也不进仓库代码。
import type { StorageLike } from "./store.ts";

export const SYNC_PREFS_KEY = "dsh.promptbox.sync.v1";
export const DEFAULT_DSH_BASE_URL = "http://127.0.0.1:3080";

export type SyncStatusKind = "idle" | "syncing" | "ok" | "pending" | "error";

export interface SyncPrefs {
  deviceId: string;
  /** 本地直连开关（DSH 侧默认开，扩展侧配对后开） */
  localEnabled: boolean;
  /** 扩展侧连接 DSH 的地址（仅 loopback） */
  dshBaseUrl: string;
  /** 扩展侧配对令牌（仅本机） */
  pairToken: string;
  /** GitHub 私有备份开关，默认关，用户主动开启 */
  githubEnabled: boolean;
  githubOwner: string;
  githubRepo: string;
  githubBranch: string;
  /** GitHub Token（仅本机，绝不进同步数据） */
  githubToken: string;
  lastSyncAt: number;
  lastStatus: SyncStatusKind;
  /** 最近一次同步结果说明（分阶段原因，不含令牌） */
  lastMessage: string;
}

export function defaultSyncPrefs(): SyncPrefs {
  return {
    deviceId: "",
    localEnabled: true,
    dshBaseUrl: DEFAULT_DSH_BASE_URL,
    pairToken: "",
    githubEnabled: false,
    githubOwner: "",
    githubRepo: "",
    githubBranch: "main",
    githubToken: "",
    lastSyncAt: 0,
    lastStatus: "idle",
    lastMessage: "",
  };
}

function str(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

/** 任意历史/损坏数据 → 合法 SyncPrefs（逐项回退，不整包丢弃） */
export function migrateSyncPrefs(raw: unknown): SyncPrefs {
  const base = defaultSyncPrefs();
  let data: any = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch {
      return base;
    }
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return base;
  const status = ["idle", "syncing", "ok", "pending", "error"].includes(data.lastStatus)
    ? data.lastStatus
    : "idle";
  return {
    deviceId: str(data.deviceId),
    localEnabled: data.localEnabled !== false,
    dshBaseUrl: str(data.dshBaseUrl, base.dshBaseUrl) || base.dshBaseUrl,
    pairToken: str(data.pairToken),
    githubEnabled: data.githubEnabled === true,
    githubOwner: str(data.githubOwner),
    githubRepo: str(data.githubRepo),
    githubBranch: str(data.githubBranch, "main") || "main",
    githubToken: str(data.githubToken),
    lastSyncAt: Number.isFinite(data.lastSyncAt) ? data.lastSyncAt : 0,
    lastStatus: status,
    lastMessage: str(data.lastMessage),
  };
}

export function loadSyncPrefs(storage: StorageLike): SyncPrefs {
  try {
    return migrateSyncPrefs(storage.getItem(SYNC_PREFS_KEY));
  } catch {
    return defaultSyncPrefs();
  }
}

export function saveSyncPrefs(storage: StorageLike, prefs: SyncPrefs): void {
  try {
    storage.setItem(SYNC_PREFS_KEY, JSON.stringify(migrateSyncPrefs(prefs)));
  } catch {
    /* 写失败不阻塞 UI，状态点会如实显示待同步 */
  }
}

/** 确保 deviceId 存在（首次生成并落盘），返回 prefs 本身 */
export function ensureDeviceId(storage: StorageLike, prefs: SyncPrefs, prefix: string): SyncPrefs {
  if (!prefs.deviceId) {
    prefs.deviceId =
      prefix + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    saveSyncPrefs(storage, prefs);
  }
  return prefs;
}

/** 状态点颜色口径：绿已同步 / 黄待同步或同步中 / 红失败 / 灰未启用 */
export function syncStatusColor(prefs: SyncPrefs): "green" | "yellow" | "red" | "gray" {
  if (!prefs.localEnabled && !prefs.githubEnabled) return "gray";
  if (prefs.lastStatus === "error") return "red";
  if (prefs.lastStatus === "ok") return "green";
  return "yellow";
}

/**
 * 同步状态文案（防假成功）：通道关着时绝不显示旧的「已同步/GitHub 备份已是最新」；
 * 两通道都关只报未开启；GitHub 关时不提 GitHub 结果。
 */
export function syncStatusText(prefs: SyncPrefs): string {
  const dot = ({ green: "🟢 已同步", yellow: "🟡 待同步", red: "🔴 同步失败", gray: "⚪ 未开启" } as const)[syncStatusColor(prefs)];
  if (!prefs.localEnabled && !prefs.githubEnabled) return dot;
  let message = prefs.lastMessage || "";
  if (!prefs.githubEnabled && /GitHub/.test(message) && prefs.lastStatus === "ok") message = "";
  return message ? `${dot} · ${message}` : dot;
}
