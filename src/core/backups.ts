// backups.ts — 本地月度快照（Markdown / JSON 双格式，存在独立 localStorage 键）
// 与 BACKUP_KEY 的「导出记录」分开：这里存的是可回看的完整内容快照。
import type { StorageLike } from "./store.ts";

export const SNAPSHOT_KEY = "dsh.prompt-Box.snapshots.v1";
export const SNAPSHOT_LIMIT = 6;
/** 单份快照的内容上限，超过就不写快照（避免与其他数据抢配额） */
export const SNAPSHOT_MAX_BYTES = 1_200_000;

export interface Snapshot {
  id: string;
  at: number;
  md: string;
  json: string;
}

export function monthKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function loadSnapshots(storage: StorageLike): Snapshot[] {
  try {
    const raw = storage.getItem(SNAPSHOT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((s: any) => s && typeof s.id === "string" && typeof s.at === "number");
  } catch {
    return [];
  }
}

/** 该月是否已有快照（每月一次自动快照的判定） */
export function hasSnapshotForMonth(list: Snapshot[], now = Date.now()): boolean {
  const key = monthKey(now);
  return list.some((s) => monthKey(s.at) === key);
}

export function saveSnapshot(
  storage: StorageLike,
  content: { md: string; json: string },
  now = Date.now(),
): { saved: boolean; reason?: "TOO_LARGE" | "WRITE_FAILED"; list: Snapshot[] } {
  const list = loadSnapshots(storage);
  if (content.md.length + content.json.length > SNAPSHOT_MAX_BYTES) {
    return { saved: false, reason: "TOO_LARGE", list };
  }
  const next: Snapshot = { id: `snap_${now}`, at: now, md: content.md, json: content.json };
  const merged = [next, ...list.filter((s) => s.id !== next.id)].slice(0, SNAPSHOT_LIMIT);
  try {
    storage.setItem(SNAPSHOT_KEY, JSON.stringify(merged));
    return { saved: true, list: merged };
  } catch {
    return { saved: false, reason: "WRITE_FAILED", list };
  }
}

export function removeSnapshot(storage: StorageLike, id: string): Snapshot[] {
  const list = loadSnapshots(storage).filter((s) => s.id !== id);
  try {
    storage.setItem(SNAPSHOT_KEY, JSON.stringify(list));
  } catch {
    /* 写失败时返回内存结果，不阻断 UI */
  }
  return list;
}
