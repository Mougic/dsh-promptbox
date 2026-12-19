// prefs.ts — 界面偏好与备份记录（规格 2.1/2.4/3.7）
// 两个 localStorage 键的读写唯一入口；环境无关，StorageLike 注入便于单测。

import { LIMITS } from "./store.ts";
import type { MailAutoFrequency } from "./types.ts";

export type { MailAutoFrequency, BackupRecord } from "./types.ts";

export const UI_KEY = "dsh.prompt-Box.ui.v1";
export const BACKUP_KEY = "dsh.prompt-Box.backup.v1";

// ---------- UI 偏好（2.1） ----------
export function loadUI(storage) {
  try {
    const raw = storage.getItem(UI_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (p && typeof p === "object") return { ...defaultUI(), ...p };
    }
  } catch { /* 非法数据用默认 */ }
  return defaultUI();
}

export function defaultUI() {
  return {
    activeCategoryId: "cat_all", // 默认「全部」
    tagFilter: "",
    badgeFilter: "",
    locale: "auto", // "auto" | "zh" | "en"
    searchHistory: [], // 上限 10（2.5）
    lastCategoryId: "cat_all",
    draftConflictPolicy: "ask", // "ask" | "append" | "replace"
    draftConflictUntil: 0, // 「不再询问」5 分钟复用的时间戳
    sortByCategory: {}, // 缺省按使用频率降序；拖拽后写 manual
    layoutMode: "standard", // "standard" | "compact"
    lastPreviewInsertMode: "replace", // 预览界面上次追加/替换选择
    collapsedCategoryIds: [], // v3.2 侧栏收起的多级分类/收藏夹文件夹
    bookmarksCollapsed: false, // v3.2 收藏夹根节点收起
    bookmarksHidden: false, // v3.2 设置隐藏收藏夹区
    profileEnabled: false, // C7 全局 Profile 前缀，默认关
    profilePrefix: "",
    duplicateCheck: false, // C7 重复卡检测，默认关不打扰
  };
}

export function saveUI(storage, ui) {
  try {
    storage.setItem(UI_KEY, JSON.stringify(ui));
  } catch { /* 写失败不阻塞 UI */ }
}

// 搜索历史：去重置顶，上限 10（2.5）
export function pushSearchHistory(ui, query) {
  const q = String(query || "").trim();
  if (!q) return ui;
  const list = [q, ...ui.searchHistory.filter((x) => x !== q)].slice(0, LIMITS.searchHistory);
  return { ...ui, searchHistory: list };
}

// 草稿冲突策略：5 分钟内复用「不再询问」（3.2④）
export function setDraftConflictPolicy(ui, policy, now = Date.now()) {
  const until = policy === "ask" ? 0 : now + 5 * 60 * 1000;
  return { ...ui, draftConflictPolicy: policy, draftConflictUntil: until };
}

export function draftConflictActive(ui, now = Date.now()) {
  return ui.draftConflictPolicy !== "ask" && now < (ui.draftConflictUntil || 0);
}

// ---------- 备份记录（2.1 / 3.7） ----------
export function loadBackupRecord(storage) {
  try {
    const raw = storage.getItem(BACKUP_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (p && typeof p === "object") return { ...defaultBackupRecord(), ...p };
    }
  } catch { /* 非法数据用默认 */ }
  return defaultBackupRecord();
}

export function defaultBackupRecord() {
  return {
    lastBackupAt: 0,
    lastExportAt: 0,
    lastMdExportAt: 0,
    lastJsonExportAt: 0,
    lastReminderAt: 0, // 上次提醒时间（提醒节奏判定用）
    exports: [], // ≤ 12 条
    mailAutoFrequency: "off", // 邮件自动备份频率，默认关闭
    lastMailBackupAt: 0, // 上次邮件备份发送时间，0=从未发送
    mailAutoFailAt: 0, // 自动邮件备份最近失败时间，0=无失败
    mailAutoFailReason: "", // 自动邮件备份最近失败原因（固定 kind/code）
  };
}

const MAIL_AUTO_INTERVAL_MS: Record<Exclude<MailAutoFrequency, "off">, number> = {
  daily: 86400000,
  weekly: 7 * 86400000,
  monthly: 30 * 86400000,
};

/**
 * 邮件自动备份是否到期（纯函数）。
 * off 恒 false；从未发送（lastSentAt<=0）且频率非 off 时 true（首次开启即到期）；
 * daily 间隔>=1 天、weekly>=7 天、monthly>=30 天到期。
 */
export function mailBackupDue(freq: MailAutoFrequency, lastSentAt: number, now: number): boolean {
  const interval = MAIL_AUTO_INTERVAL_MS[freq as Exclude<MailAutoFrequency, "off">];
  if (!interval) return false; // off 或未知频率
  if (!lastSentAt || lastSentAt <= 0 || !Number.isFinite(lastSentAt)) return true;
  return now - lastSentAt >= interval;
}

/**
 * 自动邮件备份失败退避（纯函数）：失败当天不再重试、也不再重复提示，
 * 次日（本地自然日）才允许再试。失败时间/原因落备份记录，跨重启有效。
 */
export function mailAutoBackoffActive(rec, now: number): boolean {
  const failAt = Number(rec?.mailAutoFailAt || 0);
  if (!failAt || !Number.isFinite(failAt) || !Number.isFinite(now)) return false;
  const a = new Date(failAt);
  const b = new Date(now);
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** 是否应尝试自动邮件备份：到期且不在失败退避当天 */
export function shouldAttemptMailAuto(rec, now: number): boolean {
  const freq = (rec?.mailAutoFrequency || "off") as MailAutoFrequency;
  if (!mailBackupDue(freq, rec?.lastMailBackupAt || 0, now)) return false;
  return !mailAutoBackoffActive(rec, now);
}

/** 记录自动备份失败（返回新记录，调用方持久化）；reason 只放固定 kind/code */
export function recordMailAutoFailure(rec, reason: string, now = Date.now()) {
  return { ...rec, mailAutoFailAt: now, mailAutoFailReason: String(reason || "send-failed").slice(0, 64) };
}

/** 清除自动备份失败状态（自动或手动发送成功后调用） */
export function clearMailAutoFailure(rec) {
  if (!rec?.mailAutoFailAt && !rec?.mailAutoFailReason) return rec;
  return { ...rec, mailAutoFailAt: 0, mailAutoFailReason: "" };
}

export function recordExport(storage, rec, type, now = Date.now()) {
  const next = {
    ...rec,
    lastBackupAt: now,
    lastExportAt: now,
    exports: [{ type, at: now }, ...rec.exports].slice(0, 12),
  };
  if (type === "md") next.lastMdExportAt = now;
  if (type === "md" || type === "json") next.lastExportAt = now;
  if (type === "json") next.lastJsonExportAt = now;
  try { storage.setItem(BACKUP_KEY, JSON.stringify(next)); } catch {}
  return next;
}

// 距上次导出天数；0 表示从未导出
export function daysSinceBackup(rec, now = Date.now()) {
  if (!rec.lastExportAt) return null;
  return Math.floor((now - rec.lastExportAt) / 86400000);
}

// 是否需要备份提醒：超过 30 天未导出；提醒过一次后降为每周最多一次（3.7）
export function needsBackupReminder(rec, now = Date.now()) {
  const days = daysSinceBackup(rec, now);
  if (days === null) return false; // 从未导出过不提醒（首次使用不打扰）
  if (days <= 30) return false;
  const last = rec.lastReminderAt || 0;
  return !last || now - last >= 7 * 86400000;
}

// 记录本次提醒时间，实现「提醒后降为每周一次」
export function markBackupReminded(storage, rec, now = Date.now()) {
  const next = { ...rec, lastReminderAt: now };
  try { storage.setItem(BACKUP_KEY, JSON.stringify(next)); } catch {}
  return next;
}
