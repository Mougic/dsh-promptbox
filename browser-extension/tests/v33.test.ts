// v33.test.ts — v3.3.0 大改回归/属性测试 + 不变量反例搜索（种子随机，可复现）。
// 覆盖：Esc 层级栈、点击外部判定、站点开关/自定义域名匹配、设置迁移、
// 入口形态/快捷菜单、邮件 mailto、{{$selection}} 宏、卡片旧按钮删除、
// 子界面返回+X、设置五组去重。不变量清单见 docs/invariants.md（INV-EXT-*）。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addCustomSite,
  applySelectionMacro,
  buildMailto,
  buildQuickMenu,
  customScriptId,
  customSitePattern,
  defaultExtPrefs,
  escAction,
  isCustomSiteHost,
  isToggleShortcut,
  migrateExtPrefs,
  normalizeHostname,
  removeCustomSite,
  shouldCloseOnOutside,
  shouldInject,
  toggleSiteDisabled,
} from "../src/ext-prefs.ts";
import { cardListHtml, settingsHtml, variableFormHtml, previewHtml, editorHtml } from "../src/panel-view.ts";
import { applySystemMacros, fillVariables, promptableVariables } from "../../src/client/logic.ts";
import { snapEntryPosition } from "../src/entry-position.ts";

// 种子随机（mulberry32）：反例搜索可复现
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("INV-EXT-1 Esc 逐级：菜单→sheet→面板，编辑未保存先确认（随机层级反例搜索）", () => {
  assert.equal(escAction({ menuOpen: true, sheetKind: "editor", dirty: true }), "close-menu");
  assert.equal(escAction({ menuOpen: false, sheetKind: "editor", dirty: true }), "confirm-discard");
  assert.equal(escAction({ menuOpen: false, sheetKind: "vars", dirty: false }), "back");
  assert.equal(escAction({ menuOpen: false, sheetKind: "list", dirty: false }), "close-panel");
  const rand = rng(3301);
  const kinds = ["list", "vars", "preview", "editor", "settings", "move", "recent-deleted"];
  for (let i = 0; i < 2000; i++) {
    const menuOpen = rand() < 0.5;
    const sheetKind = kinds[Math.floor(rand() * kinds.length)];
    const dirty = rand() < 0.5;
    const action = escAction({ menuOpen, sheetKind, dirty });
    // 不变量：菜单开必先关菜单；顶层无菜单才关面板；dirty 只在 sheet 层确认
    if (menuOpen) assert.equal(action, "close-menu");
    if (action === "close-panel") assert.ok(!menuOpen && sheetKind === "list");
    if (action === "confirm-discard") assert.ok(!menuOpen && sheetKind !== "list" && dirty);
    if (!menuOpen && sheetKind !== "list" && !dirty) assert.equal(action, "back");
  }
});

test("INV-EXT-2 点击外部：内部点击不误关，外部才关（随机点击目标反例搜索）", () => {
  assert.equal(shouldCloseOnOutside({ panelOpen: true, closeOnOutside: true, pathMarks: ["panel"] }), false);
  assert.equal(shouldCloseOnOutside({ panelOpen: true, closeOnOutside: true, pathMarks: ["entry"] }), false);
  assert.equal(shouldCloseOnOutside({ panelOpen: true, closeOnOutside: true, pathMarks: ["menu"] }), false);
  assert.equal(shouldCloseOnOutside({ panelOpen: true, closeOnOutside: true, pathMarks: [] }), true);
  assert.equal(shouldCloseOnOutside({ panelOpen: true, closeOnOutside: false, pathMarks: [] }), false);
  assert.equal(shouldCloseOnOutside({ panelOpen: false, closeOnOutside: true, pathMarks: [] }), false);
  const rand = rng(3302);
  const marks = ["entry", "panel", "menu", "page", "composer"];
  for (let i = 0; i < 2000; i++) {
    const path = marks.filter(() => rand() < 0.4);
    const close = shouldCloseOnOutside({ panelOpen: true, closeOnOutside: true, pathMarks: path });
    const internal = path.some((m) => ["entry", "panel", "menu"].includes(m));
    assert.equal(close, !internal, `path=${path}`);
  }
});

test("INV-EXT-3 站点未授权零注入：默认关掉不注入、自定义未授权不注入（随机域名反例搜索）", () => {
  const prefs = { ...defaultExtPrefs(), disabledSites: ["claude"], customSites: ["example.com"] };
  assert.equal(shouldInject({ hostname: "chatgpt.com", adapterId: "chatgpt", prefs }), true);
  assert.equal(shouldInject({ hostname: "claude.ai", adapterId: "claude", prefs }), false);
  assert.equal(shouldInject({ hostname: "example.com", adapterId: null, prefs }), true);
  assert.equal(shouldInject({ hostname: "sub.example.com", adapterId: null, prefs }), true);
  assert.equal(shouldInject({ hostname: "evil-example.com", adapterId: null, prefs }), false);
  assert.equal(shouldInject({ hostname: "example.com.evil.com", adapterId: null, prefs }), false);
  assert.equal(shouldInject({ hostname: "unknown.site", adapterId: null, prefs }), false);
  const rand = rng(3303);
  const labels = ["a", "example", "sub", "evil", "com", "site", "x-y"];
  for (let i = 0; i < 3000; i++) {
    const host = Array.from({ length: 2 + Math.floor(rand() * 3) }, () => labels[Math.floor(rand() * labels.length)]).join(".");
    const inject = shouldInject({ hostname: host, adapterId: null, prefs });
    // 不变量：注入 ⟺ host 是 example.com 或其子域名
    assert.equal(inject, host === "example.com" || host.endsWith(".example.com"), host);
  }
});

test("自定义域名归一化：协议/路径/通配/端口剥离，非法拒绝", () => {
  assert.equal(normalizeHostname("example.com"), "example.com");
  assert.equal(normalizeHostname("https://Example.COM/path?q=1"), "example.com");
  assert.equal(normalizeHostname("*.example.com"), "example.com");
  assert.equal(normalizeHostname("example.com:8443"), "example.com");
  assert.equal(normalizeHostname("localhost"), "localhost");
  for (const bad of ["", " ", "nodot", "exa mple.com", "*.com", "http://", "-bad.com", "a..b.com", "*.*.com"]) {
    assert.equal(normalizeHostname(bad), null, bad);
  }
  assert.equal(customSitePattern("example.com"), "https://example.com/*");
  assert.equal(customScriptId("example.com"), customScriptId("example.com"));
  assert.notEqual(customScriptId("a.com"), customScriptId("b.com"));
  assert.ok(isCustomSiteHost("www.example.com", ["example.com"]));
  assert.ok(!isCustomSiteHost("notexample.com", ["example.com"]));
});

test("设置迁移：旧数据/损坏数据逐项回退，自定义站点归一化去重", () => {
  assert.deepEqual(migrateExtPrefs(null), defaultExtPrefs());
  assert.deepEqual(migrateExtPrefs("not json"), defaultExtPrefs());
  assert.deepEqual(migrateExtPrefs(42), defaultExtPrefs());
  const migrated = migrateExtPrefs({
    entryMode: "icon-only",
    closeOnOutside: false,
    disabledSites: ["claude", "claude", 7],
    customSites: ["https://Example.com/x", "bad host", "example.com"],
    unknownField: true,
  });
  assert.equal(migrated.entryMode, "icon-only");
  assert.equal(migrated.closeOnOutside, false);
  assert.deepEqual(migrated.disabledSites, ["claude"]);
  assert.deepEqual(migrated.customSites, ["example.com"]);
  // 开关/增删纯函数不改原对象
  const base = defaultExtPrefs();
  const off = toggleSiteDisabled(base, "kimi");
  assert.deepEqual(base.disabledSites, []);
  assert.deepEqual(toggleSiteDisabled(off, "kimi").disabledSites, []);
  const added = addCustomSite(base, "https://foo.bar/x");
  assert.deepEqual(added.customSites, ["foo.bar"]);
  assert.deepEqual(removeCustomSite(added, "foo.bar").customSites, []);
});

test("入口形态吸附三模式：图标+文字/仅图标/自定义站点位置持久化口径一致", () => {
  const viewport = { width: 1280, height: 800 };
  for (const size of [{ width: 96, height: 32 }, { width: 40, height: 40 }]) {
    const left = snapEntryPosition({ left: 100, top: 300 }, size, viewport);
    assert.equal(left.side, "left");
    assert.equal(left.left, 12);
    const right = snapEntryPosition({ left: 1100, top: 300 }, size, viewport);
    assert.equal(right.side, "right");
    assert.equal(right.left, viewport.width - size.width - 12);
    // 不变量：吸附后入口完整在视口内
    for (const pos of [left, right]) {
      assert.ok(pos.left >= 0 && pos.left + size.width <= viewport.width);
      assert.ok(pos.top >= 0 && pos.top + size.height <= viewport.height);
    }
  }
});

test("入口右键快捷菜单模型：快捷区直填上限 8 + 新增/设置/形态切换", () => {
  const cards = Array.from({ length: 12 }, (_, i) => ({ id: `c${i}`, title: `卡${i}` }));
  const items = buildQuickMenu({ quickCards: cards, entryMode: "icon-text" });
  assert.equal(items.filter((i) => i.kind === "card").length, 8);
  assert.ok(items.some((i) => i.id === "new"));
  assert.ok(items.some((i) => i.id === "settings"));
  assert.ok(items.some((i) => i.id === "toggle-entry-mode" && i.label.includes("仅图标")));
  const empty = buildQuickMenu({ quickCards: [], entryMode: "icon-only" });
  assert.equal(empty.filter((i) => i.kind === "separator").length, 0);
  assert.ok(empty.some((i) => i.label.includes("图标+文字")));
});

test("键盘快捷键 Alt+Shift+P：组合严格匹配", () => {
  assert.ok(isToggleShortcut({ key: "P", altKey: true, shiftKey: true }));
  assert.ok(isToggleShortcut({ key: "p", altKey: true, shiftKey: true }));
  assert.ok(!isToggleShortcut({ key: "p", altKey: true }));
  assert.ok(!isToggleShortcut({ key: "p", shiftKey: true }));
  assert.ok(!isToggleShortcut({ key: "p", altKey: true, shiftKey: true, ctrlKey: true }));
  assert.ok(!isToggleShortcut({ key: "o", altKey: true, shiftKey: true }));
});

test("{{$selection}} 选区宏：自动带选区、无选区为空、不弹窗", () => {
  assert.equal(applySelectionMacro("改写：{{$selection}}", "原文"), "改写：原文");
  assert.equal(applySelectionMacro("改写：{{$selection}}", ""), "改写：");
  assert.equal(applySystemMacros("{{$selection}} {{$date}}", new Date(2026, 0, 2), "选区"), "选区 2026-01-02");
  assert.equal(fillVariables("{{主题}} {{$selection}}", { 主题: "周报" }, new Date(), "片段"), "周报 片段");
  // 选区宏不是需填写变量
  assert.deepEqual(promptableVariables("{{$selection}} {{主题}}").map((v) => v.name), ["主题"]);
});

test("邮件导出 mailto：主题/摘要预填、正文截断、特殊字符编码", () => {
  const url = buildMailto({ cardCount: 42, categoryCount: 9, version: "3.3.0" });
  assert.ok(url.startsWith("mailto:?subject="));
  assert.ok(decodeURIComponent(url).includes("42"));
  assert.ok(decodeURIComponent(url).includes("附"));
  const capped = buildMailto({ cardCount: 1, categoryCount: 1, version: "3.3.0", bodyLimit: 10 });
  const body = decodeURIComponent(capped.split("&body=")[1]);
  assert.ok(body.length <= 10);
});

test("卡片列表删旧填入/追加按钮，单击路径保留；子界面返回+X 齐全", () => {
  const state = {
    cards: [{ id: "c1", title: "测试卡", prompt: "正文{{主题}}", categoryId: "cat_all", tags: [] }],
    categories: [{ id: "cat_all", name: "全部", builtin: "all" }],
    links: [],
  };
  const html = cardListHtml(state, state.cards, { insertLabel: "填入", favoriteIds: new Set() });
  assert.ok(!html.includes("pb-card-actions"), "旧按钮区应删除");
  assert.ok(!html.includes('data-action="append"'), "卡片追加按钮应删除");
  assert.ok(html.includes('data-action="fill"'), "单击填入路径保留");

  const vars = variableFormHtml(state.cards[0], [{ name: "主题", kind: "text" }], {}, "正文{{主题}}", { insertLabel: "填入" });
  assert.ok(vars.includes('data-action="back"') && vars.includes('data-action="close-panel"'));
  assert.ok(vars.includes('data-action="vars-fill"') && vars.includes('data-action="vars-append"'), "变量底部填入主+追加次");
  const preview = previewHtml(state, state.cards[0], "填入", {});
  assert.ok(preview.includes('data-action="back"') && preview.includes('data-action="close-panel"'));
  assert.ok(preview.includes('data-action="preview-replace"') && preview.includes('data-action="preview-append"'));
  const editor = editorHtml(state, null, {});
  assert.ok(editor.includes('data-action="back"') && editor.includes('data-action="close-panel"'));
  const settings = settingsHtml({ sites: [], customSites: [] });
  assert.ok(settings.includes('data-action="back"') && settings.includes('data-action="close-panel"'));
  // 设置五组每项唯一：导出 MD 只出现一次
  assert.equal(settings.split('data-action="export-md"').length - 1, 1);
  assert.equal(settings.split('data-action="toggle-close-outside"').length - 1, 1);
});
