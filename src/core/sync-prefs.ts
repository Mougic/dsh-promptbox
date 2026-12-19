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
  /** 最近一次失败的错误码（CONNECTION_REFUSED/BAD_PAIR_CODE 等，成功清零） */
  lastErrorCode: string;
  /** 最近一次失败的阶段（connect/auth/pull/merge/push，成功清零） */
  lastErrorStage: string;
  /** 最近一次失败的 HTTP 状态（无则 0） */
  lastHttpStatus: number;
  /** 上次本地直连达成一致的快照内容哈希（无变更探活短路用） */
  lastLocalSyncHash: string;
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
    lastErrorCode: "",
    lastErrorStage: "",
    lastHttpStatus: 0,
    lastLocalSyncHash: "",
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
    lastErrorCode: str(data.lastErrorCode),
    lastErrorStage: str(data.lastErrorStage),
    lastHttpStatus: Number.isFinite(data.lastHttpStatus) ? data.lastHttpStatus : 0,
    lastLocalSyncHash: str(data.lastLocalSyncHash),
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
  // 失败不抹掉上次成功：状态文案同时给出失败原因与上次成功时间（防假红/假绿）
  if (prefs.lastStatus === "error" && prefs.lastSyncAt > 0) {
    const when = new Date(prefs.lastSyncAt).toLocaleString("zh-CN", { hour12: false });
    message = message ? `${message}（上次成功同步：${when}）` : `上次成功同步：${when}`;
  }
  return message ? `${dot} · ${message}` : dot;
}

/**
 * 复制同步诊断（v3.5.1）：地址/阶段/错误码/HTTP 状态/Origin 类型/版本，
 * 供用户发回排查。绝不含配对令牌、GitHub Token、配对码——地址里的
 * userinfo 剥掉，说明文案里万一混入令牌也替换掉。
 */
export function buildSyncDiagnostic(
  prefs: SyncPrefs,
  opts: { version: string; originType: string },
): string {
  let address = prefs.dshBaseUrl || "";
  try {
    const u = new URL(address);
    u.username = "";
    u.password = "";
    address = u.toString().replace(/\/+$/, "");
  } catch {
    /* 地址本身格式错时原样展示（正是要排查的对象），但仍走下方令牌替换 */
  }
  const lines = [
    "PromptBox 同步诊断",
    `版本：v${opts.version}`,
    `发起端：${opts.originType}`,
    `DSH 地址：${address || "（未填）"}`,
    `配对状态：${prefs.pairToken ? "已配对" : "未配对"}`,
    `GitHub 备份：${prefs.githubEnabled ? "开" : "关"}`,
    `最近状态：${prefs.lastStatus}`,
    `失败阶段：${prefs.lastErrorStage || "无"}`,
    `错误码：${prefs.lastErrorCode || "无"}`,
    `HTTP 状态：${prefs.lastHttpStatus || "无"}`,
    `上次成功同步：${prefs.lastSyncAt > 0 ? new Date(prefs.lastSyncAt).toISOString() : "从未"}`,
    `最近说明：${prefs.lastMessage || "无"}`,
  ];
  let text = lines.join("\n");
  for (const secret of [prefs.pairToken, prefs.githubToken]) {
    if (secret) text = text.split(secret).join("***");
  }
  return text;
}
