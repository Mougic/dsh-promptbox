// properties.test.ts — 不变量属性测试（固定种子 PRNG + 小样本穷举）
// 不引入 fast-check：用 mulberry32 固定种子，失败可复现（种子与迭代序号会打印在断言消息里）。
// 说明：这是「反例搜索」，不是形式化证明；不变量清单见 docs/invariants.md。
import { test } from "node:test";
import assert from "node:assert/strict";
import { Store, emptyState, KEYS, BUILTIN_IDS, normalizeCategories, migrate } from "../core/store.ts";
import { exportMarkdown, parseMarkdown, exportJson, parseJson, escapeHtml, sanitizeJson, sanitizeTagColors } from "../core/transfer.ts";
import { seedPresets } from "../core/presets.ts";
import { visibleCards, sortCards, categoryCards, stepIndex, windowLimit, clampPopover, markdownBlocks, matchRanges } from "../client/logic.ts";
import { compareVersions } from "../core/version.ts";

// ---------- 固定种子 PRNG（可复现） ----------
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
const rnd = mulberry32(0xc0ffee);
const int = (n: number) => Math.floor(rnd() * n);
const pick = <T,>(arr: T[]): T => arr[int(arr.length)];
const PROMPT_CHARS = [..."abcXYZ 中文测试【】-*`&<>\"'\\"];
const TITLE_CHARS = [..."abcXYZ中文测试【】 -_"];

function memStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
    removeItem: (k: string) => { data.delete(k); },
  };
}

function rstr(chars: string[], max = 12): string {
  let s = "";
  for (let i = 0, n = int(max) + 1; i < n; i++) s += pick(chars);
  return s;
}

/** 正文：混合普通行、空行、结构样行（# / ## 分类 / **输入**），覆盖「纯文本无法表达」的分支 */
function rprompt(): string {
  const lines: string[] = [];
  for (let i = 0, n = int(4) + 1; i < n; i++) {
    const kind = int(6);
    if (kind === 0) { lines.push(""); continue; }
    if (kind === 1) { lines.push(pick([" ", "  "])); continue; }
    if (kind === 2) { lines.push(pick(["# 标题行", "## 分类：伪分类", "**输入**：伪"])); continue; }
    lines.push(rstr(PROMPT_CHARS, 14));
  }
  return lines.join("\n");
}

function baseCategories() {
  return [
    { id: BUILTIN_IDS.quick, name: "快捷区", builtin: "quick" as const, order: 0 },
    { id: BUILTIN_IDS.all, name: "全部", builtin: "all" as const, order: 1 },
    { id: "c1", name: "甲", order: 100 },
    { id: "c2", name: "乙", order: 200 },
    { id: BUILTIN_IDS.import, name: "新导入", builtin: "import" as const, order: 999900 },
  ];
}

function randomState() {
  const cards: any[] = [];
  for (let i = 0, n = int(30); i < n; i++) {
    cards.push({
      id: "c" + i,
      title: pick(["Alpha", "beta", "总结"]),
      prompt: pick(["x", "y", "内容 analyze", ""]),
      categoryId: pick(["c1", "c2", BUILTIN_IDS.quick, "ghost"]),
      tags: rnd() < 0.5 ? [] : [pick(["写作", "通用"])],
      badges: rnd() < 0.3 ? [pick(["📖 通用", "深研"])] : [],
      order: int(500),
      usageCount: int(10),
      lastUsedAt: rnd() < 0.5 ? int(1000) : undefined,
      pinned: rnd() < 0.2,
      deletedAt: rnd() < 0.15 ? 1 : undefined,
      createdAt: 1,
      updatedAt: 1,
    });
  }
  return { version: 1 as const, revision: 1, categories: baseCategories(), cards };
}

// ---------- INV-01 排序：结果是原列表的排列，置顶恒在前，usage 单调不增 ----------
test("属性：sortCards 是排列、置顶恒在前、usage 单调、幂等", () => {
  for (let k = 0; k < 300; k++) {
    const s = randomState().cards.filter((c) => !c.deletedAt);
    const out = sortCards(s, "usage");
    assert.equal(out.length, s.length, `#${k} 数量不变`);
    assert.deepEqual(out.map((c) => c.id).sort(), s.map((c) => c.id).sort(), `#${k} 是原集合的排列`);
    const seenUnpinned = out.some((c, i) => {
      if (c.pinned) return false;
      return out.slice(i).some((x) => x.pinned);
    });
    assert.equal(seenUnpinned, false, `#${k} 置顶恒在前`);
    for (let i = 1; i < out.length; i++) {
      if (out[i].pinned || out[i - 1].pinned) continue;
      assert.ok((out[i - 1].usageCount || 0) >= (out[i].usageCount || 0), `#${k} 使用频次单调不增`);
    }
    assert.deepEqual(sortCards(out, "usage").map((c) => c.id), out.map((c) => c.id), `#${k} 幂等`);
    const manual = sortCards(s, "manual").filter((c) => !c.pinned);
    for (let i = 1; i < manual.length; i++) assert.ok(manual[i - 1].order <= manual[i].order, `#${k} manual 按 order 升序`);
  }
});

// ---------- INV-02 面板列表只含活跃卡且满足全部筛选条件 ----------
test("属性：visibleCards 不含已删卡、满足分类/关键词/标签/徽标筛选", () => {
  for (let k = 0; k < 300; k++) {
    const state = randomState();
    const query = pick(["", "alpha", "总结 x", "analyze", "不存在"]);
    const tag = pick(["", "写作", "通用"]);
    const badge = pick(["", "通用", "深研"]);
    const view = { categoryId: pick(["cat_all", "c1", "c2", BUILTIN_IDS.quick]), query, tag, badge };
    const out = visibleCards(state as any, view, pick(["usage", "manual"] as const));
    const ids = new Set(out.map((c) => c.id));
    assert.equal(ids.size, out.length, `#${k} 无重复`);
    for (const c of out) {
      assert.ok(!c.deletedAt, `#${k} 不含已删卡`);
      if (view.categoryId !== "cat_all") assert.equal(c.categoryId, view.categoryId, `#${k} 分类一致`);
      if (tag) assert.ok((c.tags || []).includes(tag), `#${k} 标签命中`);
      if (badge) assert.ok((c.badges || []).some((b) => String(b).replace(/^[\p{Extended_Pictographic}\p{So}\p{Sk}\uFE0F\u200D\s]+/u, "").trim() === badge), `#${k} 徽标命中`);
      if (query) {
        const words = query.toLowerCase().split(/\s+/).filter(Boolean);
        for (const w of words) {
          const hit = c.title.toLowerCase().includes(w) || c.prompt.toLowerCase().includes(w) || (c.tags || []).some((t) => t.toLowerCase().includes(w));
          assert.ok(hit, `#${k} 关键词 ${w} 命中`);
        }
      }
    }
    // 反向：满足条件却漏掉（与独立过滤结果比对）
    const expected = categoryCards(state as any, view.categoryId).filter((c) =>
      (!tag || (c.tags || []).includes(tag)) &&
      (!badge || (c.badges || []).some((b) => String(b).includes(badge))) &&
      (!query || query.toLowerCase().split(/\s+/).filter(Boolean).every((w) =>
        c.title.toLowerCase().includes(w) || c.prompt.toLowerCase().includes(w) || (c.tags || []).some((t) => t.toLowerCase().includes(w)))),
    );
    assert.deepEqual([...ids].sort(), expected.map((c) => c.id).sort(), `#${k} 无漏项`);
  }
});

// ---------- INV-03 搜索口径：visibleCards（全部）与独立 oracle 一致 ----------
test("属性：visibleCards（全部）关键词结果与独立判定一致", () => {
  for (let k = 0; k < 200; k++) {
    const state = randomState();
    const query = pick(["", "alpha", "总结 x", "ANALYZE", "通用"]);
    const kw = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const expected = state.cards
      .filter((c: any) => !c.deletedAt)
      .filter((c: any) => {
        const hay = [c.title, c.titleEn || "", c.prompt, c.promptEn || "",
          ...(c.tags || []), ...(c.tagsEn || []), ...(c.badges || []), ...(c.badgesEn || [])]
          .join("\n").toLowerCase();
        return kw.every((w: string) => hay.includes(w));
      })
      .map((c: any) => c.id).sort();
    const actual = visibleCards(state as any, { categoryId: "cat_all", query, tag: "", badge: "" }, "usage")
      .map((c) => c.id).sort();
    assert.deepEqual(actual, expected, `#${k} query=${query}`);
  }
});

// ---------- INV-04 Markdown 导出→解析回环（标题 / 正文逐字一致） ----------
test("属性：Markdown 回环保持标题与正文（含】【与多行正文）", () => {
  for (let k = 0; k < 150; k++) {
    const cards: any[] = [];
    for (let i = 0, n = int(5) + 1; i < n; i++) {
      // 标题去首尾空白后保证唯一；正文允许 】、【 与多行
      const title = (rstr(TITLE_CHARS, 8).trim() || "t") + "-" + k + "-" + i;
      cards.push({
        id: "p" + i, title, prompt: rprompt(),
        categoryId: pick(["c1", "c2", BUILTIN_IDS.quick]), tags: [], badges: [],
        order: (i + 1) * 100, createdAt: 1, updatedAt: 1, usageCount: 0,
      });
    }
    const state = { version: 1 as const, revision: 1, categories: baseCategories(), cards };
    const parsed = parseMarkdown(exportMarkdown(state));
    assert.equal(parsed.cards.length, cards.length, `#${k} 卡片数量`);
    const byTitle = new Map(parsed.cards.map((c: any) => [c.title, c.prompt]));
    for (const card of cards) {
      assert.equal(byTitle.get(card.title), card.prompt, `#${k} 「${card.title}」正文逐字还原`);
    }
  }
});

// ---------- INV-05 JSON 导出→解析：活跃卡与已删卡分开且不丢 ----------
test("属性：JSON 回环保持活跃卡/已删卡集合", () => {
  for (let k = 0; k < 150; k++) {
    const state = randomState();
    const active = state.cards.filter((c) => !c.deletedAt).map((c) => c.id).sort();
    const deleted = state.cards.filter((c) => c.deletedAt).map((c) => c.id).sort();
    const r = parseJson(exportJson(state as any, null));
    assert.ok(r.ok, `#${k} 可解析`);
    assert.deepEqual(r.data.cards.map((c: any) => c.id).sort(), active, `#${k} 活跃卡`);
    assert.deepEqual(r.data.deletedCards.map((c: any) => c.id).sort(), deleted, `#${k} 已删卡`);
  }
});

// ---------- INV-06 合并导入幂等：同一份备份连导两次只留一份 ----------
test("属性：merge 导入同一批数据两次，第二次全部跳过", () => {
  for (let k = 0; k < 100; k++) {
    const store = new Store(memStorage(), emptyState());
    const incoming: any[] = [];
    for (let i = 0, n = int(6) + 1; i < n; i++) {
      incoming.push({ id: "imp" + k + "_" + i, title: "卡" + i, prompt: rprompt(), tags: [] });
    }
    const first = store.importCards(incoming, [], "merge");
    assert.equal(first.added.length, incoming.length, `#${k} 首次全部导入`);
    const second = store.importCards(incoming, [], "merge");
    assert.equal(second.added.length, 0, `#${k} 二次零新增`);
    assert.equal(second.skipped.length, incoming.length, `#${k} 二次全部跳过`);
  }
});

// ---------- INV-07 软删可见性：删除后不可见、恢复可见、过期清理只删过期 ----------
test("属性：软删/恢复/保留期清理的可见性", () => {
  for (let k = 0; k < 60; k++) {
    const store = new Store(memStorage(), emptyState());
    const ids: string[] = [];
    for (let i = 0, n = int(8) + 1; i < n; i++) ids.push(store.addCard({ title: "卡" + i, prompt: "p" }).id);
    const doomed = ids.filter(() => rnd() < 0.5);
    for (const id of doomed) store.removeCard(id);
    const visible = visibleCards(store.state as any, { categoryId: "cat_all", query: "", tag: "" });
    assert.equal(visible.some((c) => doomed.includes(c.id)), false, `#${k} 已删卡不可见`);
    if (doomed.length) {
      const back = store.restoreCard(doomed[0]) as any;
      assert.ok(back && !back.deletedAt, `#${k} 恢复后不再是删除态`);
      assert.ok(visibleCards(store.state as any, { categoryId: "cat_all", query: "", tag: "" }).some((c) => c.id === doomed[0]), `#${k} 恢复后可见`);
    }
    // 保留期：90 天内不动，超过 90 天才清
    const now = Date.now();
    for (const c of store.state.cards) if (c.deletedAt) c.deletedAt = now - 89 * 86400000;
    assert.equal(store.purgeExpiredDeleted(now), 0, `#${k} 89 天不清理`);
    for (const c of store.state.cards) if (c.deletedAt) c.deletedAt = now - 91 * 86400000;
    const expired = store.state.cards.filter((c) => c.deletedAt).length;
    assert.equal(store.purgeExpiredDeleted(now), expired, `#${k} 过期已删卡全清`);
    assert.equal(store.state.cards.filter((c) => c.deletedAt).length, 0, `#${k} 清理后无残留`);
  }
});

// ---------- INV-08 分类删除规则：内置永不可删，用户分类删除只软删其卡 ----------
test("属性：内置分类拒绝删除；用户分类删除后卡片进最近删除", () => {
  const seeded = seedPresets(emptyState(), 2).state;
  const store = new Store(memStorage(), seeded);
  for (const cat of store.state.categories.filter((c) => c.builtin)) {
    assert.throws(() => store.removeCategory(cat.id), /NOT_DELETABLE/, `内置分类 ${cat.id} 可删是缺陷`);
  }
  for (let k = 0; k < 60; k++) {
    const s = new Store(memStorage(), seedPresets(emptyState(), 2).state);
    const cat = s.addCategory("用户分类" + k);
    const ids: string[] = [];
    for (let i = 0, n = int(4) + 1; i < n; i++) ids.push(s.addCard({ title: "卡" + i, prompt: "p", categoryId: cat.id }).id);
    assert.equal(s.removeCategory(cat.id), ids.length, `#${k} 返回软删数量`);
    assert.equal(s.state.categories.some((c) => c.id === cat.id), false, `#${k} 分类移除`);
    for (const id of ids) assert.ok(s.state.cards.find((c) => c.id === id)!.deletedAt, `#${k} 卡片软删（可恢复）`);
  }
});

// ---------- INV-09 收藏副本：同一源卡最多一份快捷副本，取消不改原卡 ----------
test("属性：收藏幂等、副本唯一、取消收藏不影响原卡", () => {
  for (let k = 0; k < 100; k++) {
    const store = new Store(memStorage(), emptyState());
    const cat = store.addCategory("分类" + k);
    const src = store.addCard({ title: "原文", prompt: rprompt(), categoryId: cat.id });
    const a = store.favoriteCard(src.id) as any;
    const b = store.favoriteCard(src.id) as any;
    assert.equal(a.id, b.id, `#${k} 重复收藏返回同一副本`);
    const copies = store.state.cards.filter((c) => !c.deletedAt && c.sourceCardId === src.id && c.categoryId === BUILTIN_IDS.quick);
    assert.equal(copies.length, 1, `#${k} 副本唯一`);
    store.unfavoriteCard(src.id);
    const original = store.state.cards.find((c) => c.id === src.id)!;
    assert.ok(!original.deletedAt, `#${k} 原卡仍活跃`);
    assert.equal(original.prompt, src.prompt, `#${k} 原卡正文不变`);
  }
});

// ---------- INV-10 使用频次：5 秒窗口内重复调用只计一次 ----------
test("属性：recordUsage 5 秒窗口去重", () => {
  const store = new Store(memStorage(), emptyState());
  const card = store.addCard({ title: "x", prompt: "p" });
  const t0 = 1_000_000;
  for (let i = 0; i < 5; i++) store.recordUsage(card.id, t0 + i * 1000);
  assert.equal(store.state.cards[0].usageCount, 1, "5 秒内只 +1");
  store.recordUsage(card.id, t0 + 6000);
  assert.equal(store.state.cards[0].usageCount, 2, "窗口过后 +1");
});

// ---------- INV-11 JSON 净化：任意嵌套都不改写原型 ----------
test("属性：sanitizeJson 不产生原型污染", () => {
  const keys = ["__proto__", "constructor", "prototype", "polluted", "a"];
  for (let k = 0; k < 200; k++) {
    const build = (depth: number): any => {
      const obj: any = {};
      for (let i = 0, n = int(4); i < n; i++) {
        const key = pick(keys);
        obj[key] = depth > 2 ? pick([1, "x", null]) : rnd() < 0.5 ? build(depth + 1) : pick(["y", 3, true]);
      }
      return obj;
    };
    const raw = JSON.stringify(build(0));
    const clean: any = sanitizeJson(JSON.parse(raw));
    assert.equal(({} as any).polluted, undefined, `#${k} 原型未被污染`);
    const walk = (v: any) => {
      if (!v || typeof v !== "object") return;
      for (const key of Object.keys(v)) {
        assert.ok(!["__proto__", "constructor", "prototype"].includes(key), `#${k} 危险键 ${key} 已剔除`);
        walk(v[key]);
      }
    };
    walk(clean);
  }
});

// ---------- INV-12 浮层定位：任意输入不越界、不产生 NaN ----------
test("属性：clampPopover 任意锚点/尺寸/边界都不越界", () => {
  const margin = 8;
  for (let k = 0; k < 1000; k++) {
    const vw = 200 + int(1800), vh = 200 + int(1000);
    const bw = 120 + int(vw - 120), bh = 120 + int(vh - 120);
    const bounds = { left: int(vw - bw + 1), top: int(vh - bh + 1), right: 0, bottom: 0 };
    bounds.right = bounds.left + bw;
    bounds.bottom = bounds.top + bh;
    const anchor = {
      left: int(vw), top: int(vh), right: 0, bottom: 0,
    };
    anchor.right = anchor.left + int(120);
    anchor.bottom = anchor.top + int(80);
    const w = int(1600) + 10, h = int(1200) + 10;
    const pos = clampPopover(anchor as any, { w, h }, { w: vw, h: vh }, { gap: 6, margin, bounds });
    for (const [name, val] of Object.entries(pos)) {
      if (name === "maxHeight" || name === "flipped") continue;
      assert.ok(Number.isFinite(val as number), `#${k} ${name} 非有限数`);
    }
    assert.ok(pos.left >= bounds.left + margin - 0.001, `#${k} 左边距`);
    assert.ok(pos.top >= bounds.top + margin - 0.001, `#${k} 上边距`);
    if (w <= bw - 2 * margin) assert.ok(pos.left + w <= bounds.right - margin + 0.001, `#${k} 右边不越界`);
    if (h <= bh - 2 * margin) assert.ok(pos.top + h <= bounds.bottom - margin + 0.001, `#${k} 下边不越界`);
    assert.equal(pos.maxHeight !== undefined, h > bh - 2 * margin, `#${k} 超高才给 maxHeight`);
    assert.equal(typeof pos.flipped, "boolean", `#${k} flipped 为布尔`);
  }
});

// ---------- INV-13 HTML 转义：输出不含可执行标签字符 ----------
test("属性：escapeHtml 输出无裸标签字符且可还原", () => {
  const chars = [..."abc<>&\"'中文 "];
  for (let k = 0; k < 300; k++) {
    const raw = rstr(chars, 20);
    const out = escapeHtml(raw);
    assert.ok(!/[<>"']/.test(out), `#${k} 无裸字符`);
    assert.ok(!/&(?!(amp|lt|gt|quot|#39);)/.test(out), `#${k} & 只能是实体开头`);
    const back = out.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
    assert.equal(back, raw, `#${k} 可还原`);
  }
});

// ---------- INV-14 徽标色净化：只保留 #rrggbb（小写），键长 ≤ 40 ----------
test("属性：sanitizeTagColors 只留合法色值", () => {
  const hex = () => "#" + Array.from({ length: 6 }, () => pick("0123456789abcdefABCDEF".split(""))).join("");
  for (let k = 0; k < 200; k++) {
    const input: any = {};
    for (let i = 0, n = int(6); i < n; i++) {
      input[rstr([..."标签abc "], 30) || "k" + i] = pick([hex(), "red", "#12345", "#1234567", 12, null, undefined]);
    }
    const out = sanitizeTagColors(input);
    for (const [key, val] of Object.entries(out)) {
      assert.match(String(val), /^#[0-9a-f]{6}$/, `#${k} 合法色值`);
      assert.ok(key.length <= 40 && key.trim() === key && key.length > 0, `#${k} 键合法`);
      assert.ok(!["__proto__", "constructor", "prototype"].includes(key), `#${k} 危险键剔除`);
    }
  }
});

// ---------- INV-15 迁移幂等 + 非法输入不抛错 ----------
test("属性：migrate 幂等、非法输入返回 null", () => {
  const names = ["学习理解", "内容创作", "", "学习理解", "自定义"];
  for (let k = 0; k < 100; k++) {
    const storage = memStorage();
    const old = {
      categories: Array.from({ length: int(4) + 1 }, () => pick(names)),
      cards: Array.from({ length: int(6) }, (_, i) => ({ title: "t" + i, content: rprompt(), category: pick(names) })),
    };
    const first = migrate(JSON.stringify(old), storage);
    assert.equal(first.version, 1, `#${k} 迁移后版本 1`);
    assert.equal(first.cards.length, old.cards.length, `#${k} 卡片不丢`);
    const catIds = new Set(first.categories.map((c: any) => c.id));
    for (const card of first.cards) assert.ok(catIds.has(card.categoryId), `#${k} 卡片分类可解析`);
    // 幂等：把迁移结果再迁移一次，序列化结果必须完全一致（undefined 字段会被 JSON 丢弃，故用字符串比较）
    const second = migrate(JSON.stringify(first), memStorage());
    assert.equal(JSON.stringify(second), JSON.stringify(first), `#${k} 迁移幂等`);
  }
  assert.equal(migrate("not json", memStorage()), null);
  assert.equal(migrate("", memStorage()), null);
  assert.equal(migrate('{"version":1,"cards":[]}', memStorage()).version, 1);
});

// ---------- INV-16 分类归一化幂等 + 内置 id 必在 ----------
test("属性：normalizeCategories 幂等且内置分类齐全", () => {
  for (let k = 0; k < 200; k++) {
    const categories = Array.from({ length: int(6) }, () => ({
      id: pick(["cat_quick", "cat_all", "cat_import", "c" + int(3)]),
      name: pick(["", " ", "甲", "乙", "cat_all"]),
      order: int(50),
    }));
    // 卡片只引用原始分类 id：归一化后要么保留、要么被归入「新导入」，不允许出现新悬空
    const srcIds = [...new Set(categories.map((c) => c.id))];
    const state: any = {
      categories,
      cards: Array.from({ length: int(6) }, (_, i) => ({
        id: "x" + i, title: "t", prompt: "p",
        categoryId: srcIds.length ? pick(srcIds) : BUILTIN_IDS.import,
      })),
    };
    normalizeCategories(state);
    for (const id of Object.values(BUILTIN_IDS)) {
      assert.ok(state.categories.some((c: any) => c.id === id), `#${k} 内置 ${id} 存在`);
    }
    assert.equal(new Set(state.categories.map((c: any) => c.id)).size, state.categories.length, `#${k} 分类 id 唯一`);
    const ids = new Set(state.categories.map((c: any) => c.id));
    for (const card of state.cards) assert.ok(ids.has(card.categoryId), `#${k} 卡片不指向悬空分类`);
    assert.equal(normalizeCategories(state), false, `#${k} 第二次调用无变化`);
  }
});

// ---------- INV-17 键盘步进：环形可逆、空列表 -1 ----------
test("属性：stepIndex 环形可逆且不越界", () => {
  for (let n = 0; n <= 20; n++) {
    if (!n) { assert.equal(stepIndex(0, 0, 1), -1); continue; }
    for (let i = -1; i < n; i++) {
      const next = stepIndex(i, n, 1);
      const back = stepIndex(next, n, -1);
      assert.ok(next >= 0 && next < n, `n=${n} i=${i} 不越界`);
      if (i >= 0) assert.equal(back, i, `n=${n} i=${i} 可逆`);
      assert.equal(stepIndex(next, n, 1), (next + 1) % n);
    }
  }
});

// ---------- INV-18 版本比较：反对称 + 同类相等 ----------
test("属性：compareVersions 反对称、相等自反", () => {
  const versions = ["1.0.0", "1.0.1", "1.1.0", "2.0.0", "v2.6.0", "2.6.0-beta.1", "10.0.0", "0.0.0"];
  for (const a of versions) {
    assert.equal(compareVersions(a, a), 0, `${a} 自反`);
    for (const b of versions) {
      // 用加法避免 Math.sign 的 0 / -0 差异
      assert.equal(compareVersions(a, b) + compareVersions(b, a), 0, `${a} vs ${b} 反对称`);
    }
  }
  const sorted = [...versions].sort(compareVersions);
  for (let i = 1; i < sorted.length; i++) assert.ok(compareVersions(sorted[i - 1], sorted[i]) <= 0, "排序单调");
});

// ---------- INV-19 命中区间：合法、不重叠、覆盖全部出现 ----------
test("属性：matchRanges 区间合法且覆盖全部出现", () => {
  const textChars = [..."abAB中 文"];
  for (let k = 0; k < 300; k++) {
    const text = rstr(textChars, 24);
    const query = pick(["a", "A", "ab", "中", "文", "a b"]);
    const ranges = matchRanges(text, query);
    const q = query.trim().toLowerCase();
    if (!q) { assert.deepEqual(ranges, []); continue; }
    const hay = text.toLowerCase();
    let occurrences = 0;
    for (let from = 0; ;) {
      const i = hay.indexOf(q, from);
      if (i < 0) break;
      occurrences++;
      from = i + Math.max(1, q.length);
    }
    assert.equal(ranges.length, occurrences, `#${k} 覆盖全部出现`);
    let prevEnd = -1;
    for (const [s, e] of ranges) {
      assert.ok(s >= 0 && e <= text.length && s < e, `#${k} 区间合法`);
      assert.ok(s >= prevEnd, `#${k} 区间不重叠`);
      assert.equal(hay.slice(s, e), q, `#${k} 区间内容正确`);
      prevEnd = e;
    }
  }
});

// ---------- INV-20 Markdown 分段：不抛错且块文本来自原文 ----------
test("属性：markdownBlocks 不抛错且不产生原文外的文本", () => {
  for (let k = 0; k < 300; k++) {
    const text = rprompt();
    const blocks = markdownBlocks(text);
    for (const b of blocks) {
      assert.ok(["p", "li", "h", "code"].includes(b.kind), `#${k} 块类型合法`);
      assert.ok(text.includes(b.text.slice(0, Math.min(4, b.text.length))) || b.text === "", `#${k} 文本来自原文`);
    }
  }
});

// ---------- INV-28 窗口化渲染：小列表全量、大列表按页增长且不越界 ----------
test("属性：windowLimit 小列表全量、大列表分页且封顶", () => {
  const threshold = 300;
  const page = 60;
  for (let k = 0; k < 500; k++) {
    const total = int(1200);
    const limit = windowLimit(total, threshold, page, int(1200));
    assert.ok(limit >= 0 && limit <= total, `#${k} 不越界`);
    if (total <= threshold) {
      assert.equal(limit, total, `#${k} 小列表全量`);
    } else {
      assert.ok(limit >= Math.min(page, total), `#${k} 至少一页`);
      assert.ok(windowLimit(total, threshold, page, limit + page) >= limit, `#${k} 增长单调`);
      assert.equal(windowLimit(total, threshold, page, 1e9), total, `#${k} 封顶到总数`);
    }
  }
});

// ---------- INV-21 持久化：写盘失败不改内存 revision（与磁盘基准一致） ----------
test("属性：每次 save 成功 revision 恰好 +1，失败则不变", () => {
  const storage = memStorage();
  const store = new Store(storage, emptyState());
  let expected = store.state.revision;
  for (let k = 0; k < 30; k++) {
    store.addCard({ title: "卡" + k, prompt: "p" });
    expected += 1;
    assert.equal(store.state.revision, expected, `#${k} 成功后 +1`);
    assert.equal(JSON.parse(storage.getItem(KEYS.state) as string).revision, expected, `#${k} 磁盘一致`);
    if (k === 15) {
      const original = storage.setItem;
      storage.setItem = () => { throw new Error("QuotaExceeded"); };
      assert.throws(() => store.addCard({ title: "失败" + k, prompt: "p" }), /STORAGE_FULL/);
      assert.equal(store.state.revision, expected, `#${k} 失败不改基准`);
      storage.setItem = original;
    }
  }
});
