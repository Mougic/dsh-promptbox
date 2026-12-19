// stage2.test.ts — 阶段2 扩展侧：窗口化/图标 sprite/键盘帮助字数/设置新项/内联偏好
// INV-81 列表窗口化与图标减 DOM；INV-84 键盘选卡/帮助/字数与 DSH 对齐。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cardListHtml, editorHtml, helpHtml, iconSvg, ICON_SPRITE_HTML, settingsHtml, variableFormHtml,
} from "../src/panel-view.ts";
import { defaultExtPrefs, migrateExtPrefs } from "../src/ext-prefs.ts";
import { SITE_ADAPTERS } from "../src/sites.ts";

function synthState(n: number) {
  const cards = Array.from({ length: n }, (_, i) => ({
    id: "c" + i, title: "标题 " + i, prompt: "正文 summary " + i,
    categoryId: "cat_all", tags: ["通用"], badges: ["徽标"], order: i * 100,
  }));
  return {
    state: { cards, categories: [{ id: "cat_all", name: "全部", builtin: "all", order: 0 }], links: [] },
    cards,
  };
}

test("INV-81 窗口化：1000 卡只渲染一页并提示总数，小列表全量", () => {
  const { state, cards } = synthState(1000);
  const html = cardListHtml(state, cards, {
    insertLabel: "填入", favoriteIds: new Set(), limit: 60, activeIndex: 2,
  });
  assert.equal((html.match(/class="pb-swipe"/g) || []).length, 60);
  assert.ok(html.includes("data-window-more"));
  assert.ok(html.includes("60 / 1000"));
  assert.ok(html.includes('data-index="2"'));
  assert.ok(html.includes("is-active"), "键盘高亮在场");
  const small = synthState(5);
  const full = cardListHtml(small.state, small.cards, { insertLabel: "填入", favoriteIds: new Set(), limit: 60 });
  assert.equal((full.match(/class="pb-swipe"/g) || []).length, 5);
  assert.ok(!full.includes("data-window-more"));
});

test("INV-81 图标 sprite：路径只定义一次，每卡图标只剩 use 节点", () => {
  assert.ok(ICON_SPRITE_HTML.includes('<symbol id="pb-i-eye"'));
  assert.ok(ICON_SPRITE_HTML.includes("<path"));
  const one = iconSvg("eye", 16);
  assert.ok(one.includes('<use href="#pb-i-eye"/>'));
  assert.ok(!one.includes("<path"), "单图标不再内联路径");
  assert.equal(iconSvg("不存在的图标"), "");
  const { state, cards } = synthState(60);
  const html = cardListHtml(state, cards, { insertLabel: "填入", favoriteIds: new Set(), limit: 60 });
  assert.equal((html.match(/<path/g) || []).length, 0, "列表 HTML 无内联路径");
  assert.ok((html.match(/<use /g) || []).length >= 60 * 4);
});

test("INV-84 帮助 sheet 与字数：编辑/预览带字数，变量表单标必填", () => {
  const help = helpHtml({ locale: "zh" });
  assert.ok(help.includes("使用说明"));
  assert.ok(help.includes("{cursor}"));
  assert.ok(help.includes("内联") || help.includes("触发词"));
  const { state } = synthState(1);
  const editor = editorHtml(state, null, { locale: "zh", prefill: { prompt: "中文ab" } });
  assert.ok(editor.includes("data-char-count"));
  assert.ok(editor.includes("4 字"));
  const form = variableFormHtml(
    { id: "x", title: "卡" },
    [
      { name: "主题", kind: "text", required: true },
      { name: "备注", kind: "text" },
    ],
    {},
    "主题 {{主题!}} 备注 {{备注}}",
    { locale: "zh" },
  );
  assert.ok(form.includes('data-required="1"'));
  assert.ok(form.includes("pb-required"));
});

test("设置新项：内联/Profile/重复检测开关与触发词输入在场", () => {
  const html = settingsHtml({
    locale: "zh",
    inlineEnabled: true, inlineTrigger: "//",
    profileEnabled: false, profilePrefix: "", duplicateCheck: false,
    sites: SITE_ADAPTERS.map((s) => ({ id: s.id, name: s.name, enabled: true })),
  });
  for (const action of ["toggle-inline", "toggle-profile", "toggle-duplicate-check"]) {
    assert.ok(html.includes(`data-action="${action}"`), action);
  }
  assert.ok(html.includes('id="pb-inline-trigger"'));
  assert.ok(html.includes('id="pb-profile-prefix"'));
  assert.ok(html.includes("内联唤起") || html.includes("输入框内联唤起"));
});

test("内联偏好迁移：旧数据补默认、坏触发词回退 //、开关逐项回退", () => {
  assert.deepEqual(migrateExtPrefs(null), defaultExtPrefs());
  const old = migrateExtPrefs({ entryMode: "icon-only", closeOnOutside: false });
  assert.equal(old.inlineEnabled, true);
  assert.equal(old.inlineTrigger, "//");
  assert.equal(old.profileEnabled, false);
  assert.equal(old.duplicateCheck, false);
  const custom = migrateExtPrefs({
    inlineEnabled: false, inlineTrigger: "@@", profileEnabled: true,
    profilePrefix: "前缀", duplicateCheck: true,
  });
  assert.equal(custom.inlineEnabled, false);
  assert.equal(custom.inlineTrigger, "@@");
  assert.equal(custom.profilePrefix, "前缀");
  assert.equal(migrateExtPrefs({ inlineTrigger: "a b" }).inlineTrigger, "//");
  assert.equal(migrateExtPrefs({ inlineTrigger: "" }).inlineTrigger, "//");
});

test("七站点适配口径不变：7 站点均有输入框候选（内联唤起同口径）", () => {
  assert.equal(SITE_ADAPTERS.length, 7);
  for (const site of SITE_ADAPTERS) {
    assert.ok(site.composerSelectors.length > 0, site.id);
    assert.ok(site.hosts.length > 0, site.id);
  }
});
