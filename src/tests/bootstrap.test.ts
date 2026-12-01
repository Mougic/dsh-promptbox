// bootstrap.test.ts — 启动装配（迁移 / 预置注入 / 写盘策略）
import { test } from "node:test";
import assert from "node:assert/strict";
import { bootstrapState, bootstrapUI, PLUGIN_VERSION } from "../core/bootstrap.ts";
import pkg from "../../package.json" with { type: "json" };

function memStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem(k: string) { return data.get(k) ?? null; },
    setItem(k: string, v: string) { data.set(k, v); },
    removeItem(k: string) { data.delete(k); },
  };
}

test("bootstrapState：空库 → 35 预置卡 + 10 分类，已持久化", () => {
  const s = memStorage();
  const store = bootstrapState(s);
  assert.equal(store.state.cards.length, 35);
  assert.equal(store.state.categories.length, 10);
  assert.ok(s.getItem("dsh.prompt-Box.state.v1"), "已写回存储");
});

test("bootstrapState：重启不重复注入预置", () => {
  const s = memStorage();
  const s1 = bootstrapState(s);
  s1.addCard({ title: "我的卡", prompt: "" });
  const s2 = bootstrapState(s);
  assert.equal(s2.state.cards.length, 36);
  assert.ok(s2.state.cards.some((c) => c.title === "我的卡"), "用户卡保留");
});

test("bootstrapState：旧数据迁移 + 同名预置分类合并", () => {
  const s = memStorage();
  s.setItem("dsh.prompt-Box.state.v1", JSON.stringify({
    categories: ["学习理解"],
    cards: [{ id: "c1", title: "旧卡", content: "C", category: "学习理解" }],
  }));
  const store = bootstrapState(s);
  assert.equal(store.migrated, true);
  const learns = store.state.categories.filter((c) => c.name === "学习理解");
  assert.equal(learns.length, 1, "不出现两个同名 Tab");
  assert.equal(learns[0].id, "cat_learn", "复用预置 id");
  assert.equal(store.state.cards.length, 36, "35 预置 + 1 用户卡");
  assert.ok(store.state.cards.some((c) => c.title === "旧卡"));
  assert.ok(s.getItem("dsh.prompt-Box.state.v0.backup"), "迁移前备份已写");
});

test("bootstrapUI：加载 UI 偏好", () => {
  const s = memStorage();
  const ui = bootstrapUI(s);
  assert.equal(ui.activeCategoryId, "cat_quick");
});

// ---------- 本轮修复回归 ----------
test("迁移失败：原始键不被覆盖，备份保全，persistSuppressed 生效", () => {
  const s = memStorage();
  s.setItem("dsh.prompt-Box.state.v1", "{损坏");
  const store = bootstrapState(s);
  assert.equal(store.migrateFailed, true);
  assert.equal(s.getItem("dsh.prompt-Box.state.v1"), "{损坏", "原始键原样保留");
  assert.equal(s.getItem("dsh.prompt-Box.state.v0.backup"), "{损坏", "备份已保全");
  assert.equal(store.persistSuppressed, true);
  store.addCard({ title: "X", prompt: "" });
  assert.equal(s.getItem("dsh.prompt-Box.state.v1"), "{损坏", "save 被抑制");
});

test("存储满：启动不崩溃，降级只读并标记 storageFull", () => {
  const s = memStorage();
  s.setItem = () => { throw new Error("QuotaExceeded"); };
  const store = bootstrapState(s);
  assert.equal(store.storageFull, true);
  assert.equal(store.readOnly, true);
  assert.throws(() => store.addCard({ title: "A", prompt: "" }), /READ_ONLY|STORAGE_FULL/);
});

test("启动无变化时不写盘（revision 不空转）", () => {
  const s = memStorage();
  const r1 = bootstrapState(s);
  const raw1 = s.getItem("dsh.prompt-Box.state.v1");
  const r2 = bootstrapState(s);
  assert.equal(s.getItem("dsh.prompt-Box.state.v1"), raw1, "存储内容不变");
  assert.equal(r2.state.revision, r1.state.revision);
});

test("PLUGIN_VERSION 与 package.json 主版本一致", () => {
  const major = parseInt(String(pkg.version).split(".")[0], 10);
  assert.equal(PLUGIN_VERSION, major);
});
