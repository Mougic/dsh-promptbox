// bootstrap.test.ts — 启动装配（首装注入 / 老数据零预置变化 / 迁移 / 写盘策略）
// v3.0 口径：主键完全不存在才算全新安装并注入预置；主键存在（有效旧数据、
// 旧结构迁移、损坏迁移失败）一律不注入、不更新、不复活预置。
import { test } from "node:test";
import assert from "node:assert/strict";
import { bootstrapState, bootstrapUI, PLUGIN_VERSION } from "../core/bootstrap.ts";
import pkg from "../../package.json" with { type: "json" };

const STATE_KEY = "dsh.prompt-Box.state.v1";

function memStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem(k: string) { return data.get(k) ?? null; },
    setItem(k: string, v: string) { data.set(k, v); },
    removeItem(k: string) { data.delete(k); },
  };
}

test("bootstrapState：全新安装（主键不存在）→ 35 预置卡 + 10 分类，已持久化", () => {
  const s = memStorage();
  const store = bootstrapState(s);
  assert.equal(store.presetInjected, true, "仅首装注入为真");
  assert.equal(store.state.cards.length, 35);
  assert.equal(store.state.categories.length, 10);
  const counts: Record<string, number> = {};
  for (const c of store.state.cards) counts[c.categoryId] = (counts[c.categoryId] || 0) + 1;
  assert.deepEqual(counts, {
    cat_quick: 5, cat_learn: 4, cat_write: 4, cat_analyze: 6,
    cat_ideate: 4, cat_execute: 4, cat_deconstruct: 4, cat_teach: 4,
  });
  // 首装分类名 emoji 不被归一化覆盖
  assert.deepEqual(
    store.state.categories.map((c: any) => c.name),
    ["⚡ 快捷区", "全部", "📖 学习理解", "✍ 内容创作", "🔍 分析判断",
     "💡 构思设计", "⚙ 工程执行", "🔧 拆解复刻", "🎓 教学表达", "新导入"],
  );
  const persisted = JSON.parse(s.getItem(STATE_KEY)!);
  assert.equal(persisted.cards.length, 35, "已写回存储");
  assert.equal(persisted.categories.length, 10);
});

test("bootstrapState：重启不重复注入，用户卡保留", () => {
  const s = memStorage();
  const s1 = bootstrapState(s);
  s1.addCard({ title: "我的卡", prompt: "" });
  const s2 = bootstrapState(s);
  assert.equal(s2.presetInjected, false);
  assert.equal(s2.state.cards.length, 36);
  assert.equal(s2.state.categories.length, 10);
  assert.ok(s2.state.cards.some((c: any) => c.title === "我的卡"), "用户卡保留");
});

test("bootstrapState：旧数据重启零预置变化（用户卡/presetHasUpdate/删过预置），不写盘", () => {
  const s = memStorage();
  const oldState = {
    version: 1,
    revision: 7,
    categories: [
      { id: "cat_quick", name: "⚡ 快捷区", nameEn: "⚡ Quick Access", builtin: "quick", order: 0 },
      { id: "cat_all", name: "全部", nameEn: "All", builtin: "all", order: 1 },
      { id: "cat_learn", name: "📖 学习理解", nameEn: "📖 Learning & Understanding", builtin: "primary", order: 100 },
      { id: "cat_import", name: "新导入", nameEn: "New Imports", builtin: "import", order: 999900 },
    ],
    cards: [
      {
        id: "pp_user1", title: "我的卡", prompt: "P", categoryId: "cat_learn",
        tags: [], badges: [], order: 100, createdAt: 1, updatedAt: 2, usageCount: 3,
      },
      {
        // 用户改过的旧预置卡，带旧版 presetHasUpdate 标记：原样保留，不更新、不清标记
        id: "pp_learn-translate", presetId: "learn-translate", presetVersion: 2,
        userModified: true, presetHasUpdate: true,
        title: "我改的翻译", prompt: "旧正文", categoryId: "cat_learn",
        tags: [], badges: ["🌐 通用"], order: 200, createdAt: 1, updatedAt: 2, usageCount: 0,
      },
    ],
    // learn-summary 已被用户删除、cat_teach 分类已删：重启均不复活、不新增
    dismissedPresetIds: ["learn-summary"],
    dismissedPresetCats: ["cat_teach"],
  };
  const raw = JSON.stringify(oldState);
  s.setItem(STATE_KEY, raw);
  const store = bootstrapState(s);
  assert.equal(store.presetInjected, false);
  assert.deepEqual(store.state.cards, oldState.cards, "卡片零变化");
  assert.deepEqual(store.state.categories, oldState.categories, "分类零变化（含 emoji 名）");
  assert.ok(!store.state.cards.some((c: any) => c.presetId === "learn-summary"), "删过的预置不复活");
  assert.ok(!store.state.categories.some((c: any) => c.id === "cat_teach"), "删过的预置分类不新增");
  assert.equal(s.getItem(STATE_KEY), raw, "无变化不写盘，存储逐字不变");
  assert.equal(store.state.revision, 7, "revision 不空转");
});

test("bootstrapState：只有用户卡的旧数据不新增预置卡/预置分类", () => {
  const s = memStorage();
  s.setItem(STATE_KEY, JSON.stringify({
    version: 1,
    revision: 3,
    categories: [
      { id: "cat_quick", name: "快捷区", nameEn: "Quick Access", builtin: "quick", order: 0 },
      { id: "cat_all", name: "全部", nameEn: "All", builtin: "all", order: 1 },
      { id: "cat_custom", name: "我的分类", order: 500 },
      { id: "cat_import", name: "新导入", nameEn: "New Imports", builtin: "import", order: 999900 },
    ],
    cards: [{
      id: "pp_user1", title: "我的卡", prompt: "P", categoryId: "cat_custom",
      tags: [], badges: [], order: 100, createdAt: 1, updatedAt: 2, usageCount: 0,
    }],
    dismissedPresetIds: [],
  }));
  const store = bootstrapState(s);
  assert.equal(store.presetInjected, false);
  assert.equal(store.state.cards.length, 1, "不注入 35 卡");
  assert.ok(!store.state.cards.some((c: any) => c.presetId));
  for (const id of ["cat_learn", "cat_write", "cat_analyze", "cat_ideate", "cat_execute", "cat_deconstruct", "cat_teach"]) {
    assert.ok(!store.state.categories.some((c: any) => c.id === id), "不新增预置分类 " + id);
  }
});

test("bootstrapState：旧结构迁移不再注入 35 卡", () => {
  const s = memStorage();
  s.setItem(STATE_KEY, JSON.stringify({
    categories: ["学习理解"],
    cards: [{ id: "c1", title: "旧卡", content: "C", category: "学习理解" }],
  }));
  const store = bootstrapState(s);
  assert.equal(store.migrated, true);
  assert.equal(store.presetInjected, false, "迁移不是首装，不注入预置");
  assert.equal(store.state.cards.length, 1, "只有迁移过来的旧卡");
  assert.ok(store.state.cards.some((c: any) => c.title === "旧卡"));
  assert.ok(!store.state.cards.some((c: any) => c.presetId), "无预置卡");
  assert.ok(s.getItem("dsh.prompt-Box.state.v0.backup"), "迁移前备份已写");
  const persisted = JSON.parse(s.getItem(STATE_KEY)!);
  assert.equal(persisted.version, 1, "迁移结果已持久化");
  assert.equal(persisted.cards.length, 1);
});

test("bootstrapUI：加载 UI 偏好", () => {
  const s = memStorage();
  const ui = bootstrapUI(s);
  assert.equal(ui.activeCategoryId, "cat_all");
});

// ---------- 损坏 / 存储满 / 版本 ----------
test("迁移失败：原始键不被覆盖，备份保全，persistSuppressed 生效，不注入预置", () => {
  const s = memStorage();
  s.setItem(STATE_KEY, "{损坏");
  const store = bootstrapState(s);
  assert.equal(store.migrateFailed, true);
  assert.equal(store.presetInjected, false, "损坏数据不是首装，不注入预置");
  assert.equal(store.state.cards.length, 0);
  assert.equal(s.getItem(STATE_KEY), "{损坏", "原始键原样保留");
  assert.equal(s.getItem("dsh.prompt-Box.state.v0.backup"), "{损坏", "备份已保全");
  assert.equal(store.persistSuppressed, true);
  store.addCard({ title: "X", prompt: "" });
  assert.equal(s.getItem(STATE_KEY), "{损坏", "save 被抑制");
});

test("主键存在但为空串：不是首装，不注入预置", () => {
  const s = memStorage();
  s.setItem(STATE_KEY, "");
  const store = bootstrapState(s);
  assert.equal(store.presetInjected, false);
  assert.equal(store.state.cards.length, 0);
});

test("存储满：首装启动不崩溃，降级只读并标记 storageFull", () => {
  const s = memStorage();
  s.setItem = () => { throw new Error("QuotaExceeded"); };
  const store = bootstrapState(s);
  assert.equal(store.presetInjected, true);
  assert.equal(store.state.cards.length, 35, "内存中预置已注入");
  assert.equal(store.storageFull, true);
  assert.equal(store.readOnly, true);
  assert.throws(() => store.addCard({ title: "A", prompt: "" }), /READ_ONLY|STORAGE_FULL/);
});

test("PLUGIN_VERSION 与 package.json 主版本一致", () => {
  const major = parseInt(String(pkg.version).split(".")[0], 10);
  assert.equal(PLUGIN_VERSION, major);
});
