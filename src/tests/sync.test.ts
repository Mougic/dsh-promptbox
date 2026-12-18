// sync.test.ts — 卡片同步 core（sync.ts / github-sync.ts）
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SYNC_SCHEMA_VERSION,
  applySyncSnapshot,
  extractSyncSnapshot,
  mergeSyncSnapshots,
  syncFailureMessage,
  validateSyncSnapshot,
} from "../core/sync.ts";
import { syncWithGithub } from "../core/github-sync.ts";

function card(overrides: any = {}): any {
  return {
    id: "pp_1",
    title: "标题",
    prompt: "正文 {{变量}}",
    categoryId: "cat_a",
    tags: ["标签"],
    badges: [],
    order: 100,
    createdAt: 1000,
    updatedAt: 2000,
    usageCount: 7,
    lastUsedAt: 3000,
    ...overrides,
  };
}

function category(overrides: any = {}): any {
  return { id: "cat_a", name: "分类A", order: 100, ...overrides };
}

function state(overrides: any = {}): any {
  return {
    version: 1,
    revision: 5,
    categories: [category()],
    cards: [card()],
    links: [{ id: "lnk_1", title: "链接", url: "https://example.com", folderId: null, order: 0, createdAt: 1 }],
    dismissedPresetIds: ["preset_x"],
    dismissedPresetCats: ["cat_old"],
    ...overrides,
  };
}

function snap(overrides: any = {}): any {
  return {
    schemaVersion: SYNC_SCHEMA_VERSION,
    exportedAt: 5000,
    deviceId: "device-a",
    categories: [category()],
    cards: [card({ usageCount: undefined, lastUsedAt: undefined, syncDeviceId: "device-a" })],
    ...overrides,
  };
}

function byId(list: any[], id: string): any {
  return list.find((x) => x.id === id);
}

// ---------- extract ----------

test("extract：剔除 usageCount/lastUsedAt 与收藏夹分类，保留墓碑/收藏/变量定义", () => {
  const s = state({
    categories: [
      category(),
      category({ id: "bm_1", name: "收藏夹", kind: "bookmark-folder" }),
      category({ id: "quick", name: "快捷", builtin: "quick", pinned: true }),
    ],
    cards: [
      card({ manualVars: true, pinned: true }),
      card({ id: "pp_fav", categoryId: "quick", sourceCardId: "pp_1" }),
      card({ id: "pp_del", deletedAt: 4000 }),
    ],
  });
  const out = extractSyncSnapshot(s, "device-a", 9999);
  assert.equal(out.schemaVersion, 1);
  assert.equal(out.exportedAt, 9999);
  assert.equal(out.deviceId, "device-a");
  assert.deepEqual(out.categories.map((c) => c.id), ["cat_a", "quick"]);
  assert.equal(out.cards.length, 3, "墓碑卡也进快照防复活");
  for (const c of out.cards) {
    assert.equal("usageCount" in c, false);
    assert.equal("lastUsedAt" in c, false);
    assert.equal(c.syncDeviceId, "device-a");
  }
  assert.equal(byId(out.cards, "pp_1").manualVars, true);
  assert.equal(byId(out.cards, "pp_1").pinned, true);
  assert.equal(byId(out.cards, "pp_fav").sourceCardId, "pp_1");
  assert.equal(byId(out.cards, "pp_del").deletedAt, 4000);
  // 深拷贝：改快照不影响原 state
  out.cards[0].tags.push("x");
  assert.deepEqual(s.cards[0].tags, ["标签"]);
});

// ---------- validate / Token 不入快照 ----------

test("Token/未知字段不入快照：extract 与 validate 全部白名单清洗", () => {
  const secret = "ghp_SECRET_VALUE";
  const dirtyState = state({
    token: secret,
    githubToken: secret,
    categories: [category({ token: secret })],
    cards: [card({ token: secret, githubToken: secret, anything: secret })],
  });
  const extracted = extractSyncSnapshot(dirtyState, "device-a", 1);
  assert.equal(JSON.stringify(extracted).includes(secret), false);
  assert.equal(JSON.stringify(extracted).includes("token"), false);

  const cleaned = validateSyncSnapshot({
    ...snap(),
    token: secret,
    githubToken: secret,
    settings: { token: secret },
    categories: [category({ token: secret })],
    cards: [card({ token: secret, usageCount: 99, lastUsedAt: 1 })],
  });
  assert.ok(cleaned);
  assert.equal(JSON.stringify(cleaned).includes(secret), false);
  assert.equal("usageCount" in cleaned!.cards[0], false);
});

test("validate：非法结构返回 null，收藏夹分类被丢弃", () => {
  assert.equal(validateSyncSnapshot(null), null);
  assert.equal(validateSyncSnapshot("x"), null);
  assert.equal(validateSyncSnapshot(snap({ schemaVersion: 2 })), null);
  assert.equal(validateSyncSnapshot(snap({ cards: {} })), null);
  assert.equal(validateSyncSnapshot(snap({ exportedAt: "now" })), null);
  assert.equal(validateSyncSnapshot(snap({ cards: [{ title: "无 id" }] })), null);
  assert.equal(validateSyncSnapshot(snap({ cards: [card({ updatedAt: "昨天" })] })), null);

  const ok = validateSyncSnapshot(snap({
    categories: [category(), category({ id: "bm_1", kind: "bookmark-folder" })],
  }));
  assert.ok(ok);
  assert.deepEqual(ok!.categories.map((c) => c.id), ["cat_a"]);
});

// ---------- merge ----------

test("merge LWW：updatedAt 大者胜（两个方向一致）", () => {
  const older = snap({ cards: [card({ title: "旧", updatedAt: 2000, syncDeviceId: "device-a" })] });
  const newer = snap({
    deviceId: "device-b",
    cards: [card({ title: "新", updatedAt: 3000, syncDeviceId: "device-b" })],
  });
  assert.equal(mergeSyncSnapshots(older, newer).cards[0].title, "新");
  assert.equal(mergeSyncSnapshots(newer, older).cards[0].title, "新");
  const merged = mergeSyncSnapshots(older, newer);
  assert.equal(merged.deviceId, "device-a", "deviceId 取 a");
  assert.equal(merged.exportedAt, 5000);
});

test("墓碑防复活：旧快照不能复活已删卡，updatedAt 相等时墓碑优先", () => {
  const aliveOld = snap({ cards: [card({ updatedAt: 2000, syncDeviceId: "device-a" })] });
  const deletedNewer = snap({
    deviceId: "device-b",
    cards: [card({ updatedAt: 3000, deletedAt: 3000, syncDeviceId: "device-b" })],
  });
  assert.equal(mergeSyncSnapshots(aliveOld, deletedNewer).cards[0].deletedAt, 3000);
  assert.equal(mergeSyncSnapshots(deletedNewer, aliveOld).cards[0].deletedAt, 3000);

  // 同一时刻一删一改：墓碑胜，且与参数顺序无关
  const aliveSameTime = snap({ cards: [card({ title: "改", updatedAt: 3000, syncDeviceId: "device-z" })] });
  assert.equal(mergeSyncSnapshots(aliveSameTime, deletedNewer).cards[0].deletedAt, 3000);
  assert.equal(mergeSyncSnapshots(deletedNewer, aliveSameTime).cards[0].deletedAt, 3000);
});

test("merge 平局确定性：syncDeviceId 字典序大者胜", () => {
  const a = snap({ cards: [card({ title: "A 版", updatedAt: 2000, syncDeviceId: "device-a" })] });
  const b = snap({
    deviceId: "device-b",
    cards: [card({ title: "B 版", updatedAt: 2000, syncDeviceId: "device-b" })],
  });
  assert.equal(mergeSyncSnapshots(a, b).cards[0].title, "B 版");
  assert.equal(mergeSyncSnapshots(b, a).cards[0].title, "B 版");
});

test("离线对账：两边各改一张、各加分类，合并后都有", () => {
  const base1 = card({ id: "pp_1", title: "原1", updatedAt: 1000, syncDeviceId: "device-a" });
  const base2 = card({ id: "pp_2", title: "原2", updatedAt: 1000, syncDeviceId: "device-a" });
  const a = snap({
    exportedAt: 6000,
    categories: [category(), category({ id: "cat_a_only", name: "A分类", order: 200 })],
    cards: [{ ...base1, title: "A 改的1", updatedAt: 2000 }, base2],
  });
  const b = snap({
    exportedAt: 7000,
    deviceId: "device-b",
    categories: [category(), category({ id: "cat_b_only", name: "B分类", order: 300 })],
    cards: [base1, { ...base2, title: "B 改的2", updatedAt: 2000, syncDeviceId: "device-b" }],
  });
  const merged = mergeSyncSnapshots(a, b);
  assert.equal(byId(merged.cards, "pp_1").title, "A 改的1");
  assert.equal(byId(merged.cards, "pp_2").title, "B 改的2");
  assert.deepEqual(
    merged.categories.map((c) => c.id).sort(),
    ["cat_a", "cat_a_only", "cat_b_only"],
  );
  assert.equal(merged.exportedAt, 7000);
});

test("merge 分类冲突：exportedAt 较新快照的那条胜", () => {
  const a = snap({ exportedAt: 6000, categories: [category({ name: "新名字" })] });
  const b = snap({ exportedAt: 5000, deviceId: "device-b", categories: [category({ name: "旧名字" })] });
  assert.equal(mergeSyncSnapshots(a, b).categories[0].name, "新名字");
  assert.equal(mergeSyncSnapshots(b, a).categories[0].name, "新名字");
});

// ---------- apply ----------

test("apply：保留 links/dismissed/revision/收藏夹/使用次数，changed 只数卡片", () => {
  const s = state({
    categories: [category(), category({ id: "bm_1", name: "收藏夹", kind: "bookmark-folder" })],
  });
  const linksBefore = s.links;
  const remote = snap({
    deviceId: "device-b",
    exportedAt: 8000,
    categories: [category({ name: "远端改名" }), category({ id: "cat_new", name: "新分类", order: 200 })],
    cards: [
      card({ title: "远端新标题", updatedAt: 9000, syncDeviceId: "device-b" }),
      card({ id: "pp_new", title: "远端新卡", categoryId: "cat_new", updatedAt: 9000, syncDeviceId: "device-b" }),
    ],
  });
  const { changed } = applySyncSnapshot(s, remote);
  assert.equal(changed, 2, "1 张改 + 1 张新增");
  assert.equal(s.links, linksBefore, "links 引用不动");
  assert.deepEqual(s.dismissedPresetIds, ["preset_x"]);
  assert.deepEqual(s.dismissedPresetCats, ["cat_old"]);
  assert.equal(s.revision, 5, "revision 不动，由调用方 save 处理");
  assert.ok(byId(s.categories, "bm_1"), "本地收藏夹分类保留");
  assert.equal(byId(s.categories, "bm_1").kind, "bookmark-folder");
  assert.equal(byId(s.categories, "cat_a").name, "远端改名");
  assert.ok(byId(s.categories, "cat_new"));
  const updated = byId(s.cards, "pp_1");
  assert.equal(updated.title, "远端新标题");
  assert.equal(updated.usageCount, 7, "本地使用次数保留");
  assert.equal(updated.lastUsedAt, 3000);
  assert.equal("syncDeviceId" in updated, false, "syncDeviceId 不写回 state");
  assert.equal(byId(s.cards, "pp_new").usageCount, 0, "远端新卡使用次数从 0 起");
});

test("apply：本地较新不被旧快照覆盖；远端墓碑删本地卡；无变化 changed=0", () => {
  const s = state({ cards: [card({ title: "本地新", updatedAt: 9000 })] });
  const stale = snap({ cards: [card({ title: "远端旧", updatedAt: 2000, syncDeviceId: "device-b" })] });
  assert.equal(applySyncSnapshot(s, stale).changed, 0);
  assert.equal(s.cards[0].title, "本地新");

  const tombstone = snap({
    cards: [card({ updatedAt: 9500, deletedAt: 9500, syncDeviceId: "device-b" })],
  });
  assert.equal(applySyncSnapshot(s, tombstone).changed, 1);
  assert.equal(s.cards[0].deletedAt, 9500);

  // 墓碑之后再 apply 旧的存活快照，不能复活
  assert.equal(applySyncSnapshot(s, stale).changed, 0);
  assert.equal(s.cards[0].deletedAt, 9500);
});

test("apply：非法快照不改动 state", () => {
  const s = state();
  const before = JSON.stringify(s);
  assert.equal(applySyncSnapshot(s, { bogus: true } as any).changed, 0);
  assert.equal(JSON.stringify(s), before);
});

// ---------- 失败原因 ----------

test("syncFailureMessage：分阶段中文原因，各阶段不同且含具体指引", () => {
  const stages = ["connect", "auth", "pull", "merge", "push"] as const;
  const messages = stages.map((stage) => syncFailureMessage(stage, 500));
  assert.equal(new Set(messages).size, stages.length, "各阶段文案互不相同");
  for (const m of messages) assert.ok(m.length > 10 && m !== "失败");
  assert.match(syncFailureMessage("auth", 401), /Token 无效或已过期/);
  assert.match(syncFailureMessage("push", 403), /权限不足/);
  assert.match(syncFailureMessage("push", 409), /重新同步/);
  assert.match(syncFailureMessage("pull", "invalid-remote"), /不是有效的 PromptBox 数据/);
  assert.match(syncFailureMessage("pull", "network"), /网络/);
  // UI 层字符串码同样给出具体原因
  // v3.5.1：连接类失败按真实原因分类，不再一律 UNREACHABLE
  assert.match(syncFailureMessage("connect", "CONNECTION_REFUSED"), /连接被拒绝/);
  assert.match(syncFailureMessage("connect", "PREFLIGHT_FAILED"), /预检/);
  assert.match(syncFailureMessage("auth", "BAD_PAIR_CODE"), /配对码错误或已过期/);
  assert.match(syncFailureMessage("auth", "BAD_TOKEN"), /令牌已失效/);
  assert.match(syncFailureMessage("connect", "BAD_ADDRESS"), /地址格式不正确/);
  assert.match(syncFailureMessage("auth", "NOT_PAIRED"), /配对/);
  assert.match(syncFailureMessage("auth", "GITHUB_NOT_CONFIGURED"), /owner/);
  assert.match(syncFailureMessage("pull", "BAD_SNAPSHOT"), /无效/);
  assert.match(syncFailureMessage("push", "HTTP_409"), /重新同步/);
});

// ---------- GitHub 同步（假 fetch） ----------

const CONFIG = { owner: "me", repo: "promptbox-sync", token: "ghp_SECRET_VALUE" };

function githubFileResponse(snapshot: any, sha = "sha-remote"): any {
  return {
    status: 200,
    json: async () => ({
      sha,
      encoding: "base64",
      content: Buffer.from(JSON.stringify(snapshot), "utf-8").toString("base64"),
    }),
  };
}

test("GitHub pull-merge-push：合并两边、带 sha 推送、Token 只在 Authorization 头", async () => {
  const remote = snap({
    deviceId: "device-b",
    exportedAt: 4000,
    cards: [
      card({ title: "远端旧标题", updatedAt: 2000, syncDeviceId: "device-b" }),
      card({ id: "pp_remote", title: "远端独有卡", prompt: "中文正文 {{主题}}", updatedAt: 2500, syncDeviceId: "device-b" }),
    ],
  });
  const local = snap({
    exportedAt: 6000,
    cards: [
      card({ title: "本地新标题", updatedAt: 3000, syncDeviceId: "device-a" }),
      card({ id: "pp_local", title: "本地独有卡", updatedAt: 2600, syncDeviceId: "device-a" }),
    ],
  });
  const calls: any[] = [];
  const fetchFn = async (url: string, init: any) => {
    calls.push({ url, init });
    if (init.method === "GET") return githubFileResponse(remote);
    return { status: 200, json: async () => ({}) };
  };

  const { snapshot, pushed } = await syncWithGithub({ config: CONFIG, local, fetchFn: fetchFn as any });
  assert.equal(pushed, true);
  assert.equal(byId(snapshot.cards, "pp_1").title, "本地新标题");
  assert.ok(byId(snapshot.cards, "pp_remote"));
  assert.ok(byId(snapshot.cards, "pp_local"));

  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /\/repos\/me\/promptbox-sync\/contents\/cards\.json\?ref=main$/);
  assert.equal(calls[0].init.headers.Authorization, `Bearer ${CONFIG.token}`);
  assert.equal(calls[0].url.includes(CONFIG.token), false);

  const put = calls[1];
  assert.equal(put.init.method, "PUT");
  assert.equal(put.init.headers.Authorization, `Bearer ${CONFIG.token}`);
  assert.equal(put.init.body.includes(CONFIG.token), false, "Token 不进请求体/同步数据");
  const body = JSON.parse(put.init.body);
  assert.equal(body.sha, "sha-remote");
  assert.equal(body.branch, "main");
  assert.match(body.message, /PromptBox sync \d{4}-\d{2}-\d{2}T/, "commit message 含时间");
  const pushedSnapshot = JSON.parse(Buffer.from(body.content, "base64").toString("utf-8"));
  assert.equal(byId(pushedSnapshot.cards, "pp_remote").prompt, "中文正文 {{主题}}", "UTF-8 中文往返无损");
  assert.equal(pushedSnapshot.cards.length, 3);
});

test("GitHub 无变化不推：内容相同（仅 exportedAt/deviceId 不同）只 GET 不 PUT", async () => {
  const local = extractSyncSnapshot(state(), "device-a", 6000);
  const remote = { ...local, exportedAt: 4000, deviceId: "device-b" };
  const calls: any[] = [];
  const fetchFn = async (url: string, init: any) => {
    calls.push({ url, init });
    return githubFileResponse(remote);
  };
  const { snapshot, pushed } = await syncWithGithub({ config: CONFIG, local, fetchFn: fetchFn as any });
  assert.equal(pushed, false);
  assert.equal(calls.length, 1);
  assert.equal(snapshot.cards.length, 1);
});

test("GitHub 远端无文件（404）：创建文件，PUT 不带 sha，支持自定义 path/branch", async () => {
  const local = extractSyncSnapshot(state(), "device-a", 6000);
  const calls: any[] = [];
  const fetchFn = async (url: string, init: any) => {
    calls.push({ url, init });
    if (init.method === "GET") return { status: 404, json: async () => ({}) };
    return { status: 201, json: async () => ({}) };
  };
  const { pushed } = await syncWithGithub({
    config: { ...CONFIG, branch: "sync", path: "data/cards.json" },
    local,
    fetchFn: fetchFn as any,
  });
  assert.equal(pushed, true);
  assert.match(calls[0].url, /\/contents\/data\/cards\.json\?ref=sync$/);
  const body = JSON.parse(calls[1].init.body);
  assert.equal("sha" in body, false);
  assert.equal(body.branch, "sync");
});

test("GitHub 错误分阶段：401/403=auth、GET 500=pull、PUT 409=push、远端坏数据=pull", async () => {
  const local = extractSyncSnapshot(state(), "device-a", 6000);
  const expectStage = async (fetchFn: any, stage: string) => {
    await assert.rejects(
      syncWithGithub({ config: CONFIG, local, fetchFn }),
      (err: any) => {
        assert.equal(err.stage, stage);
        assert.ok(err.message.length > 10);
        assert.equal(err.message.includes(CONFIG.token), false);
        return true;
      },
    );
  };

  await expectStage(async () => ({ status: 401, json: async () => ({}) }), "auth");
  await expectStage(async () => ({ status: 403, json: async () => ({}) }), "auth");
  await expectStage(async () => ({ status: 500, json: async () => ({}) }), "pull");
  await expectStage(async () => { throw new TypeError("fetch failed"); }, "pull");
  // 远端文件不是有效快照：中止且不覆盖
  await expectStage(async () => githubFileResponse({ hello: "world" }), "pull");
  // PUT 冲突
  let call = 0;
  await expectStage(async () => {
    call += 1;
    if (call === 1) return { status: 404, json: async () => ({}) };
    return { status: 409, json: async () => ({}) };
  }, "push");
  // PUT 403 归 auth
  call = 0;
  await expectStage(async () => {
    call += 1;
    if (call === 1) return { status: 404, json: async () => ({}) };
    return { status: 403, json: async () => ({}) };
  }, "auth");
});
