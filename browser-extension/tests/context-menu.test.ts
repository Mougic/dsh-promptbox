// context-menu.test.ts — 右键/长按菜单与页面右键存卡单测（mock chrome API）。
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  LONG_PRESS_MS,
  SAVE_SELECTION_MENU_ID,
  cardMenuItems,
  categoryMenuItems,
  clampMenuPosition,
  contextMenusApi,
  handleSaveSelectionClick,
  initContextMenus,
  longPressCancelled,
  longPressElapsed,
  registerSaveSelectionMenu,
  selectionCardDraft,
} from "../src/context-menu.ts";
import { ExtStorageMirror, type ExtStorageApi } from "../src/storage.ts";
import { bootstrapState } from "../../src/core/bootstrap.ts";
import { KEYS } from "../../src/core/store.ts";

test("卡片菜单项：预览/编辑/复制/收藏/固定/删除，状态文案随收藏与固定切换", () => {
  const plain = cardMenuItems({}, { favorited: false });
  assert.deepEqual(
    plain.filter((i) => !i.separator).map((i) => i.id),
    ["preview", "edit", "copy", "favorite", "pin", "delete"],
  );
  assert.equal(plain.find((i) => i.id === "favorite")?.label, "收藏到快捷区");
  assert.equal(plain.find((i) => i.id === "pin")?.label, "固定");
  assert.equal(plain.find((i) => i.id === "delete")?.danger, true);

  const active = cardMenuItems({ pinned: true }, { favorited: true });
  assert.equal(active.find((i) => i.id === "favorite")?.label, "取消收藏");
  assert.equal(active.find((i) => i.id === "pin")?.label, "取消固定");
});

test("分类菜单：有链接才有打开/复制，无链接返回空不拦截原生菜单", () => {
  assert.deepEqual(categoryMenuItems("https://example.com").map((i) => i.id), ["open-link", "copy-url"]);
  assert.deepEqual(categoryMenuItems(null), []);
});

test("菜单定位钳制：四角与超大菜单都不越界", () => {
  assert.deepEqual(clampMenuPosition(100, 100, 180, 200, 1280, 800), { left: 100, top: 100 });
  assert.deepEqual(clampMenuPosition(1270, 790, 180, 200, 1280, 800), { left: 1092, top: 592 });
  assert.deepEqual(clampMenuPosition(-50, -50, 180, 200, 1280, 800), { left: 8, top: 8 });
  // 菜单比视口还大（popup 小窗）：贴左上 margin
  assert.deepEqual(clampMenuPosition(300, 300, 500, 600, 400, 500), { left: 8, top: 8 });
  for (let i = 0; i < 200; i++) {
    const x = Math.random() * 2000 - 400;
    const y = Math.random() * 1400 - 300;
    const p = clampMenuPosition(x, y, 180, 220, 1280, 800);
    assert.ok(p.left >= 8 && p.left + 180 <= 1280 - 8 + 1, `left 越界 ${p.left}`);
    assert.ok(p.top >= 8 && p.top + 220 <= 800 - 8 + 1, `top 越界 ${p.top}`);
  }
});

test("长按判定：约 400ms 到点，移动超阈值取消", () => {
  assert.equal(LONG_PRESS_MS, 400);
  assert.equal(longPressElapsed(1000, 1399), false);
  assert.equal(longPressElapsed(1000, 1400), true);
  assert.equal(longPressCancelled(3, 4), false); // 5px 内不取消
  assert.equal(longPressCancelled(11, 0), true);
  assert.equal(longPressCancelled(8, 8), true); // 合位移超 10px
});

test("选区草稿：标题取首行截断、分类新导入、空选区返回 null", () => {
  const draft = selectionCardDraft("\n  帮我写周报  \n要求：简洁\n");
  assert.equal(draft?.title, "帮我写周报");
  assert.equal(draft?.prompt, "帮我写周报  \n要求：简洁");
  assert.equal(draft?.categoryId, "cat_import");

  const long = selectionCardDraft("x".repeat(80));
  assert.equal(long?.title.length, 41); // 40 + 省略号
  assert.ok(long?.title.endsWith("…"));

  assert.equal(selectionCardDraft(""), null);
  assert.equal(selectionCardDraft("  \n\t "), null);
});

function fakeChromeMenus() {
  const created: any[] = [];
  const clickListeners: Function[] = [];
  const installedListeners: Function[] = [];
  let removeAllCalls = 0;
  const chrome: any = {
    runtime: {
      lastError: null,
      onInstalled: { addListener: (fn: Function) => installedListeners.push(fn) },
    },
    contextMenus: {
      create: (props: any, cb: Function) => {
        created.push(props);
        cb();
      },
      removeAll: (cb: Function) => {
        removeAllCalls++;
        created.length = 0;
        cb();
      },
      onClicked: { addListener: (fn: Function) => clickListeners.push(fn) },
    },
  };
  return { chrome, created, clickListeners, installedListeners, removeAllCalls: () => removeAllCalls };
}

test("contextMenus 注册：仅 selection 上下文，重复注册先 removeAll 防重复 id", async () => {
  const fake = fakeChromeMenus();
  const api = contextMenusApi({ chrome: fake.chrome });
  assert.ok(api);
  await registerSaveSelectionMenu(api!);
  await registerSaveSelectionMenu(api!);
  assert.equal(fake.removeAllCalls(), 2);
  assert.equal(fake.created.length, 1);
  assert.equal(fake.created[0].id, SAVE_SELECTION_MENU_ID);
  assert.deepEqual(fake.created[0].contexts, ["selection"]);
  assert.equal(fake.created[0].title, "存为提示词卡片");
});

test("Firefox menus 优先：browser.menus Promise 式 API 可用", async () => {
  const created: any[] = [];
  const browser: any = {
    runtime: { onInstalled: { addListener() {} } },
    menus: {
      create: async (props: any) => void created.push(props),
      removeAll: async () => void (created.length = 0),
      onClicked: { addListener() {} },
    },
  };
  const api = contextMenusApi({ browser });
  assert.ok(api);
  await registerSaveSelectionMenu(api!);
  assert.equal(created.length, 1);
  assert.equal(created[0].id, SAVE_SELECTION_MENU_ID);
});

test("菜单点击存卡：只认本菜单+非空选区，存入后落盘可见", async () => {
  const data = new Map<string, any>();
  const storageApi: ExtStorageApi = {
    getAll: async () => Object.fromEntries(data),
    set: async (items) => {
      for (const [k, v] of Object.entries(items)) data.set(k, v);
    },
    remove: async (keys) => keys.forEach((k) => data.delete(k)),
    onChanged: () => {},
  };
  const saveCard = async (draft: any) => {
    const mirror = await ExtStorageMirror.load(storageApi);
    const store = bootstrapState(mirror);
    store.addCard({ ...draft, tags: [] });
    await mirror.flush();
  };

  // 非本菜单 / 空选区不存
  assert.equal(await handleSaveSelectionClick({ menuItemId: "other", selectionText: "x" }, { saveCard }), false);
  assert.equal(await handleSaveSelectionClick({ menuItemId: SAVE_SELECTION_MENU_ID, selectionText: "  " }, { saveCard }), false);
  assert.equal(data.size, 0);

  // 正常存卡：首装预置 35 + 新卡 1，分类新导入
  assert.equal(
    await handleSaveSelectionClick(
      { menuItemId: SAVE_SELECTION_MENU_ID, selectionText: "选中的提示词\n第二行" },
      { saveCard },
    ),
    true,
  );
  const state = JSON.parse(data.get(KEYS.state));
  const saved = state.cards.find((c: any) => c.title === "选中的提示词");
  assert.ok(saved, "新卡应落盘");
  assert.equal(saved.categoryId, "cat_import");
  assert.equal(saved.prompt, "选中的提示词\n第二行");
  assert.equal(state.cards.filter((c: any) => !c.deletedAt).length, 36);
});

test("initContextMenus：启动即注册、onInstalled 再注册、点击分发到存卡", async () => {
  const fake = fakeChromeMenus();
  const api = contextMenusApi({ chrome: fake.chrome });
  assert.ok(api);
  const saved: any[] = [];
  initContextMenus(api!, { saveCard: async (draft) => void saved.push(draft) });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(fake.created.length, 1);
  assert.equal(fake.installedListeners.length, 1);
  fake.installedListeners[0]();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(fake.created.length, 1); // removeAll 后重建，不重复

  assert.equal(fake.clickListeners.length, 1);
  fake.clickListeners[0]({ menuItemId: SAVE_SELECTION_MENU_ID, selectionText: "页面选区" });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].title, "页面选区");
});
