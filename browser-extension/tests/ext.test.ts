// ext.test.ts — 浏览器扩展线单测：站点适配、存储镜像、首装预置、
// 导入导出透传、面板纯视图、模拟 DOM 填入（选区替换/全量/追加/剪贴板兜底）。
// 沙盒无真实登录站点：这里是模拟 DOM 实测，真实 7 站点效果待真机验证。
import { test } from "node:test";
import assert from "node:assert/strict";

import { SITE_ADAPTERS, ALL_MATCHES, adapterForHost } from "../src/sites.ts";
import { ExtStorageMirror, type ExtStorageApi } from "../src/storage.ts";
import { bootstrapState } from "../../src/core/bootstrap.ts";
import { KEYS } from "../../src/core/store.ts";
import { parseMarkdown } from "../../src/core/transfer.ts";
import { snapshotComposerSelection } from "../../src/client/dom.ts";
import { fillVariables, parseVariables } from "../../src/client/logic.ts";
import {
  categoryDepth,
  exportExtJson,
  exportExtMarkdown,
  importIntoStore,
  parseImportFile,
  safeCategoryUrl,
} from "../src/transfer-ext.ts";
import { attemptInsert, decideEntryMode, findSiteComposer, recheckInserted } from "../src/inject.ts";
import { cardListHtml, categoryRailHtml, variableFormHtml } from "../src/panel-view.ts";

// ---------- 假扩展存储 ----------
function fakeApi(initial: Record<string, any> = {}) {
  const data = new Map(Object.entries(initial));
  const listeners: Array<(changes: any) => void> = [];
  const api: ExtStorageApi = {
    getAll: async () => Object.fromEntries(data),
    set: async (items) => {
      const changes: any = {};
      for (const [k, v] of Object.entries(items)) {
        changes[k] = { oldValue: data.get(k), newValue: v };
        data.set(k, v);
      }
      for (const fn of listeners) fn(changes);
    },
    remove: async (keys) => {
      for (const k of keys) data.delete(k);
    },
    onChanged: (cb) => listeners.push(cb),
  };
  return { api, data };
}

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? (map.get(k) as string) : null),
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    map,
  };
}

// ---------- 站点适配器 ----------
test("7 站点适配器齐全，域名匹配正确，未知站点不注入", () => {
  assert.equal(SITE_ADAPTERS.length, 7);
  assert.deepEqual(
    SITE_ADAPTERS.map((s) => s.id),
    ["chatgpt", "claude", "gemini", "deepseek", "doubao", "kimi", "tongyi"],
  );
  assert.equal(adapterForHost("chatgpt.com")?.id, "chatgpt");
  assert.equal(adapterForHost("chat.openai.com")?.id, "chatgpt");
  assert.equal(adapterForHost("claude.ai")?.id, "claude");
  assert.equal(adapterForHost("gemini.google.com")?.id, "gemini");
  assert.equal(adapterForHost("chat.deepseek.com")?.id, "deepseek");
  assert.equal(adapterForHost("www.doubao.com")?.id, "doubao");
  assert.equal(adapterForHost("www.kimi.com")?.id, "kimi");
  assert.equal(adapterForHost("kimi.moonshot.cn")?.id, "kimi");
  assert.equal(adapterForHost("tongyi.aliyun.com")?.id, "tongyi");
  assert.equal(adapterForHost("www.qianwen.com")?.id, "tongyi");
  assert.equal(adapterForHost("example.com"), null);
  assert.equal(adapterForHost(""), null);
  for (const site of SITE_ADAPTERS) {
    assert.ok(site.composerSelectors.length >= 2, `${site.id} 应有多个输入框候选`);
    assert.equal(site.matches.length, site.hosts.length);
  }
  assert.equal(ALL_MATCHES.length, 10); // 7 站点，其中 ChatGPT/Kimi/通义各双域名（2+1+1+1+1+2+2）
});

// ---------- 存储镜像 + 首装预置 ----------
test("首装注入 35 张预置并落盘；重开不重复注入，删预置不复活", async () => {
  const { api, data } = fakeApi();
  const mirror = await ExtStorageMirror.load(api);
  const store = bootstrapState(mirror);
  assert.equal((store as any).presetInjected, true);
  const active = store.state.cards.filter((c: any) => !c.deletedAt);
  assert.equal(active.length, 35);
  // 异步落盘后主键存在
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(data.has(KEYS.state));

  // 删除一张预置后重开：不复活、不重复注入
  const victim = active[0];
  store.removeCard(victim.id);
  await new Promise((r) => setTimeout(r, 10));
  const mirror2 = await ExtStorageMirror.load(api);
  const store2 = bootstrapState(mirror2);
  assert.equal((store2 as any).presetInjected, false);
  assert.equal(store2.state.cards.filter((c: any) => !c.deletedAt).length, 34);
});

test("存储镜像：跨页变更同步回镜像，自己写入的回声忽略", async () => {
  const { api } = fakeApi({ k1: "v1" });
  const mirror = await ExtStorageMirror.load(api);
  assert.equal(mirror.getItem("k1"), "v1");
  const seen: string[] = [];
  mirror.onExternalChange((k) => seen.push(k));
  mirror.setItem("k2", "v2");
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(seen, []); // 回声不触发
  await api.set({ k1: "v1-new" }); // 模拟其他页面写入
  assert.equal(mirror.getItem("k1"), "v1-new");
  assert.deepEqual(seen, ["k1"]);
});

// ---------- 导入导出透传 ----------
function seededStore() {
  return bootstrapState(memoryStorage());
}

test("JSON 导出/导入：parentId/url 透传，parentId 按分类名重映射", () => {
  const source = seededStore();
  const parent = source.addCategory("父分类") as any;
  parent.url = "https://example.com/parent";
  const child = source.addCategory("子分类") as any;
  child.parentId = parent.id;
  child.url = "https://example.com/child";
  source.addCard({ title: "透传测试卡", prompt: "正文", categoryId: child.id, tags: [] });
  source.save();

  const json = exportExtJson(source.state);
  assert.ok(json.includes("parentId") && json.includes("https://example.com/child"));

  // 目标库已有同名分类但 id 不同：parentId 应重映射到目标父分类 id
  const target = seededStore();
  const targetParent = target.addCategory("父分类") as any;
  const parsed = parseImportFile(json);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  importIntoStore(target, parsed.data, "merge");
  const importedChild = target.state.categories.find((c: any) => c.name === "子分类") as any;
  assert.ok(importedChild);
  assert.equal(importedChild.parentId, targetParent.id);
  assert.equal(importedChild.url, "https://example.com/child");
  assert.equal((targetParent as any).url, "https://example.com/parent");
});

test("Markdown 导出：分类元数据行被 DSH core 解析忽略，扩展导入可读回 parentId/url", () => {
  const source = seededStore();
  const parent = source.addCategory("MD父类") as any;
  const child = source.addCategory("MD子类") as any;
  child.parentId = parent.id;
  child.url = "https://example.com/md";
  source.addCard({ title: "MD卡", prompt: "MD正文", categoryId: child.id, tags: [] });
  source.save();

  const md = exportExtMarkdown(source.state);
  assert.ok(md.includes("promptbox:categories"));
  // DSH 插件本体解析器：元数据行不干扰卡片解析
  const coreParsed = parseMarkdown(md);
  assert.ok(coreParsed.cards.some((c: any) => c.title === "MD卡" && c.prompt.includes("MD正文")));

  const target = seededStore();
  const parsed = parseImportFile(md);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  importIntoStore(target, parsed.data, "merge");
  const importedChild = target.state.categories.find((c: any) => c.name === "MD子类") as any;
  const importedParent = target.state.categories.find((c: any) => c.name === "MD父类") as any;
  assert.equal(importedChild.parentId, importedParent.id);
  assert.equal(importedChild.url, "https://example.com/md");
});

test("skill 格式导入：custom-cards 数组与 presets 对象均可导入", () => {
  const store = seededStore();
  const custom = JSON.stringify([
    { id: "skill_1", categoryId: "cat_write", title: "skill卡", prompt: "skill正文", tags: ["t1"] },
  ]);
  const parsed = parseImportFile(custom);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.data.kind, "skill-array");
  const result = importIntoStore(store, parsed.data, "merge");
  assert.equal(result.added, 1);
  assert.ok(store.state.cards.some((c: any) => c.title === "skill卡"));

  const bad = parseImportFile("{not json");
  assert.equal(bad.ok, false);
  assert.equal(parseImportFile("").ok, false);
});

test("categoryDepth 环保护与 safeCategoryUrl 协议校验", () => {
  const cats = [
    { id: "a", name: "a" },
    { id: "b", name: "b", parentId: "a" },
    { id: "c", name: "c", parentId: "b" },
    { id: "x", name: "x", parentId: "y" },
    { id: "y", name: "y", parentId: "x" },
  ];
  assert.equal(categoryDepth(cats[2], cats), 2);
  assert.ok(categoryDepth(cats[3], cats) <= 5);
  assert.equal(safeCategoryUrl({ url: "https://example.com" }), "https://example.com");
  assert.equal(safeCategoryUrl({ url: "javascript:alert(1)" }), null);
  assert.equal(safeCategoryUrl({}), null);
});

// ---------- 面板纯视图 ----------
test("面板视图：分类缩进+链接、卡片 XSS 转义、变量表单默认值/单选", () => {
  const store = seededStore();
  const parent = store.addCategory("视图父类") as any;
  const child = store.addCategory("视图子类") as any;
  child.parentId = parent.id;
  child.url = "https://example.com/view";
  const rail = categoryRailHtml(store.state, "cat_all");
  assert.ok(rail.includes("padding-left:24px")); // depth 1 → 10+14
  assert.ok(rail.includes('href="https://example.com/view"'));

  const evil = { id: "pp_evil", title: "<script>alert(1)</script>", prompt: "<b>x</b>", categoryId: "cat_all", tags: [], badges: [] };
  const list = cardListHtml(store.state, [evil], { insertLabel: "填入", favoriteIds: new Set() });
  assert.ok(!list.includes("<script>alert"));
  assert.ok(list.includes("&lt;script&gt;"));

  const prompt = "主题{{主题=默认主题}} 风格{{风格=[简洁|详细]}} 日期{{$date}}";
  const specs = parseVariables(prompt).filter((v) => v.kind !== "macro");
  const form = variableFormHtml({ id: "pp_1", title: "变量卡" }, specs, {});
  assert.ok(form.includes('value="默认主题"'));
  assert.ok(form.includes("<option"));
  const filled = fillVariables(prompt, { 主题: "AI" }, new Date(2026, 11, 16, 10, 30));
  assert.equal(filled, "主题AI 风格简洁 日期2026-12-16");
});

// ---------- 模拟 DOM 填入 ----------
function fakeTextarea(value: string, selStart = -1, selEnd = -1) {
  const el: any = {
    tagName: "TEXTAREA",
    value,
    selectionStart: selStart,
    selectionEnd: selEnd,
    disabled: false,
    readOnly: false,
    events: [] as string[],
    focus() {},
    closest: () => null,
    getBoundingClientRect: () => ({ width: 400, height: 60, top: 500 }),
    setSelectionRange(a: number, b: number) {
      el.selectionStart = a;
      el.selectionEnd = b;
    },
    setRangeText(text: string, start: number, end: number) {
      el.value = el.value.slice(0, start) + text + el.value.slice(end);
      el.selectionStart = el.selectionEnd = start + text.length;
    },
    dispatchEvent(e: any) {
      el.events.push(e.type);
      return true;
    },
  };
  return el;
}

test("填入语义：手动选区只换选区、无选区全量替换、追加到末尾", async () => {
  // 手动选中 "world" → 只替换选区
  const el1 = fakeTextarea("hello world", 6, 11);
  const composer1 = { el: el1, kind: "textarea" as const };
  const snap = snapshotComposerSelection(composer1 as any);
  assert.equal(snap.manual, true);
  const r1 = await attemptInsert({ composer: composer1 as any, text: "PromptBox", mode: "replace", snapshot: snap });
  assert.equal(r1.via, "composer");
  assert.equal(el1.value, "hello PromptBox");
  assert.ok(el1.events.includes("input"));

  // 无选区（光标）→ 全量替换
  const el2 = fakeTextarea("旧内容", 1, 1);
  const composer2 = { el: el2, kind: "textarea" as const };
  const snap2 = snapshotComposerSelection(composer2 as any);
  assert.equal(snap2.manual, false);
  await attemptInsert({ composer: composer2 as any, text: "新提示词", mode: "replace", snapshot: snap2 });
  assert.equal(el2.value, "新提示词");

  // 追加：原文保留 + 换行分隔
  const el3 = fakeTextarea("已有草稿");
  await attemptInsert({ composer: { el: el3, kind: "textarea" } as any, text: "追加内容", mode: "append" });
  assert.equal(el3.value, "已有草稿\n追加内容");
});

test("降级：无输入框走剪贴板；填入被框架回滚时复检补剪贴板", async () => {
  let copied = "";
  const r = await attemptInsert({
    composer: null,
    text: "待粘贴文本",
    mode: "replace",
    copyFn: async (t) => {
      copied = t;
      return true;
    },
  });
  assert.equal(r.via, "clipboard");
  assert.equal(copied, "待粘贴文本");

  // 模拟框架回滚：填入后值被还原，复检应补剪贴板
  const el = fakeTextarea("原稿");
  let copied2 = "";
  const late = await recheckInserted({
    composer: { el, kind: "textarea" } as any,
    text: "被还原的提示词",
    existingBefore: "原稿",
    copyFn: async (t) => {
      copied2 = t;
      return true;
    },
  });
  assert.equal(late?.via, "clipboard");
  assert.equal(copied2, "被还原的提示词");

  // 内容仍在场：复检无事发生
  const el2 = fakeTextarea("已填入内容");
  const ok = await recheckInserted({
    composer: { el: el2, kind: "textarea" } as any,
    text: "已填入内容",
    copyFn: async () => true,
  });
  assert.equal(ok, null);
});

test("输入框定位：适配器选择器优先，全部落空返回 null 走浮层", () => {
  const adapter = SITE_ADAPTERS[0]; // chatgpt
  const editable: any = {
    tagName: "DIV",
    closest: () => null,
    getBoundingClientRect: () => ({ width: 500, height: 50, top: 600 }),
  };
  const doc: any = {
    querySelectorAll: (sel: string) =>
      sel === '#prompt-textarea[contenteditable="true"]' ? [editable] : [],
  };
  const found = findSiteComposer(doc, adapter);
  assert.equal(found?.el, editable);
  assert.equal(found?.kind, "editable");
  assert.equal(decideEntryMode(found, null), "anchored");

  const emptyDoc: any = { querySelectorAll: () => [] };
  assert.equal(findSiteComposer(emptyDoc, adapter), null);
  assert.equal(decideEntryMode(null, null), "floating");
});
