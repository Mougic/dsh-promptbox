// stage1-sync.test.ts — 全面优化阶段1：同步/安全/数据正确性
// A1 分类墓碑 LWW、A2 pin/order bump、A3 配对限速、A4 loopback 严格校验、
// B3 GitHub 紧凑+blobs、B4 哈希探活短路、B5 MD 孤儿、B6 快照伪造/环拒绝、
// B10 冲突另存版、C5 墓碑账本/未来戳钳制、C6 unpair/token 过期。
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  SYNC_SCHEMA_VERSION,
  applySyncSnapshot,
  cardContentHash,
  extractSyncSnapshot,
  mergeSyncSnapshots,
  snapshotContentHash,
  syncFailureMessage,
  validateSyncSnapshot,
} from "../core/sync.ts";
import { Store, emptyState, normalizeCategories } from "../core/store.ts";
import { exportMarkdown, parseMarkdown } from "../core/transfer.ts";
import { syncWithGithub } from "../core/github-sync.ts";
import { runDshLocalSync } from "../core/sync-client.ts";
import { defaultSyncPrefs } from "../core/sync-prefs.ts";
import { isLoopbackAddress, isLoopbackHostHeader, isLoopbackOrigin } from "../host/http-guard.ts";
import { createSyncHandlers } from "../host/sync-route.ts";

const EXT_ORIGIN = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
const LOCAL_ORIGIN = "http://127.0.0.1:3080";
const NOW = 1_700_000_000_000;

function memStorage(): any {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
  };
}

function card(overrides: any = {}): any {
  return {
    id: "pp_1", title: "标题", prompt: "正文", categoryId: "cat_a",
    tags: [], badges: [], order: 100, createdAt: 1000, updatedAt: 2000,
    usageCount: 0, ...overrides,
  };
}

function snap(overrides: any = {}): any {
  return {
    schemaVersion: SYNC_SCHEMA_VERSION,
    exportedAt: 5000,
    deviceId: "device-a",
    categories: [{ id: "cat_a", name: "分类A", order: 100 }],
    cards: [card({ syncDeviceId: "device-a" })],
    ...overrides,
  };
}

const byId = (list: any[], id: string) => list.find((x) => x.id === id);

async function call(handler: any, opts: any = {}): Promise<any> {
  const headers: Record<string, string> = { host: opts.host ?? "127.0.0.1:3080" };
  if (opts.origin !== undefined) headers.origin = opts.origin;
  if (opts.authorization !== undefined) headers.authorization = opts.authorization;
  let raw: string | undefined;
  if (opts.body !== undefined) {
    raw = JSON.stringify(opts.body);
    headers["content-type"] = "application/json";
    headers["content-length"] = String(Buffer.byteLength(raw));
  }
  const req: any = {
    method: opts.method ?? "GET",
    headers,
    socket: { remoteAddress: opts.remoteAddress ?? "127.0.0.1" },
    async *[Symbol.asyncIterator]() {
      if (raw !== undefined) yield Buffer.from(raw);
    },
  };
  const res: any = {
    statusCode: 0, headers: {}, writableEnded: false, headersSent: false, text: "",
    setHeader(name: string, value: string) { this.headers[name.toLowerCase()] = value; },
    end(chunk?: string) { this.text = chunk ?? ""; this.writableEnded = true; },
  };
  await handler(req, res);
  return { status: res.statusCode, json: res.text ? JSON.parse(res.text) : null, text: res.text };
}

async function setupHandlers(t: any) {
  const root = await mkdtemp(path.join(tmpdir(), "promptbox-stage1-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dir = path.join(root, ".dsh");
  let clock = NOW;
  const delays: number[] = [];
  const handlers = createSyncHandlers({
    dir,
    now: () => clock,
    sleep: async (ms: number) => { delays.push(ms); },
  });
  return {
    dir, handlers, delays,
    advance: (ms: number) => { clock += ms; },
  };
}

async function pairToken(handlers: any): Promise<string> {
  const pair = await call(handlers.pair, { method: "POST", origin: LOCAL_ORIGIN });
  assert.equal(pair.status, 200);
  const res = await call(handlers.extension, {
    method: "POST", origin: EXT_ORIGIN, body: { code: pair.json.code },
  });
  assert.equal(res.status, 200);
  assert.ok(res.json.tokenExpiresAt > NOW, "兑换回 token 过期时间");
  return res.json.token;
}

// ---------- A1 分类墓碑 + LWW ----------

test("A1/INV-66：删分类留墓碑，与旧快照合并仍删；改名更新于墓碑才复活", () => {
  const storage = memStorage();
  const store = new Store(storage, emptyState());
  const cat = store.addCategory("待删分类");
  const inner = store.addCard({ title: "卡", prompt: "正文", categoryId: cat.id });
  const oldSnap = extractSyncSnapshot(store.state, "device-a", Date.now());

  store.removeCategory(cat.id);
  assert.equal(byId(store.state.categories, cat.id), undefined);
  assert.ok(byId(store.state.deletedCategories || [], cat.id)?.deletedAt, "墓碑落盘");
  const deletedSnap = extractSyncSnapshot(store.state, "device-a", Date.now());
  assert.ok(byId(deletedSnap.categories, cat.id)?.deletedAt, "墓碑进快照");

  // 旧快照 exportedAt 更新也不能复活（墓碑 updatedAt 胜过无戳旧分类）
  const stale = { ...oldSnap, exportedAt: Date.now() + 60_000 };
  for (const merged of [
    mergeSyncSnapshots(deletedSnap, stale),
    mergeSyncSnapshots(stale, deletedSnap),
  ]) {
    assert.ok(byId(merged.categories, cat.id)?.deletedAt, "合并后仍是墓碑");
  }

  // apply 到还持有该分类的旧 state：分类移除、卡片软删、墓碑保留
  const oldState: any = JSON.parse(JSON.stringify(oldSnap));
  const state: any = {
    version: 1, revision: 1,
    categories: [...emptyState().categories, ...oldState.categories],
    cards: oldState.cards,
  };
  applySyncSnapshot(state, deletedSnap);
  assert.equal(byId(state.categories, cat.id), undefined);
  assert.ok(byId(state.deletedCategories, cat.id)?.deletedAt);
  assert.ok(byId(state.cards, inner.id)?.deletedAt, "叶子分类卡片随删");

  // 删除之后在另一端改名（updatedAt 更新）→ 合法复活
  const renamed = snap({
    categories: [{
      id: cat.id, name: "改名复活", order: 100,
      updatedAt: (byId(deletedSnap.categories, cat.id).deletedAt as number) + 1000,
    }],
    cards: [],
  });
  const merged = mergeSyncSnapshots(deletedSnap, renamed);
  assert.equal(byId(merged.categories, cat.id)?.name, "改名复活");
  assert.equal(byId(merged.categories, cat.id)?.deletedAt, undefined);
});

test("A1：分类改名/排序按 updatedAt LWW，旧快照无戳靠 exportedAt 兜底", () => {
  const newer = snap({ categories: [{ id: "cat_a", name: "新名", order: 200, updatedAt: 9000 }], cards: [] });
  const older = snap({
    exportedAt: 99999, deviceId: "device-b",
    categories: [{ id: "cat_a", name: "旧名", order: 100, updatedAt: 1000 }], cards: [],
  });
  assert.equal(mergeSyncSnapshots(newer, older).categories[0].name, "新名");
  assert.equal(mergeSyncSnapshots(older, newer).categories[0].name, "新名");
  // 两边都无 updatedAt（旧客户端）：exportedAt 新者胜（旧口径不破）
  const a = snap({ exportedAt: 6000, categories: [{ id: "cat_a", name: "A名", order: 100 }], cards: [] });
  const b = snap({ exportedAt: 5000, categories: [{ id: "cat_a", name: "B名", order: 100 }], cards: [] });
  assert.equal(mergeSyncSnapshots(a, b).categories[0].name, "A名");
  assert.equal(mergeSyncSnapshots(b, a).categories[0].name, "A名");
});

// ---------- A2 pin/order bump ----------

test("A2/INV-67：置顶/取消置顶/卡序/分类序都 bump updatedAt 且双向同步", () => {
  const store = new Store(memStorage(), emptyState());
  const cat = store.addCategory("分类X");
  const c1 = store.addCard({ title: "一", prompt: "p", categoryId: cat.id });
  const c2 = store.addCard({ title: "二", prompt: "p", categoryId: cat.id });

  const beforePin = c1.updatedAt;
  store.togglePinCard(c1.id);
  assert.equal(c1.pinned, true);
  assert.ok(c1.updatedAt > beforePin, "置顶 bump");
  const pinnedSnap = extractSyncSnapshot(store.state, "device-a");
  const beforeUnpin = c1.updatedAt;
  store.togglePinCard(c1.id);
  assert.equal(c1.pinned, false);
  assert.ok(c1.updatedAt > beforeUnpin, "取消置顶 bump");
  const unpinnedSnap = extractSyncSnapshot(store.state, "device-a");
  for (const merged of [
    mergeSyncSnapshots(pinnedSnap, unpinnedSnap),
    mergeSyncSnapshots(unpinnedSnap, pinnedSnap),
  ]) {
    assert.equal(byId(merged.cards, c1.id).pinned, false, "取消置顶同步得过去");
  }

  const c2Before = c2.updatedAt;
  store.reorderCards([c2.id, c1.id]);
  assert.ok(c2.updatedAt > c2Before, "改序 bump");
  assert.equal(c2.order, 100);
  assert.equal(c1.order, 200);

  const catBefore = cat.updatedAt || 0;
  store.togglePinCategory(cat.id);
  assert.equal(cat.pinned, true);
  assert.ok((cat.updatedAt || 0) > catBefore, "分类置顶 bump");
  const other = store.addCategory("分类Y");
  const otherBefore = other.updatedAt || 0;
  store.reorderCategories([other.id, cat.id]);
  assert.ok((other.updatedAt || 0) > otherBefore, "分类改序 bump");
});

// ---------- A3 配对限速 ----------

test("A3/INV-71：配对码 5 次输错作废+延迟递增，正确码也不能再用；新码重置", async (t) => {
  const { handlers, delays } = await setupHandlers(t);
  const pair = await call(handlers.pair, { method: "POST", origin: LOCAL_ORIGIN });
  const wrong = pair.json.code === "000000" ? "000001" : "000000";
  for (let i = 0; i < 4; i++) {
    const res = await call(handlers.extension, {
      method: "POST", origin: EXT_ORIGIN, body: { code: wrong },
    });
    assert.equal(res.status, 401);
    assert.equal(res.json.code, "BAD_PAIR_CODE");
  }
  const fifth = await call(handlers.extension, {
    method: "POST", origin: EXT_ORIGIN, body: { code: wrong },
  });
  assert.equal(fifth.status, 429);
  assert.equal(fifth.json.code, "PAIR_RATE_LIMITED");
  assert.deepEqual(delays, [100, 200, 400, 800, 1600], "失败延迟指数递增");

  const correctNow = await call(handlers.extension, {
    method: "POST", origin: EXT_ORIGIN, body: { code: pair.json.code },
  });
  assert.equal(correctNow.status, 429, "作废后正确码也被锁");

  // DSH 重新生成配对码重置限速，兑换恢复
  const token = await pairToken(handlers);
  assert.ok(token.length >= 32);
});

test("A3：无配对码时乱猜 5 次同样锁定", async (t) => {
  const { handlers } = await setupHandlers(t);
  let last: any;
  for (let i = 0; i < 5; i++) {
    last = await call(handlers.extension, {
      method: "POST", origin: EXT_ORIGIN, body: { code: "123456" },
    });
  }
  assert.equal(last.status, 429);
  assert.match(syncFailureMessage("auth", "PAIR_RATE_LIMITED"), /重新生成配对码/);
});

// ---------- A4 loopback 严格校验 ----------

test("A4/INV-72：loopback 严格校验拒 127.evil.com 等前缀绕过", () => {
  for (const ok of ["127.0.0.1", "127.1.2.3", "127.255.255.254", "::1", "::ffff:127.0.0.1"]) {
    assert.equal(isLoopbackAddress(ok), true, ok);
  }
  for (const bad of [
    "127.evil.com", "127.0.0.1.evil.com", "127.0.0", "127.0.0.256",
    "0127.0.0.1", "128.0.0.1", "0.0.0.0", "localhost", "", null, undefined,
  ]) {
    assert.equal(isLoopbackAddress(bad as any), false, String(bad));
  }
  for (const ok of ["127.0.0.1:3080", "localhost:3080", "[::1]:3080", "127.9.9.9", "LOCALHOST"]) {
    assert.equal(isLoopbackHostHeader(ok), true, ok);
  }
  for (const bad of [
    "127.evil.com", "127.evil.com:3080", "localhost.evil.com", "evil-localhost",
    "127.0.0.1.evil.com:3080", "127.0.0.1:abc", "[::1]x", "user@127.0.0.1", "",
  ]) {
    assert.equal(isLoopbackHostHeader(bad), false, bad);
  }
  assert.equal(isLoopbackOrigin("http://127.evil.com:3080"), false);
  assert.equal(isLoopbackOrigin("http://127.0.0.1:3080"), true);
  assert.equal(isLoopbackOrigin(undefined), true, "同源无 Origin 放行口径不变");
});

// ---------- B3 GitHub 紧凑 + blobs ----------

test("B3：GitHub 大文件走 blobs API、推送紧凑 JSON、拿不到报大文件文案", async () => {
  const local = snap({ cards: [card(), card({ id: "pp_local", title: "本地独有", updatedAt: 2500 })] });
  const remote = snap({ deviceId: "device-b", cards: [card({ title: "远端", updatedAt: 3000 })] });
  const calls: any[] = [];
  const fetchFn = async (url: string, init: any) => {
    calls.push({ url, init });
    if (url.includes("/git/blobs/")) {
      return {
        status: 200,
        json: async () => ({
          encoding: "base64",
          content: Buffer.from(JSON.stringify(remote), "utf-8").toString("base64"),
        }),
      };
    }
    if (init.method === "GET") {
      // >1MB 时 contents GET 的真实形态：有 sha、无 content
      return { status: 200, json: async () => ({ sha: "big-sha", size: 2_000_000, encoding: "none", content: "" }) };
    }
    return { status: 200, json: async () => ({}) };
  };
  const config = { owner: "me", repo: "promptbox-sync", token: "tok-test" };
  const { snapshot, pushed } = await syncWithGithub({ config, local, fetchFn: fetchFn as any });
  assert.equal(pushed, true);
  assert.equal(byId(snapshot.cards, "pp_1").title, "远端");
  assert.ok(calls.some((c) => c.url.includes("/git/blobs/big-sha")), "走了 blobs API");
  const put = calls.find((c) => c.init.method === "PUT");
  const pushedJson = Buffer.from(JSON.parse(put.init.body).content, "base64").toString("utf-8");
  assert.equal(pushedJson.includes("\n  \""), false, "紧凑 JSON 无美化缩进");
  assert.ok(pushedJson.length < JSON.stringify(snapshot, null, 2).length);

  // blobs 也无内容 → 明确大文件文案，不误报数据无效
  const fetchEmpty = async (url: string, init: any) => {
    if (url.includes("/git/blobs/")) {
      return { status: 200, json: async () => ({ encoding: "none", content: "" }) };
    }
    return { status: 200, json: async () => ({ sha: "big-sha", encoding: "none", content: "" }) };
  };
  await assert.rejects(
    syncWithGithub({ config, local, fetchFn: fetchEmpty as any }),
    (err: any) => err.code === "remote-too-large" && /过大/.test(err.message),
  );
});

// ---------- B4 哈希探活短路 ----------

test("B4/INV-73：本地同步无变更轮近零流量；旧 host 自动回退全量", async (t) => {
  const { handlers } = await setupHandlers(t);
  const storage = memStorage();
  const state: any = emptyState();
  state.cards = Array.from({ length: 200 }, (_, i) => card({
    id: "pp_" + i, title: "卡" + i, prompt: "正文内容".repeat(10), categoryId: "cat_import",
    order: (i + 1) * 100,
  }));
  const store = new Store(storage, state);
  const prefs = { ...defaultSyncPrefs(), deviceId: "device-a" };

  let bytes = 0;
  const fetchFn = async (url: string, init: any) => {
    bytes += Buffer.byteLength(init.body || "");
    const res = await call(handlers.local, {
      method: "POST", origin: LOCAL_ORIGIN, body: JSON.parse(init.body),
    });
    bytes += Buffer.byteLength(res.text);
    return {
      ok: res.status >= 200 && res.status < 300,
      status: res.status,
      json: async () => res.json,
    };
  };
  const first = await runDshLocalSync({ store, storage, prefs, fetchFn: fetchFn as any });
  assert.equal(first.ok, true, first.message);
  const firstBytes = bytes;
  bytes = 0;
  const second = await runDshLocalSync({ store, storage, prefs, fetchFn: fetchFn as any });
  assert.equal(second.ok, true, second.message);
  assert.equal(second.changed, 0);
  assert.ok(bytes < 400, `无变更轮流量 ${bytes}B 应近零（首轮 ${firstBytes}B）`);
  assert.ok(firstBytes > 20_000, "首轮确为全量");

  // 旧 host：探活回 BAD_SNAPSHOT，客户端回退全量 POST 仍成功
  const oldHostFetch = async (_url: string, init: any) => {
    const body = JSON.parse(init.body);
    if (!body.snapshot) {
      return { ok: false, status: 400, json: async () => ({ code: "BAD_SNAPSHOT" }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, snapshot: body.snapshot }) };
  };
  const prefs2 = { ...defaultSyncPrefs(), deviceId: "device-a" };
  const fallback = await runDshLocalSync({
    store, storage, prefs: prefs2, fetchFn: oldHostFetch as any,
  });
  assert.equal(fallback.ok, true, fallback.message);
});

// ---------- B5 MD 孤儿 ----------

test("B5/INV-69：MD 导出孤儿卡归新导入不丢，回环可读", () => {
  const state: any = {
    version: 1, revision: 1,
    categories: [
      { id: "cat_quick", name: "快捷区", builtin: "quick", order: 0 },
      { id: "cat_all", name: "全部", builtin: "all", order: 1 },
      { id: "cat_import", name: "新导入", builtin: "import", order: 999900 },
      { id: "cat_a", name: "分类A", order: 100 },
    ],
    cards: [
      card({ id: "pp_ok", title: "正常卡" }),
      card({ id: "pp_orphan", title: "孤儿卡", categoryId: "cat_gone" }),
      card({ id: "pp_all", title: "全部卡", categoryId: "cat_all" }),
      card({ id: "pp_del", title: "已删卡", categoryId: "cat_gone", deletedAt: 3000 }),
    ],
  };
  const md = exportMarkdown(state);
  assert.match(md, /孤儿卡/);
  assert.match(md, /全部卡/);
  assert.equal(md.includes("已删卡"), false, "已删卡仍不导出");
  const parsed = parseMarkdown(md);
  const titles = parsed.cards.map((c: any) => c.title).sort();
  assert.deepEqual(titles, ["全部卡", "孤儿卡", "正常卡"]);
  const orphan = parsed.cards.find((c: any) => c.title === "孤儿卡");
  assert.equal(orphan.categoryName, "新导入");
});

// ---------- B6 快照伪造/环 ----------

test("B6/INV-68：快照内置分类伪造与分类环/超深一律拒绝", () => {
  const forged = [
    [{ id: "cat_x", name: "伪造", order: 0, builtin: "quick" }],
    [{ id: "cat_quick", name: "快捷区", order: 0, builtin: "all" }],
    [{ id: "cat_quick", name: "快捷区", order: 0 }],
    [{ id: "cat_learn", name: "学习", order: 0, builtin: "quick" }],
    [{ id: "cat_x", name: "伪造", order: 0, builtin: "primary" }],
  ];
  for (const categories of forged) {
    assert.equal(validateSyncSnapshot(snap({ categories, cards: [] })), null, JSON.stringify(categories));
  }
  const legit = snap({
    categories: [
      { id: "cat_quick", name: "快捷区", order: 0, builtin: "quick" },
      { id: "cat_learn", name: "学习", order: 100, builtin: "primary" },
      { id: "cat_a", name: "分类A", order: 200 },
    ],
    cards: [],
  });
  assert.ok(validateSyncSnapshot(legit));

  const cycle = snap({
    categories: [
      { id: "cat_a", name: "A", order: 0, parentId: "cat_b" },
      { id: "cat_b", name: "B", order: 0, parentId: "cat_a" },
    ],
    cards: [],
  });
  assert.equal(validateSyncSnapshot(cycle), null, "环拒绝");
  const selfCycle = snap({
    categories: [{ id: "cat_a", name: "A", order: 0, parentId: "cat_a" }], cards: [],
  });
  assert.equal(validateSyncSnapshot(selfCycle), null, "自环拒绝");
  const deep = snap({
    categories: Array.from({ length: 6 }, (_, i) => ({
      id: "cat_" + i, name: "层" + i, order: i,
      ...(i ? { parentId: "cat_" + (i - 1) } : {}),
    })),
    cards: [],
  });
  assert.equal(validateSyncSnapshot(deep), null, "超 5 级拒绝");

  // 两份各自合法、合并成环：确定性断环且结果可通过校验
  const a = snap({
    categories: [
      { id: "cat_a", name: "A", order: 0, parentId: "cat_b", updatedAt: 1000 },
      { id: "cat_b", name: "B", order: 0, updatedAt: 1000 },
    ],
    cards: [],
  });
  const b = snap({
    deviceId: "device-b",
    categories: [
      { id: "cat_a", name: "A", order: 0, updatedAt: 1000 },
      { id: "cat_b", name: "B", order: 0, parentId: "cat_a", updatedAt: 2000 },
    ],
    cards: [],
  });
  const merged = mergeSyncSnapshots(a, b);
  assert.ok(validateSyncSnapshot(merged), "合并断环后合法");
  assert.equal(
    snapshotContentHash(merged),
    snapshotContentHash(mergeSyncSnapshots(b, a)),
    "断环与参数顺序无关",
  );
});

// ---------- B10 冲突另存版 ----------

test("B10/INV-74：双端同改另存冲突版（橙点标记），顺序编辑不另存，重复合并幂等", () => {
  const base = card({ title: "原标题", prompt: "原正文", updatedAt: 2000 });
  const baseHash = cardContentHash(base);
  const a = snap({ cards: [{ ...base, title: "A 改", updatedAt: 3000, baseHash, syncDeviceId: "device-a" }] });
  const b = snap({
    deviceId: "device-b",
    cards: [{ ...base, title: "B 改", prompt: "B 正文", updatedAt: 4000, baseHash, syncDeviceId: "device-b" }],
  });
  const merged = mergeSyncSnapshots(a, b);
  assert.equal(byId(merged.cards, "pp_1").title, "B 改", "新者胜");
  const copy = merged.cards.find((c: any) => c.conflictOf === "pp_1");
  assert.ok(copy, "败版另存");
  assert.match(copy.title, /A 改（同步冲突版）/);
  assert.ok(copy.conflictAt >= 4000);
  assert.equal(merged.cards.length, 2);

  // 幂等/吸收：再合并任一旧版不增殖
  assert.equal(mergeSyncSnapshots(merged, a).cards.length, 2);
  assert.equal(mergeSyncSnapshots(merged, merged).cards.length, 2);
  assert.equal(
    snapshotContentHash(mergeSyncSnapshots(a, b)),
    snapshotContentHash(mergeSyncSnapshots(b, a)),
    "冲突合并交换律",
  );

  // 顺序编辑：B 基于 A 的新版再改（baseHash 已推进）→ 不另存
  const aCard = a.cards[0];
  const sequential = snap({
    deviceId: "device-b",
    cards: [{
      ...aCard, title: "B 接着改", updatedAt: 5000,
      baseHash: cardContentHash(aCard), syncDeviceId: "device-b",
    }],
  });
  const merged2 = mergeSyncSnapshots(a, sequential);
  assert.equal(merged2.cards.length, 1);
  assert.equal(merged2.cards[0].title, "B 接着改");
});

// ---------- C5 账本/未来戳 ----------

test("C5/INV-75：未来时间戳钳制；墓碑超期清理进账本，旧设备不复活", () => {
  const future = NOW + 365 * 24 * 3600 * 1000;
  const validated = validateSyncSnapshot(snap({
    exportedAt: future,
    cards: [card({ updatedAt: future, deletedAt: future })],
    categories: [{ id: "cat_a", name: "分类A", order: 100, updatedAt: future }],
  }), NOW);
  assert.ok(validated);
  assert.ok(validated!.exportedAt <= NOW + 5 * 60 * 1000);
  assert.ok(validated!.cards[0].updatedAt <= NOW + 5 * 60 * 1000);
  assert.ok(validated!.categories[0].updatedAt <= NOW + 5 * 60 * 1000);

  // 卡墓碑超期清理 → 账本；旧存活快照合并后仍不存在
  const store = new Store(memStorage(), emptyState());
  const cat = store.addCategory("分类Z");
  const c = store.addCard({ title: "待删", prompt: "p", categoryId: cat.id });
  const aliveSnap = extractSyncSnapshot(store.state, "device-a");
  store.removeCard(c.id);
  const purged = store.purgeExpiredDeleted(Date.now() + 91 * 24 * 3600 * 1000);
  assert.ok(purged >= 1);
  assert.equal(byId(store.state.cards, c.id), undefined, "墓碑本体已清理");
  assert.ok((store.state.tombstoneLedger || []).some((e: any) => e.id === c.id && e.kind === "card"));
  const afterPurge = extractSyncSnapshot(store.state, "device-a");
  const merged = mergeSyncSnapshots(afterPurge, aliveSnap);
  assert.equal(byId(merged.cards, c.id), undefined, "账本压制旧存活副本");

  // 分类墓碑超期清理 → 账本同样防复活
  store.removeCategory(cat.id);
  store.purgeExpiredDeleted(Date.now() + 200 * 24 * 3600 * 1000);
  assert.equal(byId(store.state.deletedCategories || [], cat.id), undefined);
  const merged2 = mergeSyncSnapshots(extractSyncSnapshot(store.state, "device-a"), aliveSnap);
  assert.equal(byId(merged2.categories, cat.id), undefined, "分类账本防复活");
});

// ---------- C6 unpair / token 过期 ----------

test("C6/INV-76：unpair 吊销（DSH 路由+扩展自助）、token 过期、旧 token 迁移补期限", async (t) => {
  const { handlers, advance, dir } = await setupHandlers(t);
  const token = await pairToken(handlers);
  const auth = "Bearer " + token;
  let res = await call(handlers.extension, { method: "GET", origin: EXT_ORIGIN, authorization: auth });
  assert.equal(res.status, 200);

  // DSH 侧 unpair 后旧 token 立即失效
  res = await call(handlers.unpair, { method: "POST", origin: LOCAL_ORIGIN });
  assert.equal(res.status, 200);
  res = await call(handlers.extension, { method: "GET", origin: EXT_ORIGIN, authorization: auth });
  assert.equal(res.status, 401);
  assert.equal(res.json.code, "BAD_TOKEN");

  // 扩展自助 unpair
  const token2 = await pairToken(handlers);
  res = await call(handlers.extension, {
    method: "POST", origin: EXT_ORIGIN, authorization: "Bearer " + token2,
    body: { action: "unpair" },
  });
  assert.equal(res.status, 200);
  res = await call(handlers.extension, {
    method: "GET", origin: EXT_ORIGIN, authorization: "Bearer " + token2,
  });
  assert.equal(res.status, 401);

  // token 过期（180 天）
  const token3 = await pairToken(handlers);
  advance(181 * 24 * 3600 * 1000);
  res = await call(handlers.extension, {
    method: "GET", origin: EXT_ORIGIN, authorization: "Bearer " + token3,
  });
  assert.equal(res.status, 401);
  assert.equal(res.json.code, "TOKEN_EXPIRED");
  assert.match(syncFailureMessage("auth", "TOKEN_EXPIRED"), /重新生成配对码/);

  // 旧版存储（只有 tokenHash 无期限）：仍可用，首次写盘补期限
  const legacy = await setupHandlers(t);
  await mkdir(legacy.dir, { recursive: true });
  const legacyToken = "legacy-token-value";
  await writeFile(path.join(legacy.dir, "promptbox-sync.json"), JSON.stringify({
    tokenHash: createHash("sha256").update(legacyToken).digest("hex"),
  }));
  res = await call(legacy.handlers.extension, {
    method: "GET", origin: EXT_ORIGIN, authorization: "Bearer " + legacyToken,
  });
  assert.equal(res.status, 200, "旧 token 不立即失效");
  res = await call(legacy.handlers.extension, {
    method: "POST", origin: EXT_ORIGIN, authorization: "Bearer " + legacyToken,
    body: { snapshot: snap() },
  });
  assert.equal(res.status, 200);
  const stored = JSON.parse(await readFile(path.join(legacy.dir, "promptbox-sync.json"), "utf-8"));
  assert.ok(stored.tokenExpiresAt > NOW, "迁移补 180 天期限");
  void dir;
});

// ---------- 向后兼容 ----------

test("兼容：旧快照/旧 state（无新字段）校验、合并、归一化零破坏", () => {
  const oldSnap = {
    schemaVersion: 1, exportedAt: 5000, deviceId: "old-device",
    categories: [
      { id: "cat_quick", name: "快捷区", builtin: "quick", order: 0 },
      { id: "cat_a", name: "分类A", order: 100 },
    ],
    cards: [{
      id: "pp_1", title: "旧卡", prompt: "正文", categoryId: "cat_a",
      tags: [], badges: [], order: 100, createdAt: 1000, updatedAt: 2000,
    }],
  };
  assert.ok(validateSyncSnapshot(oldSnap));
  const state: any = emptyState();
  const { changed } = applySyncSnapshot(state, oldSnap as any);
  assert.ok(changed >= 1);
  assert.equal(byId(state.cards, "pp_1").title, "旧卡");

  const oldState: any = {
    version: 1, revision: 3,
    categories: [...emptyState().categories, { id: "cat_a", name: "分类A", order: 100 }],
    cards: [card()],
  };
  normalizeCategories(oldState);
  assert.ok(byId(oldState.categories, "cat_a"));
  assert.equal(oldState.deletedCategories, undefined, "旧数据不强加新字段");
});

// ---------- 属性测试：随机多轮合并 ----------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("INV-70 属性：随机快照合并交换律/幂等/吸收（300 轮）", () => {
  const rand = mulberry32(0x57a6e1);
  const pick = <T,>(list: T[]): T => list[Math.floor(rand() * list.length)];
  const randomSnap = (device: string): any => {
    const categories: any[] = [];
    for (let i = 0; i < 4; i++) {
      if (rand() < 0.25) continue;
      const cat: any = {
        id: "cat_" + i, name: "分类" + i + pick(["", "改", "新"]),
        order: i * 100, syncDeviceId: device,
      };
      if (rand() < 0.8) cat.updatedAt = Math.floor(rand() * 10000);
      if (rand() < 0.2) cat.deletedAt = Math.floor(rand() * 10000);
      if (rand() < 0.3) cat.pinned = rand() < 0.5;
      if (i > 0 && rand() < 0.3) cat.parentId = "cat_" + Math.floor(rand() * i);
      categories.push(cat);
    }
    const cards: any[] = [];
    for (let i = 0; i < 6; i++) {
      if (rand() < 0.2) continue;
      const base = card({ id: "pp_" + i, title: "原" + i, updatedAt: 1000 });
      const c: any = {
        ...base,
        title: "卡" + i + pick(["", "A改", "B改"]),
        prompt: "正文" + pick(["", "x", "y"]),
        categoryId: "cat_" + Math.floor(rand() * 4),
        order: Math.floor(rand() * 5) * 100,
        updatedAt: Math.floor(rand() * 10000),
        syncDeviceId: device,
      };
      if (rand() < 0.5) c.baseHash = cardContentHash(base);
      if (rand() < 0.15) c.deletedAt = c.updatedAt;
      if (rand() < 0.3) c.pinned = rand() < 0.5;
      cards.push(c);
    }
    const tombstones = rand() < 0.4
      ? [{ id: "pp_" + Math.floor(rand() * 6), kind: "card", deletedAt: Math.floor(rand() * 10000) }]
      : [];
    return {
      schemaVersion: SYNC_SCHEMA_VERSION,
      exportedAt: Math.floor(rand() * 10000),
      deviceId: device, categories, cards,
      ...(tombstones.length ? { tombstones } : {}),
    };
  };

  for (let round = 0; round < 300; round++) {
    const a = randomSnap("device-a");
    const b = randomSnap("device-b");
    const ab = mergeSyncSnapshots(a, b, NOW);
    const ba = mergeSyncSnapshots(b, a, NOW);
    assert.equal(snapshotContentHash(ab), snapshotContentHash(ba), `交换律 round=${round}`);
    assert.equal(
      snapshotContentHash(mergeSyncSnapshots(ab, ab, NOW)),
      snapshotContentHash(ab),
      `幂等 round=${round}`,
    );
    assert.equal(
      snapshotContentHash(mergeSyncSnapshots(ab, b, NOW)),
      snapshotContentHash(ab),
      `吸收 round=${round}`,
    );
    assert.ok(validateSyncSnapshot(ab, NOW), `合并结果合法 round=${round}`);
  }
});
