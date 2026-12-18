// v35-core.test.ts — v3.5.0 修复的回归/属性测试：每个修好的 bug 一条
import { test } from "node:test";
import assert from "node:assert/strict";
import { routeRetryDelay, ROUTE_RETRY_DELAYS } from "../host/index.ts";
import { classifyMailSendFailure, classifyRouteProbe } from "../core/mail.ts";
import {
  extractSyncSnapshot, mergeSyncSnapshots, validateSyncSnapshot, syncFailureMessage,
} from "../core/sync.ts";
import { syncStatusText, syncStatusColor } from "../core/sync-prefs.ts";

test("路由重试永不放弃：任意次数都有封顶间隔（旧版 15.5 秒后永久未注册）", () => {
  for (let i = 0; i < 1000; i++) {
    const d = routeRetryDelay(i);
    assert.ok(d > 0 && d <= Math.max(...ROUTE_RETRY_DELAYS));
  }
  assert.equal(routeRetryDelay(999), ROUTE_RETRY_DELAYS[ROUTE_RETRY_DELAYS.length - 1]);
});

test("405 非本插件 code = 路由未注册，不误报 SMTP；本插件 METHOD_NOT_ALLOWED 除外", () => {
  assert.equal(classifyMailSendFailure({ status: 405 }), "not-registered");
  assert.equal(classifyMailSendFailure({ status: 405, code: "METHOD_NOT_ALLOWED" }), "http-error");
  assert.equal(classifyMailSendFailure({ status: 404 }), "not-registered");
  assert.equal(classifyRouteProbe({ threw: false, status: 405 }), "not-registered");
  // SMTP 真拒绝仍分开报
  assert.equal(classifyMailSendFailure({ status: 502, code: "MAIL_AUTH_FAILED" }), "auth");
});

test("同步 405 文案如实报路由未注册，不提 GitHub 拒绝", () => {
  const msg = syncFailureMessage("connect", "ROUTE_NOT_REGISTERED");
  assert.match(msg, /路由未注册/);
  assert.match(syncFailureMessage("push", "HTTP_405"), /路由未注册/);
});

test("状态文案防假成功：通道关时不显示已同步/GitHub 已是最新", () => {
  const base: any = { localEnabled: false, githubEnabled: false, lastStatus: "ok", lastMessage: "GitHub 备份已是最新" };
  assert.equal(syncStatusText(base), "⚪ 未开启");
  assert.equal(syncStatusColor(base), "gray");
  const localOnly = { ...base, localEnabled: true };
  assert.ok(!syncStatusText(localOnly).includes("GitHub 备份已是最新"));
});

test("sharedPrefs 只带语言：站点/邮件/Token 永不进快照，谁新听谁", () => {
  const state: any = {
    cards: [], categories: [],
    ui: { locale: "en", localeUpdatedAt: 100, bookmarksHidden: true },
    mailToken: "secret",
  };
  const snap = extractSyncSnapshot(state, "dev1", 1000);
  assert.deepEqual(snap.sharedPrefs, { locale: "en", localeUpdatedAt: 100 });
  assert.ok(!JSON.stringify(snap).includes("secret"));
  const older = { ...snap, sharedPrefs: { locale: "zh" as const, localeUpdatedAt: 50 } };
  assert.equal(mergeSyncSnapshots(snap, older).sharedPrefs?.locale, "en");
  assert.equal(mergeSyncSnapshots(older, snap).sharedPrefs?.locale, "en");
  // 外部快照塞非法 locale 被剔除，不拖垮整份
  const dirty = validateSyncSnapshot({ ...snap, sharedPrefs: { locale: "fr", token: "x" } });
  assert.ok(dirty && !dirty.sharedPrefs);
});
