// panel-gap.test.ts — v3.2.3 功能补齐纯逻辑单测：手势判定、收藏夹视图、
// 分类可删口径、设置/预览/最近删除/多标签渲染。
import { test } from "node:test";
import assert from "node:assert/strict";

import { bootstrapState } from "../../src/core/bootstrap.ts";
import {
  categoryDeletable,
  categoryRailHtml,
  folderLinkCount,
  linksForBookmarkView,
  previewHtml,
  pullRefreshShouldTrigger,
  recentDeletedHtml,
  settingsHtml,
  sheetDragShouldClose,
  swipeOutcome,
  tagChipsHtml,
} from "../src/panel-view.ts";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? (map.get(k) as string) : null),
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

test("手势判定：滑动过半执行、轻滑露出、滑回取消；下滑/下拉阈值", () => {
  assert.equal(swipeOutcome(61), "favorite");
  assert.equal(swipeOutcome(-91), "delete");
  assert.equal(swipeOutcome(40), "reveal-left");
  assert.equal(swipeOutcome(-40), "reveal-right");
  assert.equal(swipeOutcome(10), "cancel");
  assert.equal(swipeOutcome(-10), "cancel");
  assert.equal(sheetDragShouldClose(81), true);
  assert.equal(sheetDragShouldClose(80), false);
  assert.equal(pullRefreshShouldTrigger(65), true);
  assert.equal(pullRefreshShouldTrigger(64), false);
});

test("收藏夹视图：根=全部、文件夹含子级、计数含子级", () => {
  const store = bootstrapState(memoryStorage());
  store.importBookmarks({
    folders: [["AI"], ["AI", "图像"]],
    links: [
      { title: "ChatGPT", url: "https://chatgpt.com/", folderPath: ["AI"] },
      { title: "MJ", url: "https://midjourney.com/", folderPath: ["AI", "图像"] },
      { title: "根链接", url: "https://example.com/", folderPath: [] },
    ],
    duplicateInFile: 0,
    skippedInvalid: 0,
  } as any);
  const state: any = store.state;
  const ai = state.categories.find((c: any) => c.kind === "bookmark-folder" && c.name === "AI");
  assert.ok(ai);
  assert.equal(linksForBookmarkView(state, null).length, 3);
  assert.equal(linksForBookmarkView(state, ai.id).length, 2);
  assert.equal(folderLinkCount(state, ai.id), 2);
});

test("分类可删口径：内置快捷/全部/新导入不可删，预置与自定义可删，收藏夹文件夹不走此路", () => {
  assert.equal(categoryDeletable({ builtin: "quick" }), false);
  assert.equal(categoryDeletable({ builtin: "all" }), false);
  assert.equal(categoryDeletable({ builtin: "import" }), false);
  assert.equal(categoryDeletable({ builtin: "primary" }), true);
  assert.equal(categoryDeletable({}), true);
  assert.equal(categoryDeletable({ kind: "bookmark-folder" }), false);
  assert.equal(categoryDeletable(null), false);
});

test("分类栏含图像提示词外链与收藏夹根节点；隐藏开关生效", () => {
  const store = bootstrapState(memoryStorage());
  store.importBookmarks({
    folders: [["AI"]],
    links: [{ title: "ChatGPT", url: "https://chatgpt.com/", folderPath: ["AI"] }],
    duplicateInFile: 0,
    skippedInvalid: 0,
  } as any);
  const rail = categoryRailHtml(store.state, "cat_all");
  assert.ok(rail.includes("https://prompt.newzone.top/zh"));
  assert.ok(rail.includes("浏览器收藏夹"));
  const hidden = categoryRailHtml(store.state, "cat_all", { bookmarksHidden: true } as any);
  assert.ok(!hidden.includes("浏览器收藏夹"));
});

test("多标签 chips：多选高亮与清除入口", () => {
  const html = tagChipsHtml(["a", "b", "c"], new Set(["a", "c"]) as any);
  assert.equal((html.match(/pb-tag active/g) || []).length, 2);
  assert.ok(html.includes("清除") || html.includes("×"));
});

test("预览三选一与最近删除剩余天数渲染", () => {
  const store = bootstrapState(memoryStorage());
  const card = store.state.cards[0];
  const preview = previewHtml(store.state, card, "填入", { dirty: true } as any);
  assert.ok(preview.includes("本次有效"));
  assert.ok(preview.includes("覆盖保存"));
  assert.ok(preview.includes("另存为新卡"));

  store.removeCard(card.id);
  const now = Date.now();
  const deleted = recentDeletedHtml(store.state, { now });
  assert.ok(deleted.includes("90") || deleted.includes("剩余"));
});

test("设置页：同步卡置顶+通用/数据/关于（邮件并入数据）+ 双仓链接", () => {
  const html = settingsHtml({
    locale: "zh",
    snapshots: [],
    sites: [{ id: "chatgpt", name: "ChatGPT", enabled: true }],
    customSites: ["example.com"],
    sync: {
      color: "green", message: "已同步", paired: true,
      dshBaseUrl: "http://127.0.0.1:3080", githubEnabled: true,
      githubOwner: "", githubRepo: "", hasGithubToken: false,
    },
  } as any);
  for (const group of ["sync", "general", "data", "about"]) {
    assert.ok(html.includes(`data-setting-group="${group}"`), `缺分组 ${group}`);
  }
  assert.equal((html.match(/data-setting-group=/g) || []).length, 4, "设置应恰为四组（邮件并入数据）");
  assert.ok(html.indexOf('data-setting-group="sync"') < html.indexOf('data-setting-group="general"'), "同步卡置顶");
  for (const label of ["通用", "站点", "数据", "同步", "邮件备份", "关于"]) {
    assert.ok(html.includes(label), `缺文案 ${label}`);
  }
  assert.ok(html.includes("English"));
  assert.ok(html.includes("3.5.1"));
  assert.ok(html.includes('data-action="sync-pair"'), "已配对时高级区应有重新配对入口");
  assert.ok(html.includes('data-action="sync-now"'), "应有立即同步入口");
  assert.ok(html.includes('data-action="sync-github-save"'), "GitHub 开时应有备份入口");
  assert.ok(html.includes("releases"));
  assert.ok(html.includes("promptbox-browser"), "关于应链独立仓");
  assert.ok(html.includes('data-action="mail-export"'));
  assert.ok(html.includes("example.com"));
  // 每项只出现一次（去重）：导入按钮唯一
  assert.equal(html.split('data-action="import"').length - 1, 1);
});
