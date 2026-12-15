// v30-core.test.ts — v3.0 回归：空正文填骨架、选区重定位/剪贴板兜底、
// 快捷区按源卡排序、正文同源、预览保存三态、邮件状态分色。
import { test } from "node:test";
import assert from "node:assert/strict";
import { polishLocally, promptTemplate, PROMPT_TEMPLATE_LINES } from "../core/polish.ts";
import { cardPromptText, quickCards, resolvePreviewSaveMode } from "../client/logic.ts";
import {
  copyTextToClipboard, insertIntoComposer, resolveSelectionOffsets,
  snapshotComposerSelection, type Composer,
} from "../client/dom.ts";
import { mailResultTone, routeStatusTone } from "../core/mail.ts";

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("空正文 AI 格式：直接返回标准模板骨架，不报错", () => {
  for (const input of ["", " ", "\n\t"]) {
    const r = polishLocally(input);
    assert.equal(r.via, "local");
    assert.equal(r.text, promptTemplate(""));
    assert.equal(r.text, PROMPT_TEMPLATE_LINES.join("\n"));
  }
});

test("选区重定位：正文被宿主改动后唯一选区仍只换选区，歧义/消失回退全量", () => {
  const mk = (value: string, s: number, e: number) => {
    const el: any = {
      value, selectionStart: s, selectionEnd: e, focus() {},
      dispatchEvent() { return true; },
      setRangeText(text: string, a: number, b: number) {
        this.value = this.value.slice(0, a) + text + this.value.slice(b);
        this.selectionStart = this.selectionEnd = a + text.length;
      },
    };
    return { el, kind: "textarea" } as Composer;
  };
  // 开面板时选中 world，期间宿主在前面插入前缀
  const c1 = mk("hello world", 6, 11);
  const snap1 = snapshotComposerSelection(c1);
  (c1.el as any).value = ">> hello world";
  assert.equal(insertIntoComposer(c1, "XX", "replace", snap1).ok, true);
  assert.equal((c1.el as any).value, ">> hello XX");
  // 选区文本出现多次：不猜位置，全量替换
  const c2 = mk("aa bb", 0, 2);
  const snap2 = snapshotComposerSelection(c2);
  (c2.el as any).value = "zz aa aa";
  insertIntoComposer(c2, "XX", "replace", snap2);
  assert.equal((c2.el as any).value, "XX");
  // 选区文本消失：全量替换
  const c3 = mk("hello world", 6, 11);
  const snap3 = snapshotComposerSelection(c3);
  (c3.el as any).value = "changed";
  insertIntoComposer(c3, "XX", "replace", snap3);
  assert.equal((c3.el as any).value, "XX");
  // 无手动选区：逻辑全选
  const c4 = mk("abc", 3, 3);
  insertIntoComposer(c4, "XX", "replace", snapshotComposerSelection(c4));
  assert.equal((c4.el as any).value, "XX");
});

test("属性：resolveSelectionOffsets 唯一重定位恒指向选区文本", () => {
  const rnd = mulberry32(20261215);
  for (let i = 0; i < 300; i++) {
    const selected = `sel${i}x`;
    const prefix = "p".repeat(Math.floor(rnd() * 20));
    const suffix = "s".repeat(Math.floor(rnd() * 20));
    const existing = prefix + selected + suffix;
    const out = resolveSelectionOffsets(existing, {
      manual: true, start: 0, end: selected.length, selectedText: selected,
    });
    assert.deepEqual(out, { start: prefix.length, end: prefix.length + selected.length });
    assert.equal(existing.slice(out!.start, out!.end), selected);
  }
});

test("剪贴板兜底：Clipboard API 优先，失败走 execCommand，都失败如实 false", async () => {
  const written: string[] = [];
  const docOk: any = {
    defaultView: { navigator: { clipboard: { writeText: async (t: string) => { written.push(t); } } } },
  };
  assert.equal(await copyTextToClipboard("正文", docOk), true);
  assert.deepEqual(written, ["正文"]);

  let copied = "";
  const area: any = { value: "", style: {}, setAttribute() {}, select() { copied = this.value; }, remove() {} };
  const docFallback: any = {
    defaultView: { navigator: { clipboard: { writeText: async () => { throw new Error("denied"); } } } },
    createElement: () => area,
    body: { appendChild() {} },
    execCommand: (cmd: string) => cmd === "copy",
  };
  assert.equal(await copyTextToClipboard("兜底正文", docFallback), true);
  assert.equal(copied, "兜底正文");

  const docFail: any = {
    defaultView: { navigator: {} },
    createElement: () => ({ ...area, select() {}, remove() {} }),
    body: { appendChild() {} },
    execCommand: () => false,
  };
  assert.equal(await copyTextToClipboard("x", docFail), false);
});

function card(partial: Record<string, unknown>) {
  return {
    id: "x", title: "t", prompt: "p", categoryId: "cat_quick", tags: [], badges: [],
    order: 100, createdAt: 1, updatedAt: 1, usageCount: 0, ...partial,
  } as any;
}

test("正文同源：收藏副本正文为空回退源卡，列表/编辑/填入一致", () => {
  const source = card({ id: "src", categoryId: "cat_learn", prompt: "源正文 {{变量}}" });
  const copy = card({ id: "copy", prompt: "  ", sourceCardId: "src" });
  const own = card({ id: "own", prompt: "自己的", sourceCardId: "src" });
  const cards = [source, copy, own];
  assert.equal(cardPromptText(copy, cards), "源正文 {{变量}}");
  assert.equal(cardPromptText(own, cards), "自己的");
  assert.equal(cardPromptText(card({ id: "e", prompt: "" }), cards), "");
});

test("快捷区排序：固定（按源卡）最前，其余按源卡频率降序", () => {
  const srcA = card({ id: "srcA", categoryId: "cat_learn", pinned: true, usageCount: 1 });
  const srcB = card({ id: "srcB", categoryId: "cat_learn", usageCount: 50, lastUsedAt: 9 });
  const srcC = card({ id: "srcC", categoryId: "cat_learn", usageCount: 5, lastUsedAt: 99 });
  const state: any = {
    version: 1, revision: 1, categories: [], dismissedPresetIds: [],
    cards: [
      srcA, srcB, srcC,
      card({ id: "qC", sourceCardId: "srcC", usageCount: 0, order: 300 }),
      card({ id: "qA", sourceCardId: "srcA", usageCount: 0, order: 200 }),
      card({ id: "qB", sourceCardId: "srcB", usageCount: 0, order: 100 }),
      card({ id: "qPin", pinned: true, usageCount: 0, order: 50 }),
      card({ id: "qDel", usageCount: 999, deletedAt: 1, order: 10 }),
      card({ id: "other", categoryId: "cat_learn", usageCount: 999, order: 10 }),
    ],
  };
  assert.deepEqual(quickCards(state).map((c) => c.id), ["qPin", "qA", "qB", "qC"]);
});

test("属性：快捷区随机集固定恒在前、其余频率单调不增", () => {
  const rnd = mulberry32(30);
  for (let k = 0; k < 200; k++) {
    const cards: any[] = [];
    const n = 1 + Math.floor(rnd() * 20);
    for (let i = 0; i < n; i++) {
      cards.push(card({
        id: `q${i}`, order: i * 100,
        pinned: rnd() < 0.3,
        usageCount: Math.floor(rnd() * 100),
        lastUsedAt: Math.floor(rnd() * 1000),
      }));
    }
    const out = quickCards({ cards } as any);
    assert.equal(out.length, n);
    const firstRest = out.findIndex((c) => !c.pinned);
    const pinned = firstRest === -1 ? out : out.slice(0, firstRest);
    assert.ok(pinned.every((c) => c.pinned), `#${k} 固定在前`);
    const rest = firstRest === -1 ? [] : out.slice(firstRest);
    for (let i = 1; i < rest.length; i++) {
      assert.ok((rest[i - 1].usageCount || 0) >= (rest[i].usageCount || 0), `#${k} 频率降序`);
    }
  }
});

test("预览保存三态：未改不保存，改后默认本次有效，可覆盖/另存", () => {
  assert.equal(resolvePreviewSaveMode(false, "once"), null);
  assert.equal(resolvePreviewSaveMode(false, "overwrite"), null);
  assert.equal(resolvePreviewSaveMode(true, "once"), "once");
  assert.equal(resolvePreviewSaveMode(true, "overwrite"), "overwrite");
  assert.equal(resolvePreviewSaveMode(true, "saveAs"), "saveAs");
});

test("邮件状态分色：探活 ok 绿、失败红；发送成功绿、失败红", () => {
  assert.equal(routeStatusTone("ok"), "success");
  for (const c of ["unreachable", "not-registered", "forbidden", "not-installed"] as const) {
    assert.equal(routeStatusTone(c), "error");
  }
  assert.equal(mailResultTone(true), "success");
  assert.equal(mailResultTone(false), "error");
});
