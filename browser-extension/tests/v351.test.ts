// v351.test.ts — v3.5.1：同步 background 中转契约/白名单/探活分类、
// content 不得直发同步 fetch（静态）、设置简化结构与搜索命中折叠属性、功能可达清单。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { escAction } from "../src/ext-prefs.ts";
import {
  planSettingsSearch, settingsHtml, type SettingsSearchItemModel,
} from "../src/panel-view.ts";
import {
  SYNC_FETCH_MESSAGE, createBackgroundFetch, handleSyncFetch, isAllowedSyncTarget,
  syncOriginType,
} from "../src/sync-bridge.ts";

const sites7 = ["ChatGPT", "Claude", "Gemini", "DeepSeek", "豆包", "Kimi", "通义"]
  .map((name, i) => ({ id: `s${i}`, name, enabled: i < 6 }));
const syncOff = {
  color: "gray" as const, message: "尚未配对", paired: false,
  dshBaseUrl: "http://127.0.0.1:3080", githubEnabled: false,
  githubOwner: "", githubRepo: "", hasGithubToken: false,
};

function src(name: string): string {
  return readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8");
}

test("中转白名单：只放行 loopback 同步路由与 GitHub contents，其余拒绝", () => {
  assert.equal(isAllowedSyncTarget("http://127.0.0.1:3080/promptbox/sync/extension", "POST"), true);
  assert.equal(isAllowedSyncTarget("http://localhost:4000/dsh/promptbox/sync/extension", "POST"), true);
  assert.equal(isAllowedSyncTarget("https://api.github.com/repos/me/repo/contents/cards.json", "GET"), true);
  assert.equal(isAllowedSyncTarget("https://api.github.com/repos/me/repo/contents/cards.json", "PUT"), true);
  for (const [url, method] of [
    ["http://127.0.0.1:3080/promptbox/sync/extension", "GET"],
    ["http://127.0.0.1:3080/other", "POST"],
    ["https://evil.example/promptbox/sync/extension", "POST"],
    ["http://192.168.1.2:3080/promptbox/sync/extension", "POST"],
    ["https://api.github.com/user", "GET"],
    ["https://api.github.com/repos/me/repo/contents/cards.json", "DELETE"],
    ["not-a-url", "POST"],
  ] as const) {
    assert.equal(isAllowedSyncTarget(url, method), false, `${method} ${url}`);
  }
});

test("background 执行：成功透传状态/正文，请求头只透传白名单", async () => {
  let seen: any = null;
  const res = await handleSyncFetch(
    {
      url: "http://127.0.0.1:3080/promptbox/sync/extension", method: "POST",
      headers: { Authorization: "Bearer x", "Content-Type": "application/json", Cookie: "secret" },
      body: "{}",
    },
    (async (url: string, init: any) => {
      seen = { url, init };
      return { status: 401, text: async () => '{"code":"BAD_TOKEN"}' };
    }) as any,
  );
  assert.deepEqual(res, { ok: true, status: 401, body: '{"code":"BAD_TOKEN"}' });
  assert.equal(seen.init.headers.Authorization, "Bearer x");
  assert.equal(seen.init.headers.Cookie, undefined, "Cookie 不得透传");
  const denied = await handleSyncFetch(
    { url: "https://evil.example/x", method: "POST" },
    (async () => { throw new Error("不应发出"); }) as any,
  );
  assert.deepEqual(denied, { ok: false, code: "BAD_ADDRESS" });
});

test("探活分类：服务在监听但请求被拦=预检失败；探活也失败=连接被拒绝", async () => {
  const req = { url: "http://127.0.0.1:3080/promptbox/sync/extension", method: "POST", body: "{}" };
  const preflight = await handleSyncFetch(req, (async (url: string) => {
    if (String(url).endsWith("/promptbox/sync/extension")) throw new TypeError("Failed to fetch");
    return { status: 0, text: async () => "" }; // no-cors 探活 opaque 成功
  }) as any);
  assert.deepEqual(preflight, { ok: false, code: "PREFLIGHT_FAILED" });
  const refused = await handleSyncFetch(req, (async () => {
    throw new TypeError("Failed to fetch");
  }) as any);
  assert.deepEqual(refused, { ok: false, code: "CONNECTION_REFUSED" });
});

test("面板侧中转 fetch：消息契约、分类错误抛回、无响应报后台未响应", async () => {
  const sent: any[] = [];
  const fetchFn = createBackgroundFetch(async (message: any) => {
    sent.push(message);
    return { ok: true, status: 200, body: '{"token":"abc"}' };
  });
  const res: any = await fetchFn("http://127.0.0.1:3080/promptbox/sync/extension", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: '{"code":"123456"}',
  } as any);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { token: "abc" });
  assert.equal(sent[0].type, SYNC_FETCH_MESSAGE);
  assert.equal(sent[0].request.method, "POST");

  const failing = createBackgroundFetch(async () => ({ ok: false, code: "CONNECTION_REFUSED" }));
  await assert.rejects(
    failing("http://127.0.0.1:3080/promptbox/sync/extension", { method: "POST" } as any),
    (e: any) => e.code === "CONNECTION_REFUSED",
  );
  const silent = createBackgroundFetch(async () => undefined);
  await assert.rejects(
    silent("http://127.0.0.1:3080/promptbox/sync/extension", { method: "POST" } as any),
    (e: any) => e.code === "BACKGROUND_UNAVAILABLE",
  );
  assert.match(syncOriginType("https:"), /content-script/);
  assert.match(syncOriginType("chrome-extension:"), /extension-page/);
  assert.match(syncOriginType("moz-extension:"), /extension-page/);
});

test("静态防复发：content/panel/popup 不直发 fetch，同步三入口都传 background fetch", () => {
  for (const file of ["content.ts", "panel.ts", "popup.ts"]) {
    assert.ok(!/\bfetch\s*\(/.test(src(file)), `${file} 不得直发 fetch`);
  }
  const panel = src("panel.ts");
  assert.ok(panel.includes("createBackgroundFetch()"), "面板须建 background 中转 fetch");
  assert.ok((panel.match(/fetchFn: syncFetch/g) || []).length >= 3,
    "配对/本地同步/GitHub 三入口都传中转 fetch");
  assert.ok(!panel.includes("UNREACHABLE"), "不再一律 UNREACHABLE");
  const background = src("background.ts");
  assert.ok(background.includes("handleSyncFetch") && background.includes("SYNC_FETCH_MESSAGE"),
    "background 须处理同步中转消息");
});

test("设置简化：一级≤15 行、通用≤6、站点折叠已启用 6/7、GitHub/地址条件显示", () => {
  const html = settingsHtml({
    locale: "zh", snapshots: [{ id: "b1", at: 1700000000000 }],
    sites: sites7, customSites: [], sync: syncOff,
  });
  const level1 = (html.match(/data-level="1"/g) || []).length;
  assert.ok(level1 <= 15, `一级 ${level1} 行应 ≤15`);
  const general = html.slice(
    html.indexOf('data-setting-group="general"'), html.indexOf('data-setting-group="data"'),
  );
  assert.ok((general.match(/data-level="1"/g) || []).length <= 6, "通用一级 ≤6");
  assert.ok(html.includes("已启用 6/7"), "站点折叠头显示已启用数");
  assert.ok(html.includes('data-fold-body="sites" hidden'), "站点默认折叠");
  assert.ok(html.includes('data-fold-body="snapshots" hidden'), "快照默认折叠");
  assert.ok(html.includes("备份快照（1）"), "快照折叠头显示条数");
  assert.ok(html.includes('data-fold-body="danger" hidden'), "危险区默认折叠");
  // GitHub 关：三输入框不渲染；开：展开且已填值不丢
  assert.ok(!html.includes('id="pb-sync-gh-owner"'), "GitHub 关不显输入框");
  const ghOn = settingsHtml({
    locale: "zh", snapshots: [], sites: sites7, customSites: [],
    sync: { ...syncOff, githubEnabled: true, githubOwner: "me", githubRepo: "repo", hasGithubToken: true },
  });
  assert.ok(ghOn.includes('id="pb-sync-gh-owner" value="me"'));
  assert.ok(ghOn.includes('id="pb-sync-gh-repo" value="repo"'));
  assert.ok(ghOn.includes("Token 已保存"), "Token 已保存占位，不回显明文");
  // DSH 地址：默认藏高级（level 2），非默认显一级
  assert.ok(html.includes('id="pb-sync-base"'), "默认地址在高级区可改");
  const syncPart = html.slice(0, html.indexOf('data-setting-group="general"'));
  const addrIdx = syncPart.indexOf('id="pb-sync-base"');
  const foldIdx = syncPart.indexOf('data-fold-body="sync-advanced"');
  assert.ok(addrIdx > foldIdx, "默认地址在高级折叠内");
  const custom = settingsHtml({
    locale: "zh", snapshots: [], sites: sites7, customSites: [],
    sync: { ...syncOff, dshBaseUrl: "http://127.0.0.1:4000" },
  });
  const customSync = custom.slice(0, custom.indexOf('data-setting-group="general"'));
  assert.ok(customSync.indexOf('id="pb-sync-base"') < customSync.indexOf('data-fold-body="sync-advanced"'),
    "非默认地址显一级");
  assert.equal((custom.match(/id="pb-sync-base"/g) || []).length, 1, "地址框只出现一次");
  // 已展开折叠区重渲染保留
  const open = settingsHtml({
    locale: "zh", snapshots: [], sites: sites7, customSites: [], sync: syncOff,
    expandedFolds: ["sites"],
  });
  assert.ok(open.includes('data-fold-body="sites">'), "展开状态保留");
  // 开关状态词保留
  const switches = (html.match(/role="switch"/g) || []).length;
  assert.equal((html.match(/pb-switch-state/g) || []).length, switches);
});

test("功能可达清单：折叠/条件显示后所有功能仍可达（多状态并集）", () => {
  const variants = [
    settingsHtml({ locale: "zh", snapshots: [{ id: "b1", at: 1 }], sites: sites7, customSites: ["a.com"], currentHost: "x.com", sync: syncOff }),
    settingsHtml({
      locale: "zh", snapshots: [], sites: sites7, customSites: [],
      sync: { ...syncOff, paired: true, githubEnabled: true, lastSyncAt: 1700000000000 },
    }),
  ].join("\n");
  const actions = [
    "set-locale", "set-entry-mode", "toggle-close-outside", "toggle-bookmarks-hidden",
    "toggle-site", "add-custom-site", "add-current-site", "remove-custom-site",
    "reset-entry-position", "import", "export-md", "export-json", "import-bookmarks",
    "mail-export", "backup-now", "backup-export", "backup-export-json", "backup-delete",
    "clear-user-cards", "reset-ext-prefs", "sync-pair", "sync-now", "sync-github-toggle",
    "sync-github-save", "sync-copy-diagnostic", "sync-unpair", "toggle-fold",
  ];
  for (const action of actions) {
    assert.ok(variants.includes(`data-action="${action}"`), `功能可达：${action}`);
  }
  for (const id of ["pb-sync-base", "pb-sync-code", "pb-sync-gh-owner", "pb-sync-gh-repo", "pb-sync-gh-token", "pb-custom-host"]) {
    assert.ok(variants.includes(`id="${id}"`), `输入可达：${id}`);
  }
});

test("搜索命中折叠项：站点/Token/快照均定位并展开对应折叠区", () => {
  const html = settingsHtml({
    locale: "zh", snapshots: [{ id: "b1", at: 1 }], sites: sites7, customSites: [], sync: syncOff,
  });
  // 从 HTML 建模（与 panel.ts applySettingsSearch 同口径的简化解析）
  const items: SettingsSearchItemModel[] = [];
  const groupTitles: Record<string, string> = {};
  let group = "";
  for (const line of html.split("\n")) {
    const g = /data-setting-group="([^"]+)"/.exec(line);
    if (g) group = g[1];
    const title = /data-setting-group-title>([^<]+)</.exec(line);
    if (title) groupTitles[group] = title[1];
    const m = /data-setting-item[^>]*data-search="([^"]*)"/.exec(line);
    if (m) {
      items.push({
        key: String(items.length), group,
        fold: /data-fold-parent="([^"]+)"/.exec(line)?.[1],
        foldHead: /data-fold-head="([^"]+)"/.exec(line)?.[1],
        haystack: m[1],
      });
    }
  }
  assert.ok(items.length >= 20, `建模 ${items.length} 项`);
  const sitePlan = planSettingsSearch(items, "chatgpt", groupTitles);
  assert.ok(sitePlan.expandedFolds.includes("sites"), "搜站点展开站点区");
  assert.ok(sitePlan.highlighted.length >= 1, "命中项高亮");
  const tokenPlan = planSettingsSearch(items, "token", groupTitles);
  assert.ok(tokenPlan.visible.length >= 1, "GitHub 关时搜 Token 定位到开关行");
  const snapPlan = planSettingsSearch(items, "快照", groupTitles);
  assert.ok(snapPlan.expandedFolds.includes("snapshots"), "搜快照展开快照区");
  const empty = planSettingsSearch(items, "", groupTitles);
  assert.equal(empty.visible.length, items.length);
  assert.deepEqual(empty.expandedFolds, [], "清空搜索不强制展开（恢复原折叠）");
});

test("搜索计划属性：随机模型下可见折叠项必展开、高亮必可见", () => {
  let seed = 42;
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const words = ["站点", "token", "快照", "语言", "github", "备份", "高级", "邮件"];
  for (let round = 0; round < 200; round++) {
    const items: SettingsSearchItemModel[] = [];
    const folds = ["sites", "snapshots", "danger"];
    for (const fold of folds) {
      items.push({ key: `head-${fold}`, group: "g", foldHead: fold, haystack: words[Math.floor(rand() * words.length)] });
      for (let i = 0; i < 4; i++) {
        items.push({
          key: `${fold}-${i}`, group: "g", fold,
          haystack: words.filter(() => rand() > 0.6).join(" "),
        });
      }
    }
    const query = words[Math.floor(rand() * words.length)];
    const plan = planSettingsSearch(items, query, { g: "通用" });
    const visible = new Set(plan.visible);
    for (const item of items) {
      if (item.fold && visible.has(item.key)) {
        assert.ok(plan.expandedFolds.includes(item.fold), `可见折叠项须展开 ${item.fold}`);
        assert.ok(visible.has(`head-${item.fold}`), "折叠头须可见");
      }
    }
    for (const key of plan.highlighted) assert.ok(visible.has(key), "高亮必可见");
  }
});

test("Esc 逐级不回退：折叠不进导航栈，设置页 Esc 仍退一级", () => {
  assert.equal(escAction({ menuOpen: true, sheetKind: "settings", dirty: false }), "close-menu");
  assert.equal(escAction({ menuOpen: false, sheetKind: "settings", dirty: false }), "back");
  assert.equal(escAction({ menuOpen: false, sheetKind: "list", dirty: false }), "close-panel");
  const panel = src("panel.ts");
  const foldCase = panel.slice(panel.indexOf('case "toggle-fold"'), panel.indexOf('case "sync-pair"'));
  assert.ok(!foldCase.includes("openSheet") && !foldCase.includes("pushSheetStack"),
    "折叠展开不得压 sheet 栈");
});
