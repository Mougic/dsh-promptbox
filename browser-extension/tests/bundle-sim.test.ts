// bundle-sim.test.ts — 模拟页面实测：直接执行 dist/content.js 打包产物，
// 在假 DOM + 假 chrome.storage 的 ChatGPT 域名页面上验证：
// 首装预置落盘、找不到输入框时浮层入口注入、点击入口打开面板。
// 这是沙盒模拟，不是真实站点实测；真实 7 站点待真机验证。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function stubElement(tag = "div"): any {
  const el: any = {
    tagName: tag.toUpperCase(),
    children: [] as any[],
    style: {} as Record<string, string>,
    dataset: {} as Record<string, string>,
    textContent: "",
    innerHTML: "",
    value: "",
    isConnected: true,
    parentElement: null,
    nextSibling: null,
    _listeners: {} as Record<string, Function[]>,
    _qs: new Map<string, any>(),
    setAttribute() {},
    getAttribute: () => null,
    addEventListener(type: string, fn: Function) {
      (el._listeners[type] ||= []).push(fn);
    },
    removeEventListener() {},
    appendChild(child: any) {
      child.parentElement = el;
      el.children.push(child);
      return child;
    },
    append(child: any) {
      return el.appendChild(child);
    },
    before() {},
    after() {},
    remove() {},
    click() {
      for (const fn of el._listeners.click || []) fn({ preventDefault() {}, target: el });
    },
    querySelector(sel: string) {
      if (!el._qs.has(sel)) el._qs.set(sel, stubElement());
      return el._qs.get(sel);
    },
    querySelectorAll: () => [],
    closest: () => null,
    classList: { toggle() {}, add() {}, remove() {} },
    attachShadow() {
      return stubElement();
    },
    getBoundingClientRect: () => ({ width: 100, height: 30, top: 100 }),
  };
  return el;
}

test("模拟页：dist/content.js 注入浮层入口、首装 35 预置、点击开面板", async () => {
  const bundlePath = path.join(root, "dist", "content.js");
  assert.ok(existsSync(bundlePath), "先运行 npm run build:ext 生成 dist/content.js");
  const code = readFileSync(bundlePath, "utf8");

  const storageData = new Map<string, any>();
  const body = stubElement("body");
  const documentStub: any = {
    body,
    createElement: (tag: string) => stubElement(tag),
    querySelectorAll: () => [], // 页面上找不到任何输入框 → 浮层降级
    addEventListener() {},
  };
  const sandbox: any = {
    console,
    setTimeout,
    clearTimeout,
    URL,
    Blob,
    Event,
    document: documentStub,
    location: { hostname: "chatgpt.com" },
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener() {},
    navigator: {},
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    chrome: {
      runtime: {},
      storage: {
        local: {
          get: (_keys: any, cb: Function) => cb(Object.fromEntries(storageData)),
          set: (items: any, cb: Function) => {
            for (const [k, v] of Object.entries(items)) storageData.set(k, v);
            cb();
          },
          remove: (_keys: any, cb: Function) => cb(),
        },
        onChanged: { addListener() {} },
      },
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  await new Promise((r) => setTimeout(r, 50)); // 等 initExtStore 异步装配

  // 首装预置已落盘
  const raw = storageData.get("dsh.prompt-Box.state.v1");
  assert.ok(raw, "首装应写入状态主键");
  const state = JSON.parse(raw);
  assert.equal(state.cards.filter((c: any) => !c.deletedAt).length, 35);

  // 浮层入口已注入 body（无输入框降级路径）
  const entry = body.children.find((c: any) => String(c.textContent).includes("提示词"));
  assert.ok(entry, "应注入 💡 提示词入口");
  assert.ok(String(entry.style.cssText).includes("position:fixed"));

  // 入口默认吸附右下角（可拖动浮层）
  assert.equal(entry.style.left, "1168px");
  assert.equal(entry.style.top, "756px");

  // 点击入口打开面板（Shadow DOM 面板挂到 panel host）
  for (const fn of entry._listeners.pointerdown || []) {
    fn({ preventDefault() {}, pointerId: 1, clientX: 1200, clientY: 770 });
  }
  for (const fn of entry._listeners.pointerup || []) {
    fn({ preventDefault() {}, pointerId: 1, clientX: 1200, clientY: 770 });
  }
  entry.click();
  const panelHost = body.children.find((c: any) => c !== entry);
  assert.ok(panelHost, "应有面板宿主元素");
  assert.equal(panelHost.style.display, "block");
  assert.equal(panelHost.children.length, 1);
});
