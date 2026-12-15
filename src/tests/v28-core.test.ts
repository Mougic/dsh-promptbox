// v28-core.test.ts — v2.8 核心逻辑：模板变量、悬浮预览定位、多标签 AND、
// 90 天保留期、邮件校验/错误分类/自动备份到期、输入框追加到真末尾。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  extractVariables, fillVariables, isDirty, remainingDays,
  placeHoverPreview, visibleCards, sortCards, type Box,
} from "../client/logic.ts";
import { composeInsertText, insertIntoComposer, type Composer } from "../client/dom.ts";
import { Store, emptyState, LIMITS } from "../core/store.ts";
import { validateMailConfig, validateMailPayload, classifyMailError } from "../core/mail.ts";
import { mailBackupDue, defaultBackupRecord, loadBackupRecord, BACKUP_KEY } from "../core/prefs.ts";

const DAY = 86400000;

// 固定种子 PRNG（mulberry32），属性测试可复现
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(0x28c0ffee);
const int = (n: number) => Math.floor(rnd() * n);
const pick = <T,>(arr: readonly T[]): T => arr[int(arr.length)];

function memStorage() {
  const data = new Map<string, string>();
  return {
    getItem(k: string) { return data.get(k) ?? null; },
    setItem(k: string, v: string) { data.set(k, v); },
    removeItem(k: string) { data.delete(k); },
  };
}

// ---------- 模板变量 ----------
test("extractVariables：trim、去重保序、空名忽略、中文变量名", () => {
  assert.deepEqual(
    extractVariables("{{主题}} 写给 {{ 受众 }}，再提 {{主题}} {{}} {{  }} {{风格}}"),
    ["主题", "受众", "风格"],
  );
  assert.deepEqual(extractVariables("没有占位符"), []);
  assert.deepEqual(extractVariables(""), []);
  assert.deepEqual(extractVariables("{{a}}{{ b }}{{a}}"), ["a", "b"]);
});

test("fillVariables：空格写法一并替换，未提供值保留原样，空串值照常替换", () => {
  assert.equal(fillVariables("{{主题}}/{{ 主题 }}/{{缺失}}", { 主题: "周报" }), "周报/周报/{{缺失}}");
  assert.equal(fillVariables("a{{x}}b", { x: "" }), "ab");
  assert.equal(fillVariables("{{}} {{ }}", {}), "{{}} {{ }}");
  assert.equal(fillVariables("纯文本", { x: "y" }), "纯文本");
});

test("属性：extractVariables/fillVariables 回环", () => {
  const names = ["主题", "受众", "tone", "字数", "a b", "产品名"];
  for (let k = 0; k < 300; k++) {
    const chosen: string[] = [];
    let prompt = "开头 ";
    let expectedFilled = "开头 ";
    const values: Record<string, string> = {};
    for (let i = 0, n = int(6); i < n; i++) {
      const name = pick(names);
      chosen.push(name);
      values[name] = "值" + name;
      prompt += `{{${rnd() < 0.5 ? " " : ""}${name}${rnd() < 0.5 ? " " : ""}}} 中段 `;
      expectedFilled += `值${name} 中段 `;
    }
    assert.deepEqual(extractVariables(prompt), [...new Set(chosen)], `#${k} 提取去重保序`);
    assert.equal(fillVariables(prompt, values), expectedFilled, `#${k} 全量填充`);
    assert.ok(!fillVariables(prompt, values).includes("{{"), `#${k} 无残留占位符`);
    // 只填一半：未填的占位符原样保留
    const half = Object.fromEntries(Object.entries(values).filter((_, i) => i % 2 === 0));
    for (const name of extractVariables(prompt)) {
      if (!(name in half)) assert.ok(fillVariables(prompt, half).includes(name), `#${k} 未填保留 ${name}`);
    }
  }
});

test("isDirty：任一键不同即脏，缺失按空串", () => {
  assert.equal(isDirty({ a: "1" }, { a: "1" }), false);
  assert.equal(isDirty({ a: "1" }, { a: "2" }), true);
  assert.equal(isDirty({ a: "" }, {}), false);
  assert.equal(isDirty({}, { a: "" }), false);
  assert.equal(isDirty({}, { a: "x" }), true);
  assert.equal(isDirty({ a: "x", b: "y" }, { a: "x" }), true);
  assert.equal(isDirty({}, {}), false);
});

// ---------- 90 天保留期 ----------
test("remainingDays：90 天口径，向上取整、最小 0", () => {
  const now = 1_800_000_000_000;
  assert.equal(remainingDays(now, now), 90);
  assert.equal(remainingDays(now - 89 * DAY, now), 1);
  assert.equal(remainingDays(now - 89.5 * DAY, now), 1);
  assert.equal(remainingDays(now - 90 * DAY, now), 0);
  assert.equal(remainingDays(now - 91 * DAY, now), 0);
  assert.equal(remainingDays(now - 29 * DAY, now, 30), 1, "自定义保留期");
  assert.equal(remainingDays(0, now), 0);
});

test("store 保留期 90 天：89 天不清理，91 天清理", () => {
  assert.equal(LIMITS.retentionDays, 90);
  const store = new Store(memStorage(), emptyState());
  const now = Date.now();
  const keep = store.addCard({ title: "89天", prompt: "p" });
  const gone = store.addCard({ title: "91天", prompt: "p" });
  store.state.cards.find((c: any) => c.id === keep.id).deletedAt = now - 89 * DAY;
  store.state.cards.find((c: any) => c.id === gone.id).deletedAt = now - 91 * DAY;
  assert.equal(store.purgeExpiredDeleted(now), 1);
  assert.ok(store.state.cards.some((c: any) => c.id === keep.id), "89 天保留");
  assert.ok(!store.state.cards.some((c: any) => c.id === gone.id), "91 天清理");
});

// ---------- 多标签 AND ----------
function tagState() {
  const card = (id: string, tags: string[], order: number) => ({
    id, title: id, prompt: "p", categoryId: "cat_all", tags, badges: [],
    order, createdAt: 1, updatedAt: 1, usageCount: 0,
  });
  return {
    version: 1 as const, revision: 1,
    categories: [{ id: "cat_all", name: "全部", builtin: "all" as const, order: 1 }],
    cards: [card("ab", ["甲", "乙"], 100), card("a", ["甲"], 200), card("bc", ["乙", "丙"], 300), card("none", [], 400)],
  } as any;
}

test("visibleCards：多标签 AND，tag 与 tags 兼容合并", () => {
  const state = tagState();
  const ids = (view: any) => visibleCards(state, { categoryId: "cat_all", query: "", tag: "", ...view }).map((c) => c.id);
  assert.deepEqual(ids({ tags: ["甲", "乙"] }), ["ab"], "须含全部所选标签");
  assert.deepEqual(ids({ tags: ["乙"] }), ["ab", "bc"]);
  assert.deepEqual(ids({ tag: "甲" }), ["ab", "a"], "旧单标签等价单元素");
  assert.deepEqual(ids({ tag: "甲", tags: ["乙"] }), ["ab"], "tag 并入 tags 一起 AND");
  assert.deepEqual(ids({ tags: [] }), ["ab", "a", "bc", "none"], "空选不过滤");
  assert.deepEqual(ids({ tags: ["甲", "丙"] }), []);
});

test("属性：sortCards 置顶在前按 order，非固定卡 usage 单调不增", () => {
  for (let k = 0; k < 300; k++) {
    const cards: any[] = [];
    for (let i = 0, n = int(20); i < n; i++) {
      cards.push({
        id: "c" + i, title: "t", prompt: "p", categoryId: "cat_all", tags: [], badges: [],
        order: int(1000), createdAt: 1, updatedAt: 1,
        usageCount: int(50), lastUsedAt: rnd() < 0.5 ? int(100000) : undefined,
        pinned: rnd() < 0.25,
      });
    }
    const out = sortCards(cards, "usage");
    assert.deepEqual(out.map((c) => c.id).sort(), cards.map((c) => c.id).sort(), `#${k} 排列`);
    const firstRest = out.findIndex((c) => !c.pinned);
    const pinnedPart = firstRest === -1 ? out : out.slice(0, firstRest);
    assert.ok(pinnedPart.every((c) => c.pinned), `#${k} 置顶恒在前`);
    for (let i = 1; i < pinnedPart.length; i++) {
      assert.ok(pinnedPart[i - 1].order <= pinnedPart[i].order, `#${k} 置顶按 order`);
    }
    const rest = firstRest === -1 ? [] : out.slice(firstRest);
    for (let i = 1; i < rest.length; i++) {
      assert.ok((rest[i - 1].usageCount || 0) >= (rest[i].usageCount || 0), `#${k} usage 单调不增`);
    }
  }
});

// ---------- 悬浮预览定位 ----------
const overlap = (left: number, top: number, w: number, h: number, box: Box) => {
  const ow = Math.min(left + w, box.right) - Math.max(left, box.left);
  const oh = Math.min(top + h, box.bottom) - Math.max(top, box.top);
  return ow > 0 && oh > 0 ? ow * oh : 0;
};

test("placeHoverPreview：优先卡片下方左对齐，不压 actions", () => {
  const pos = placeHoverPreview(
    { left: 100, top: 100, right: 300, bottom: 160 },
    { left: 240, top: 130, right: 300, bottom: 155 },
    { w: 200, h: 120 }, { w: 1000, h: 800 },
    { gap: 8, margin: 8, bounds: { left: 0, top: 0, right: 400, bottom: 800 } },
  );
  assert.deepEqual(pos, { left: 100, top: 168 });
});

test("placeHoverPreview：下方被 actions 挡住时下移避开，仍在下方", () => {
  const actions = { left: 100, top: 168, right: 300, bottom: 200 };
  const pos = placeHoverPreview(
    { left: 100, top: 100, right: 300, bottom: 160 }, actions,
    { w: 200, h: 100 }, { w: 1000, h: 800 },
    { gap: 8, margin: 8, bounds: { left: 0, top: 0, right: 400, bottom: 800 } },
  );
  assert.equal(overlap(pos.left, pos.top, 200, 100, actions), 0);
  assert.ok(pos.top >= 200, "避到 actions 下方");
  assert.equal(pos.left, 100);
});

test("placeHoverPreview：底部放不下翻到上方；超高给 maxHeight", () => {
  const pos = placeHoverPreview(
    { left: 100, top: 650, right: 300, bottom: 710 },
    { left: 240, top: 680, right: 300, bottom: 705 },
    { w: 200, h: 120 }, { w: 1000, h: 800 },
    { gap: 8, margin: 8, bounds: { left: 0, top: 0, right: 400, bottom: 800 } },
  );
  assert.deepEqual(pos, { left: 100, top: 522 });

  const tall = placeHoverPreview(
    { left: 100, top: 100, right: 300, bottom: 160 },
    { left: 240, top: 130, right: 300, bottom: 155 },
    { w: 200, h: 900 }, { w: 1000, h: 600 },
    { gap: 8, margin: 8, bounds: { left: 0, top: 0, right: 400, bottom: 600 } },
  );
  assert.equal(tall.maxHeight, 584);
  assert.equal(tall.top, 8);
});

test("placeHoverPreview：避不开 actions 时不越 bounds 且相交面积最小", () => {
  const bounds = { left: 0, top: 0, right: 220, bottom: 220 };
  const actions = { ...bounds };
  const pos = placeHoverPreview(
    { left: 10, top: 10, right: 210, bottom: 60 }, actions,
    { w: 200, h: 200 }, { w: 220, h: 220 },
    { gap: 8, margin: 8, bounds },
  );
  assert.ok(pos.left >= 8 && pos.left + 200 <= 212, "横向留 margin 不越界");
  assert.ok(pos.top >= 8 && pos.top + 200 <= 212, "纵向留 margin 不越界");
  assert.equal(overlap(pos.left, pos.top, 200, 200, actions), 200 * 200, "相交不可避免时取最小");
});

test("属性：placeHoverPreview 随机锚点/尺寸下不越 bounds，空间足够时不与 actions 相交", () => {
  for (let k = 0; k < 2000; k++) {
    const vw = 300 + int(1100), vh = 300 + int(700);
    const bw = 160 + int(vw - 160), bh = 160 + int(vh - 160);
    const bounds: Box = { left: int(vw - bw + 1), top: int(vh - bh + 1), right: 0, bottom: 0 };
    bounds.right = bounds.left + bw;
    bounds.bottom = bounds.top + bh;
    const cardW = 60 + int(300), cardH = 30 + int(120);
    const card: Box = {
      left: bounds.left - 40 + int(bw), top: bounds.top - 20 + int(bh),
      right: 0, bottom: 0,
    };
    card.right = card.left + cardW;
    card.bottom = card.top + cardH;
    // actions 多在卡内（真实场景），偶尔溢出卡外
    const actW = 20 + int(160), actH = 16 + int(60);
    const actions: Box = {
      left: card.left - 30 + int(cardW + 30), top: card.top - 10 + int(cardH + 40),
      right: 0, bottom: 0,
    };
    actions.right = actions.left + actW;
    actions.bottom = actions.top + actH;
    const w = 40 + int(460), h = 40 + int(460);
    const gap = pick([0, 4, 8, 12]);
    const margin = pick([0, 8, 16]);
    const pos = placeHoverPreview(card, actions, { w, h }, { w: vw, h: vh }, { gap, margin, bounds });

    assert.ok(Number.isFinite(pos.left) && Number.isFinite(pos.top), `#${k} 有限数`);
    // 实际高度（maxHeight 封顶后）
    const effH = pos.maxHeight !== undefined ? Math.min(h, pos.maxHeight) : h;
    assert.equal(pos.maxHeight !== undefined, h > bh - 2 * margin, `#${k} 超高才给 maxHeight`);
    // 不越 bounds（尺寸本身超过 bounds 时贴界、溢出不可避免）
    if (w <= bw) {
      assert.ok(pos.left >= bounds.left - 0.001 && pos.left + w <= bounds.right + 0.001, `#${k} 横向不越 bounds`);
    } else {
      assert.equal(pos.left, bounds.left, `#${k} 超宽贴左界`);
    }
    assert.ok(pos.top >= bounds.top - 0.001 && pos.top + effH <= bounds.bottom + 0.001, `#${k} 纵向不越 bounds`);
    // 尺寸容得下时四边留 margin
    if (w <= bw - 2 * margin) {
      assert.ok(pos.left >= bounds.left + margin - 0.001 && pos.left + w <= bounds.right - margin + 0.001, `#${k} 横向 margin`);
    }
    if (effH <= bh - 2 * margin) {
      assert.ok(pos.top >= bounds.top + margin - 0.001 && pos.top + effH <= bounds.bottom - margin + 0.001, `#${k} 纵向 margin`);
    }
    // 可行域（与实现同口径）内是否存在不相交位置；存在则结果必须不相交，
    // 不存在则结果相交面积必须等于理论最小（端点取得）
    const axis = (min: number, max: number, len: number): [number, number] =>
      len <= max - min - 2 * margin ? [min + margin, max - margin - len] : [min, Math.max(min, max - len)];
    const [loX, hiX] = axis(bounds.left, bounds.right, w);
    const [loY, hiY] = axis(bounds.top, bounds.bottom, effH);
    const avoidable =
      loX <= actions.left - w || hiX >= actions.right ||
      loY <= actions.top - effH || hiY >= actions.bottom;
    const area = overlap(pos.left, pos.top, w, effH, actions);
    if (avoidable) {
      assert.equal(area, 0, `#${k} 可避开时不得与 actions 相交`);
    } else {
      const minW = Math.min(
        Math.max(0, Math.min(loX + w, actions.right) - Math.max(loX, actions.left)),
        Math.max(0, Math.min(hiX + w, actions.right) - Math.max(hiX, actions.left)),
      );
      const minH = Math.min(
        Math.max(0, Math.min(loY + effH, actions.bottom) - Math.max(loY, actions.top)),
        Math.max(0, Math.min(hiY + effH, actions.bottom) - Math.max(hiY, actions.top)),
      );
      assert.ok(Math.abs(area - minW * minH) < 0.001, `#${k} 避不开时相交面积最小`);
    }
  }
});

// ---------- 输入框写入 ----------
test("composeInsertText：替换/追加/换行分隔", () => {
  assert.equal(composeInsertText("旧文", "新文", "replace"), "新文");
  assert.equal(composeInsertText("", "新文", "append"), "新文");
  assert.equal(composeInsertText("旧文", "新文", "append"), "旧文\n新文");
  assert.equal(composeInsertText("旧文\n", "新文", "append"), "旧文\n新文", "已以换行结尾不重复加");
  assert.equal(composeInsertText("旧文", "", "append"), "旧文", "追加空文本不动原文");
});

function textareaStub(value: string, selectionEnd = 0) {
  const calls: any[] = [];
  const el: any = {
    value, selectionEnd, focus() {},
    setRangeText(text: string, start: number, end: number, mode: string) {
      calls.push([text, start, end, mode]);
      this.value = this.value.slice(0, start) + text + this.value.slice(end);
      this.selectionEnd = start + text.length;
    },
    dispatchEvent(ev: any) { calls.push(["event", ev.type]); return true; },
  };
  return { composer: { el, kind: "textarea" } as Composer, calls };
}

test("insertIntoComposer：textarea append 钉死真末尾（不看光标）并加分隔换行", () => {
  const { composer, calls } = textareaStub("前缀文字", 1); // 光标在中间
  const r = insertIntoComposer(composer, "ABC", "append");
  assert.equal(r.ok, true);
  assert.deepEqual(calls[0], ["\nABC", 4, 4, "end"]);
  assert.equal(composer.el.value, "前缀文字\nABC");
  assert.ok(calls.some((c) => c[0] === "event" && c[1] === "input"), "派发 input 事件");

  const nl = textareaStub("前缀\n", 0);
  insertIntoComposer(nl.composer, "ABC", "append");
  assert.equal(nl.composer.el.value, "前缀\nABC", "原文以换行结尾不重复分隔");
});

test("insertIntoComposer：textarea replace 全量覆盖不依赖选区", () => {
  const { composer, calls } = textareaStub("旧内容全", 2);
  insertIntoComposer(composer, "新", "replace");
  assert.deepEqual(calls[0], ["新", 0, 4, "end"]);
  assert.equal(composer.el.value, "新");
});

test("insertIntoComposer：contenteditable append 先移选区到末尾再 insertText", () => {
  const seq: any[] = [];
  const range = {
    selectNodeContents() { seq.push("selectNodeContents"); },
    collapse(toStart: boolean) { seq.push(["collapse", toStart]); },
  };
  const sel = { removeAllRanges() { seq.push("removeAllRanges"); }, addRange() { seq.push("addRange"); } };
  const el: any = {
    textContent: "原文", innerText: "原文", focus() {}, dispatchEvent() {},
    ownerDocument: {
      execCommand(cmd: string, _ui: boolean, val?: string) { seq.push([cmd, val]); if (cmd === "insertText") { el.textContent += val; el.innerText = el.textContent; } return true; },
      getSelection: () => sel,
      createRange: () => range,
    },
  };
  const r = insertIntoComposer({ el, kind: "editable" } as Composer, "新段", "append");
  assert.equal(r.via, "execCommand");
  assert.deepEqual(seq.at(-1), ["insertText", "\n新段"], "末尾追加带分隔换行");
  assert.ok(seq.findIndex((s) => Array.isArray(s) && s[0] === "collapse") < seq.length - 1, "先移选区后插入");
  assert.deepEqual(seq.find((s) => Array.isArray(s) && s[0] === "collapse"), ["collapse", false], "折叠到末尾");
});

test("insertIntoComposer：contenteditable replace selectAll 后插入，失败降级赋值", () => {
  const seq: any[] = [];
  const el: any = {
    textContent: "原文", innerText: "原文", focus() {}, dispatchEvent() {},
    ownerDocument: { execCommand(cmd: string, _ui: boolean, val?: string) { seq.push([cmd, val]); if (cmd === "insertText") { el.textContent = val; el.innerText = val; } return true; } },
  };
  const r = insertIntoComposer({ el, kind: "editable" } as Composer, "新", "replace");
  assert.equal(r.via, "execCommand");
  assert.deepEqual(seq, [["selectAll", undefined], ["insertText", "新"]]);

  const failEl: any = {
    textContent: "原文", innerText: "原文", focus() {}, dispatchEvent() {},
    ownerDocument: { execCommand: () => false },
  };
  const r2 = insertIntoComposer({ el: failEl, kind: "editable" } as Composer, "新段", "append");
  assert.equal(r2.via, "assign", "选区 API 不可用时降级赋值");
  assert.equal(failEl.textContent, "原文\n新段", "降级赋值同样追加到末尾带分隔");
});

// ---------- 邮件校验 ----------
const smtp465 = { host: "smtp.example.com", port: 465, secure: true, user: "me@example.com", pass: "secret" };
const files = [{ filename: "a.md", content: Buffer.from("hello").toString("base64") }];

test("邮件校验：465/587 端口与 SSL 组合，不合规 BAD_TLS_COMBO", () => {
  assert.deepEqual(
    validateMailPayload({ to: "a@b.co", smtp: { ...smtp465, secure: false }, attachments: files }),
    { ok: false, code: "BAD_TLS_COMBO" },
  );
  assert.deepEqual(
    validateMailConfig({ smtp: { ...smtp465, port: 587, secure: true } }),
    { ok: false, code: "BAD_TLS_COMBO" },
  );
  assert.equal(validateMailConfig({ smtp: { ...smtp465, port: 587, secure: false } }).ok, true, "587+STARTTLS 合规");
  assert.equal(validateMailConfig({ smtp: smtp465 }).ok, true, "465+SSL 合规");
  assert.equal(validateMailConfig({ smtp: { ...smtp465, port: 25, secure: false } }).ok, true, "其他端口不强制");
  assert.equal(validateMailConfig({ smtp: { ...smtp465, port: 2525, secure: true } }).ok, true, "其他端口不强制");
});

test("邮件校验：授权码去全部空白后再用/存", () => {
  const cfg = validateMailConfig({ smtp: { ...smtp465, pass: "ab cd\tef\ngh  " } });
  assert.equal(cfg.ok, true);
  if (cfg.ok) assert.equal(cfg.value.smtp.pass, "abcdefgh");
  const payload = validateMailPayload({ to: "a@b.co", smtp: { ...smtp465, pass: " x y z " }, attachments: files });
  assert.equal(payload.ok, true);
  if (payload.ok) assert.equal(payload.value.smtp?.pass, "xyz");
  assert.deepEqual(
    validateMailConfig({ smtp: { ...smtp465, pass: "   " } }),
    { ok: false, code: "BAD_SMTP" },
    "全空白授权码视为空",
  );
});

test("邮件校验：verifyOnly 只验连接，to/附件可省略", () => {
  const out = validateMailPayload({ verifyOnly: true, smtp: smtp465 });
  assert.equal(out.ok, true);
  if (out.ok) {
    assert.equal(out.value.verifyOnly, true);
    assert.deepEqual(out.value.attachments, []);
  }
  assert.equal(validateMailPayload({ verifyOnly: true, useSaved: true }).ok, true, "verifyOnly+useSaved");
  assert.deepEqual(
    validateMailPayload({ verifyOnly: true, to: "bad", smtp: smtp465 }),
    { ok: false, code: "BAD_RECIPIENT" },
    "给了收件人就必须合法",
  );
  assert.deepEqual(
    validateMailPayload({ verifyOnly: true, smtp: { ...smtp465, secure: false } }),
    { ok: false, code: "BAD_TLS_COMBO" },
  );
  const normal = validateMailPayload({ to: "a@b.co", smtp: smtp465, attachments: files });
  assert.equal(normal.ok, true);
  if (normal.ok) assert.equal(normal.value.verifyOnly, false);
});

test("classifyMailError：认证/连接/TLS/被拒/兜底，只回固定 code", () => {
  assert.equal(classifyMailError({ code: "EAUTH", responseCode: 535 }), "MAIL_AUTH_FAILED");
  assert.equal(classifyMailError({ responseCode: 535 }), "MAIL_AUTH_FAILED");
  assert.equal(classifyMailError({ code: "EAUTH", message: "Invalid login" }), "MAIL_AUTH_FAILED");
  assert.equal(classifyMailError({ command: "AUTH PLAIN", responseCode: 535 }), "MAIL_AUTH_FAILED");
  for (const code of ["ECONNECTION", "ETIMEDOUT", "ESOCKET", "EDNS", "ECONNREFUSED", "ENOTFOUND"]) {
    assert.equal(classifyMailError({ code }), "MAIL_CONNECT_FAILED", code);
  }
  assert.equal(classifyMailError({ code: "DEPTH_ZERO_SELF_SIGNED_CERT" }), "MAIL_TLS_FAILED");
  assert.equal(classifyMailError({ code: "ERR_TLS_CERT_ALTNAME_INVALID" }), "MAIL_TLS_FAILED");
  assert.equal(
    classifyMailError({ code: "ESOCKET", message: "self signed certificate in certificate chain" }),
    "MAIL_TLS_FAILED",
    "连接类 code 包裹证书错误时归 TLS",
  );
  assert.equal(classifyMailError({ code: "EENVELOPE", responseCode: 550 }), "MAIL_REJECTED");
  assert.equal(classifyMailError({ responseCode: 550 }), "MAIL_REJECTED");
  assert.equal(classifyMailError({ command: "RCPT TO", responseCode: 553 }), "MAIL_REJECTED");
  assert.equal(classifyMailError({ code: "EPROTOCOL", responseCode: 421 }), "SEND_FAILED");
  assert.equal(classifyMailError(new Error("boom")), "SEND_FAILED");
  assert.equal(classifyMailError(null), "SEND_FAILED");
  assert.equal(classifyMailError("EAUTH"), "SEND_FAILED", "非对象不猜");
  assert.equal(
    classifyMailError({ code: "ECONNECTION", cause: { code: "EAUTH" } }),
    "MAIL_CONNECT_FAILED",
    "外层可分类时不看 cause",
  );
  assert.equal(classifyMailError({ cause: { code: "EAUTH" } }), "MAIL_AUTH_FAILED", "根因在 cause");
  // 绝不透传原始信息
  const out = classifyMailError({ code: "EAUTH", message: "pass=hunter2 secret" });
  assert.ok(!out.includes("hunter2"));
});

// ---------- 邮件自动备份到期 ----------
test("mailBackupDue：off 恒否、首次开启即到期、间隔边界", () => {
  const now = 1_800_000_000_000;
  assert.equal(mailBackupDue("off", 0, now), false);
  assert.equal(mailBackupDue("off", now - 365 * DAY, now), false);
  for (const freq of ["daily", "weekly", "monthly"] as const) {
    assert.equal(mailBackupDue(freq, 0, now), true, `${freq} 从未发送即到期`);
    assert.equal(mailBackupDue(freq, -1, now), true);
  }
  assert.equal(mailBackupDue("daily", now - DAY + 1, now), false);
  assert.equal(mailBackupDue("daily", now - DAY, now), true, "恰好 1 天到期");
  assert.equal(mailBackupDue("weekly", now - 7 * DAY + 1, now), false);
  assert.equal(mailBackupDue("weekly", now - 7 * DAY, now), true);
  assert.equal(mailBackupDue("monthly", now - 30 * DAY + 1, now), false);
  assert.equal(mailBackupDue("monthly", now - 30 * DAY, now), true);
  assert.equal(mailBackupDue("daily", now + DAY, now), false, "上次时间在未来不到期");
});

test("备份记录默认字段：mailAutoFrequency=off、lastMailBackupAt=0，旧记录合并默认", () => {
  const rec = defaultBackupRecord();
  assert.equal(rec.mailAutoFrequency, "off");
  assert.equal(rec.lastMailBackupAt, 0);
  const s = memStorage();
  s.setItem(BACKUP_KEY, JSON.stringify({ lastExportAt: 123 }));
  const loaded = loadBackupRecord(s);
  assert.equal(loaded.lastExportAt, 123);
  assert.equal(loaded.mailAutoFrequency, "off");
  assert.equal(loaded.lastMailBackupAt, 0);
});
