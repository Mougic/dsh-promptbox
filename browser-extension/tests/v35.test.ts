// v35.test.ts — v3.5.0 扩展端修复纯逻辑单测：设置五组+搜索、开关状态词、
// GitHub 关时不显示假成功、新建文案、标签多选交集、长按拖动判定、sheet 逐级退。
import { test } from "node:test";
import assert from "node:assert/strict";

import { bootstrapState } from "../../src/core/bootstrap.ts";
import { toggleTagSelection, visibleCards } from "../../src/client/logic.ts";
import { panelT } from "../src/panel-i18n.ts";
import {
  canDropCardOnCategory,
  canReorderCategory,
  categorySiblingIds,
  popSheetStack,
  pushSheetStack,
  reorderIds,
  settingsHtml,
  settingsItemMatches,
  stepReorderIds,
  syncDisplayState,
  tagChipsForDisplay,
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

const syncBase = {
  color: "green" as const,
  message: "GitHub 备份完成，已是最新",
  paired: false,
  dshBaseUrl: "http://127.0.0.1:3080",
  githubEnabled: false,
  githubOwner: "",
  githubRepo: "",
  hasGithubToken: false,
};

test("设置五组顺序：通用/数据/同步/邮件备份/关于；外观站点在通用内、邮件不在数据内", () => {
  const html = settingsHtml({
    locale: "zh",
    snapshots: [],
    sites: [{ id: "chatgpt", name: "ChatGPT", enabled: true }],
    customSites: [],
    sync: syncBase,
  });
  const order = ["general", "data", "sync", "mail", "about"].map((g) =>
    html.indexOf(`data-setting-group="${g}"`),
  );
  assert.ok(order.every((i) => i >= 0), "五组齐全");
  assert.deepEqual([...order].sort((a, b) => a - b), order, "五组顺序正确");
  const general = html.slice(order[0], order[1]);
  assert.ok(general.includes("外观") && general.includes("站点"), "外观/站点子标题归通用");
  assert.ok(general.includes('data-action="toggle-site"'), "站点开关归通用");
  const data = html.slice(order[1], order[2]);
  assert.ok(data.includes('data-action="import"') && data.includes('data-action="backup-now"'));
  assert.ok(data.includes('data-action="clear-user-cards"'), "危险操作归数据");
  assert.ok(!data.includes('data-action="mail-export"'), "邮件入口不在数据组");
  const sync = html.slice(order[2], order[3]);
  assert.ok(sync.includes('data-action="sync-pair"') && sync.includes('data-action="sync-github-toggle"'));
  const mail = html.slice(order[3], order[4]);
  assert.ok(mail.includes('data-action="mail-export"'), "邮件备份组放 mail-export");
  const about = html.slice(order[4]);
  assert.ok(about.includes("3.5.0") && about.includes("releases"), "关于组放版本/链接");
});

test("设置搜索：搜索框在场、行带 data-search、匹配为多词 AND", () => {
  const html = settingsHtml({ locale: "zh", snapshots: [], sites: [], customSites: [] });
  assert.ok(html.includes('data-settings-search'), "应有设置搜索框");
  assert.ok(html.includes("搜索设置"));
  assert.ok((html.match(/data-setting-item/g) || []).length >= 10, "设置行应可过滤");
  assert.ok(html.includes('data-search="github'), "行带双语关键词");
  assert.equal(settingsItemMatches("", "anything"), true);
  assert.equal(settingsItemMatches("github 备份", "github backup 备份 token"), true);
  assert.equal(settingsItemMatches("github 邮件", "github backup 备份"), false);
  assert.equal(settingsItemMatches("GITHUB", "github"), true, "大小写不敏感");
});

test("开关状态词：每个 switch 旁有开/关（英文 On/Off）", () => {
  const zh = settingsHtml({
    locale: "zh",
    snapshots: [],
    sites: [
      { id: "a", name: "A站", enabled: true },
      { id: "b", name: "B站", enabled: false },
    ],
    customSites: [],
    bookmarksHidden: true,
    closeOnOutside: false,
    sync: syncBase,
  });
  const switches = (zh.match(/role="switch"/g) || []).length;
  const states = (zh.match(/pb-switch-state/g) || []).length;
  assert.ok(switches >= 5);
  assert.equal(states, switches, "每个开关都有状态词");
  assert.ok(zh.includes('pb-switch-state is-on">开<'));
  assert.ok(zh.includes('pb-switch-state">关<'));
  const en = settingsHtml({ locale: "en", snapshots: [], sites: [], customSites: [], sync: syncBase });
  assert.ok(en.includes(">On<") || en.includes(">Off<"));
});

test("GitHub 备份关时状态行不显示已同步假成功", () => {
  // 未配对 + GitHub 关 + 历史 GitHub 成功文案：灰点 + 中性文案
  const off = syncDisplayState(syncBase, "zh");
  assert.equal(off.color, "gray");
  assert.ok(!off.message.includes("备份完成"));
  assert.ok(off.message.includes("GitHub 备份已关闭"));
  // 已配对 + GitHub 关 + 历史 GitHub 文案：不绿、降级等待文案
  const paired = syncDisplayState({ ...syncBase, paired: true }, "zh");
  assert.notEqual(paired.color, "green");
  assert.ok(!paired.message.includes("备份完成"));
  // 已配对 + 本地同步真实成功 + GitHub 关：保留绿但标注 GitHub 已关闭
  const local = syncDisplayState(
    { ...syncBase, paired: true, message: "本地同步完成，已是最新" },
    "zh",
  );
  assert.equal(local.color, "green");
  assert.ok(local.message.includes("本地同步完成"));
  assert.ok(local.message.includes("GitHub 备份已关闭"));
  // GitHub 开时原样显示
  const on = syncDisplayState({ ...syncBase, githubEnabled: true }, "zh");
  assert.equal(on.message, "GitHub 备份完成，已是最新");
  // 渲染层同样守卫
  const html = settingsHtml({ locale: "zh", snapshots: [], sites: [], customSites: [], sync: syncBase });
  assert.ok(!html.includes("GitHub 备份完成"), "设置页不得渲染假成功文案");
  assert.ok(html.includes("⚪"), "未配对且 GitHub 关应灰点");
});

test("新建文案：按钮与编辑器标题均为「新建 / New」", () => {
  assert.equal(panelT("zh")("newCard"), "＋ 新建");
  assert.equal(panelT("zh")("newCardTitle"), "新建");
  assert.equal(panelT("en")("newCard"), "＋ New");
  assert.equal(panelT("en")("newCardTitle"), "New");
});

test("标签多选：连续点选不互斥、已选可取消、交集（AND）过滤", () => {
  // 连续点选两个标签：第二个不顶掉第一个（菜单不关闭、chips 常驻列表）
  let selected = toggleTagSelection([], "写作");
  selected = toggleTagSelection(selected, "翻译");
  assert.deepEqual(selected, ["写作", "翻译"]);
  // 再点已选取消，只取消该个
  selected = toggleTagSelection(selected, "写作");
  assert.deepEqual(selected, ["翻译"]);

  const store = bootstrapState(memoryStorage());
  const cat = store.addCategory("标签测试");
  store.addCard({ title: "双标签", prompt: "a", categoryId: cat.id, tags: ["写作", "翻译"] });
  store.addCard({ title: "单标签", prompt: "b", categoryId: cat.id, tags: ["写作"] });
  store.addCard({ title: "无标签", prompt: "c", categoryId: cat.id, tags: [] });
  const both = visibleCards(store.state, {
    categoryId: cat.id, query: "", tag: "", tags: ["写作", "翻译"],
  });
  assert.deepEqual(both.map((c: any) => c.title), ["双标签"], "多标签为交集");
  const one = visibleCards(store.state, {
    categoryId: cat.id, query: "", tag: "", tags: ["写作"],
  });
  assert.equal(one.length, 2);

  // chips 已选高亮 + aria-pressed，可点按取消
  const html = tagChipsHtml(["写作", "翻译", "代码"], new Set(["写作", "翻译"]));
  assert.equal((html.match(/pb-tag active/g) || []).length, 2);
  assert.equal((html.match(/aria-pressed="true"/g) || []).length, 2);
});

test("标签展示截断不吞已选：截断外的已选标签补回 chips", () => {
  const all = Array.from({ length: 30 }, (_, i) => `t${i}`);
  const shown = tagChipsForDisplay(all, new Set(["t29"]));
  assert.ok(shown.includes("t29"), "已选必须在场可取消");
  assert.equal(shown.length, 25);
});

test("拖动排序纯判定：reorderIds 前后落位、step 交换、非法原样", () => {
  assert.deepEqual(reorderIds(["a", "b", "c"], "a", "c", false), ["b", "c", "a"]);
  assert.deepEqual(reorderIds(["a", "b", "c"], "c", "a", true), ["c", "a", "b"]);
  assert.deepEqual(reorderIds(["a", "b"], "a", "a", true), ["a", "b"]);
  assert.deepEqual(reorderIds(["a", "b"], "x", "a", true), ["a", "b"]);
  assert.deepEqual(stepReorderIds(["a", "b", "c"], "b", -1), ["b", "a", "c"]);
  assert.deepEqual(stepReorderIds(["a", "b"], "a", -1), ["a", "b"], "到顶不再上移");
  assert.deepEqual(stepReorderIds(["a", "b"], "b", 1), ["a", "b"], "到底不再下移");
});

test("分类拖动只同级：同级集排除内置/收藏夹/异级，落点口径与 moveCard 一致", () => {
  const cats = [
    { id: "cat_quick", builtin: "quick", order: 0 },
    { id: "cat_all", builtin: "all", order: 1 },
    { id: "p1", builtin: "primary", order: 100 },
    { id: "c1", order: 200 },
    { id: "c2", order: 300 },
    { id: "sub1", parentId: "c1", order: 100 },
    { id: "sub2", parentId: "c1", order: 200 },
    { id: "folder", kind: "bookmark-folder", order: 100 },
    { id: "cat_import", builtin: "import", order: 999900 },
  ];
  assert.deepEqual(categorySiblingIds(cats, "c1"), ["p1", "c1", "c2"]);
  assert.deepEqual(categorySiblingIds(cats, "sub1"), ["sub1", "sub2"], "子级只与子级排");
  assert.deepEqual(categorySiblingIds(cats, "cat_quick"), [], "内置快捷不可拖");
  assert.equal(canReorderCategory({ builtin: "primary" }), true);
  assert.equal(canReorderCategory({ kind: "bookmark-folder" }), false);
  assert.equal(canDropCardOnCategory({ id: "c1" }), true);
  assert.equal(canDropCardOnCategory({ id: "cat_all", builtin: "all" }), false);
  assert.equal(canDropCardOnCategory({ kind: "bookmark-folder" }), false);
});

test("sheet 逐级退：子页→设置→列表，列表打开不压栈、同页不重复压", () => {
  type S = { kind: string; id?: string };
  const keyOf = (s: S) => (s.id ? `${s.kind}:${s.id}` : s.kind);
  let stack: S[] = [];
  stack = pushSheetStack(stack, { kind: "list" }, { kind: "settings" }, keyOf);
  assert.deepEqual(stack, [], "列表→设置不压栈，退回列表即可");
  stack = pushSheetStack(stack, { kind: "settings" }, { kind: "editor", id: "1" }, keyOf);
  assert.deepEqual(stack, [{ kind: "settings" }], "设置→子页压栈设置");
  const back1 = popSheetStack(stack);
  assert.deepEqual(back1.target, { kind: "settings" }, "子页退回设置，不关面板");
  const back2 = popSheetStack(back1.stack);
  assert.equal(back2.target, null, "设置再退回列表");
  const same = pushSheetStack([], { kind: "settings" }, { kind: "settings" }, keyOf);
  assert.deepEqual(same, [], "重复点设置不压栈");
});
