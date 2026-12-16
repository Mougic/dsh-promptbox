// store.ts — PromptBox 数据层唯一入口（规格 2.3-2.8）
import type { Card, State, Category } from "./types.ts";
import { PRESET_TABS } from "./presets.ts";

export interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

export const KEYS = {
  state: "dsh.prompt-Box.state.v1",
  v0Backup: "dsh.prompt-Box.state.v0.backup",
  ui: "dsh.prompt-Box.ui.v1",
  backup: "dsh.prompt-Box.backup.v1",
} as const;

export const LIMITS = {
  recentDeleted: 200,
  searchHistory: 10,
  dismissedPresets: 200,
  capacityWarnRatio: 0.8,
  retentionDays: 90, // 最近删除保留期（天）：超过后自动清理
} as const;

let uid = 0;
export function genId(prefix: string): string {
  return prefix + "_" + Date.now().toString(36) + (++uid).toString(36) + Math.random().toString(36).slice(2, 6);
}

// 内置分类 id（规格 3.2③）：集中定义，避免各处硬编码字符串
export const BUILTIN_IDS = {
  quick: "cat_quick",
  all: "cat_all",
  import: "cat_import",
} as const;

// 空状态：全新安装时的初始结构（快捷区 → 全部 → 新导入）
export function emptyState() {
  return {
    version: 1 as const,
    revision: 0,
    categories: [
      { id: BUILTIN_IDS.quick, name: "⚡ 快捷区", nameEn: "⚡ Quick Access", builtin: "quick" as const, order: 0 },
      { id: BUILTIN_IDS.all, name: "全部", nameEn: "All", builtin: "all" as const, order: 1 },
      { id: BUILTIN_IDS.import, name: "新导入", nameEn: "New Imports", builtin: "import" as const, order: 999900 },
    ],
    cards: [],
    dismissedPresetIds: [],
  };
}

// UTF-8 字节数估算（规格 2.5 容量监控）
export function estimateBytes(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}

// localStorage 常见配额 5MB；写入前按比例预警（规格 2.5）
export const STORAGE_QUOTA_BYTES = 5 * 1024 * 1024;

// ---------- 分类归一化（幂等） ----------
// 修复历史数据/导入产生的空名、重复 id、缺失内置分类；不删有名字的用户分类。
export function normalizeCategories(state: any): boolean {
  const src: any[] = Array.isArray(state.categories) ? state.categories : [];
  const map = new Map<string, any>();
  for (const raw of src) {
    if (!raw || typeof raw !== "object" || !raw.id) continue;
    const id = String(raw.id);
    const name = String(raw.name ?? "").trim();
    const existing = map.get(id);
    if (!existing) {
      map.set(id, { ...raw, name });
      continue;
    }
    // 同一 id 的重复项：合并有效字段，避免出现「同 id 多条导航」
    if (!existing.name && name) existing.name = name;
    if (!existing.nameEn && raw.nameEn) existing.nameEn = raw.nameEn;
    if (!existing.builtin && raw.builtin) existing.builtin = raw.builtin;
  }
  const ensure = (id: string, name: string, nameEn: string, builtin: any, order: number) => {
    const cur = map.get(id);
    if (!cur) {
      map.set(id, { id, name, nameEn, builtin, order });
      return;
    }
    cur.builtin = builtin;
    // 已有分类名原样保留（旧用户升级零变化）；只有空名才补默认名
    if (!String(cur.name || "").trim()) cur.name = name;
    if (!cur.nameEn) cur.nameEn = nameEn;
    if (cur.order === undefined || cur.order === null) cur.order = order;
  };
  ensure(BUILTIN_IDS.quick, "⚡ 快捷区", "⚡ Quick Access", "quick", 0);
  ensure(BUILTIN_IDS.all, "全部", "All", "all", 1);
  ensure(BUILTIN_IDS.import, "新导入", "New Imports", "import", 999900);

  // 无名且非内置的分类丢弃（其卡片随后由 repairDanglingCards 归入「新导入」）
  const next = [...map.values()]
    .filter((c) => String(c.name || "").trim() || c.builtin)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const kept = new Set(next.map((c) => c.id));
  const dropped = new Set(src.map((c: any) => c && c.id).filter((id: any) => id && !kept.has(id)));
  if (dropped.size && Array.isArray(state.cards)) {
    for (const card of state.cards) {
      if (card && dropped.has(card.categoryId)) card.categoryId = BUILTIN_IDS.import;
    }
  }
  const changed = JSON.stringify(next) !== JSON.stringify(src);
  state.categories = next;
  return changed;
}

// ---------- 迁移（规格 2.3：原子、幂等、可回滚） ----------
export function migrate(raw, storage: any, now = Date.now()) {
  if (!raw) return null;
  let p;
  try { p = JSON.parse(raw); } catch { return null; }
  if (p && p.version === 1) return p;
  const isOld = p && Array.isArray(p.categories) && p.categories.every((c) => typeof c === "string");
  if (!isOld) return null;
  try {
    storage.setItem(KEYS.v0Backup, raw); // 迁移前整份备份，保留旧键由调用方处理
    const catMap = new Map();
    const categories = [importTab()];
    let ord = 100;
    for (const name of p.categories) {
      if (!name || categories.some((c) => c.name === name)) continue;
      // 与预置主 Tab 同名的旧分类：复用预置 id（避免迁移后出现两个同名 Tab，规格 3.8）
      const plain = (v: string) => v.replace(/^[\p{Extended_Pictographic}\p{So}\p{Sk}\uFE0F\u200D\s]+/u, "").trim();
      const preset = PRESET_TABS.find((t) => t.builtin === "primary" && (t.name === name || plain(t.name) === plain(name)));
      const id = preset ? preset.id : genId("cat");
      catMap.set(name, id);
      categories.push({ id, name, nameEn: preset?.nameEn, builtin: preset?.builtin, order: ord * 100 } as any);
      ord += 1;
    }
    let cardOrd = 100;
    const cards = (p.cards || []).map((c) => ({
      id: c.id || genId("pp"),
      title: String(c.title ?? ""),
      prompt: String(c.content ?? c.prompt ?? ""),
      categoryId: catMap.get(c.category) || BUILTIN_IDS.import,
      tags: Array.isArray(c.tags) ? c.tags.filter((t) => typeof t === "string") : [],
      badges: Array.isArray(c.badges) ? c.badges : [],
      order: cardOrd,
      createdAt: c.createdAt ?? now,
      updatedAt: c.updatedAt ?? now,
      usageCount: c.usageCount ?? 0,
    }));
    return { version: 1, revision: 1, categories, cards, dismissedPresetIds: [] };
  } catch {
    return null; // 失败保留旧键，调用方 Toast
  }
}

function importTab() {
  return { id: BUILTIN_IDS.import, name: "新导入", nameEn: "New Imports", builtin: "import", order: 999900 };
}

// ---------- 标签索引（规格 3.2②） ----------
export function buildTagIndex(cards) {
  const idx = new Map();
  for (const c of cards) {
    if (c.deletedAt) continue;
    for (const t of c.tags || []) {
      let s = idx.get(t);
      if (!s) { s = new Set(); idx.set(t, s); }
      s.add(c.id);
    }
  }
  return idx;
}

// ---------- 搜索（3.2②） ----------
export function searchCards(cards, query, tag, tagIndex) {
  const kw = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  let pool = cards.filter((c) => !c.deletedAt);
  if (tag) {
    const ids = tagIndex && tagIndex.get(tag);
    // tags 可能缺失（旧数据/外部导入），与 buildTagIndex 的容错口径保持一致
    pool = pool.filter((c) => (ids ? ids.has(c.id) : (c.tags || []).includes(tag)));
  }
  if (!kw.length) { return pool; }
  return pool.filter((c) => {
    // 双语搜索与面板 visibleCards 同口径：中英标题/正文/标签/徽标都可命中
    const haystack = [
      c.title, c.titleEn || "", c.prompt, c.promptEn || "",
      ...(c.tags || []), ...(c.tagsEn || []), ...(c.badges || []), ...(c.badgesEn || []),
    ].join("\n").toLowerCase();
    return kw.every((k) => haystack.includes(k));
  });
}

// ---------- order 规则（2.6） ----------
export function nextOrder(cards, categoryId) {
  const max = Math.max(0, ...cards.filter((c) => c.categoryId === categoryId && !c.deletedAt).map((c) => c.order));
  return max + 100;
}

// 相邻 order 差 < 1 时才需要全量重排（规格 2.6）
export function needsReorder(cards, categoryId) {
  const list = cards.filter((c) => c.categoryId === categoryId && !c.deletedAt)
    .sort((a, b) => a.order - b.order);
  for (let i = 1; i < list.length; i++) {
    if (list[i].order - list[i - 1].order < 1) return true;
  }
  return false;
}

// 相邻差 <1 触发全量重排为 100、200...
export function normalizeOrder(cards, categoryId) {
  const list = cards.filter((c) => c.categoryId === categoryId && !c.deletedAt)
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  list.forEach((c, i) => { c.order = (i + 1) * 100; });
  return list;
}

// ---------- Store：CRUD 唯一入口（2.8） ----------
export class Store {
  storage;
  state;
  listeners;
  tagIndex;
  readOnly = false; // 多标签冲突未确认前为 true，拦截一切写（规格 2.4）
  migrated = false; // 本次启动是否执行了旧数据迁移（bootstrapState 标记，UI 据此 Toast）
  migrateFailed = false; // 迁移失败标记：UI 提示「数据迁移失败，已保留原始数据」
  presetInjected = false; // 本次启动预置有实质变化（已写盘）
  storageFull = false; // 启动时写盘失败（存储满），只读降级
  persistSuppressed = false; // 迁移失败时抑制持久化，保护原始数据
  _conflictHandler: any = null;

  constructor(storage, state) {
    this.storage = storage;
    this.state = state || Store.load(storage) || emptyState();
    this.listeners = new Set();
    // 标签索引：随写操作增量维护（规格 3.2②，避免每次全量扫 cards）
    this.tagIndex = buildTagIndex(this.state.cards);
  }

  // 从 localStorage 读取已迁移的新结构；无数据或结构非法返回 null
  static load(storage) {
    const raw = storage.getItem(KEYS.state);
    if (!raw) return null;
    try { const p = JSON.parse(raw); if (p && p.version === 1) return p; } catch {}
    return null;
  }

  save() {
    if (this.persistSuppressed) return; // 迁移失败保护：不覆盖原始数据
    this._assertWritable();
    // revision 只在写盘成功后提交：写失败时内存与磁盘必须保持一致，
    // 否则多标签冲突检测会以错误的基准比较。
    const next = this.state.revision + 1;
    try {
      this.storage.setItem(KEYS.state, JSON.stringify({ ...this.state, revision: next }));
    } catch {
      throw new Error("STORAGE_FULL"); // 调用方 Toast「本地存储已满…」
    }
    this.state.revision = next;
    for (const fn of this.listeners) fn(this.state);
  }

  // ---------- 多标签并发检测（规格 2.4） ----------
  // 监听 storage 事件：外部 revision 更新时回调；用户确认后调 reload()，未确认前本实例只读。
  // 仅浏览器环境有效（Node 无 storage 事件）；返回取消监听函数。
  watchExternalChanges(onConflict) {
    // 非浏览器环境（Node 测试/宿主构建）没有 window，直接返回空操作
    const win: any = (globalThis as any).window;
    if (!win || typeof win.addEventListener !== "function") {
      return () => {};
    }
    this._conflictHandler = (e: any) => {
      if (e.key !== KEYS.state || !e.newValue) return;
      try {
        const external = JSON.parse(e.newValue);
        if (external.revision > this.state.revision) {
          this.readOnly = true; // 未确认前只读
          onConflict(external.revision);
        }
      } catch { /* 外部数据非法，忽略 */ }
    };
    win.addEventListener("storage", this._conflictHandler);
    return () => win.removeEventListener("storage", this._conflictHandler);
  }

  // 用户确认「另一标签页已修改，是否重新加载？」后调用
  reload() {
    const fresh = Store.load(this.storage);
    if (fresh) {
      this.state = fresh;
      this.tagIndex = buildTagIndex(this.state.cards);
      this.readOnly = false;
      for (const fn of this.listeners) fn(this.state);
    }
    return Boolean(fresh);
  }

  // 只读模式下拦截所有写操作
  _assertWritable() {
    if (this.readOnly) throw new Error("READ_ONLY");
  }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  // ---------- 悬空 categoryId 校正（规格 3.2③：无卡片指向不存在的分类） ----------
  // 指向不存在分类的活跃卡归入「新导入」。返回校正卡数。
  repairDanglingCards() {
    const catIds = new Set(this.state.categories.map((c) => c.id));
    let n = 0;
    for (const c of this.state.cards) {
      if (!c.deletedAt && !catIds.has(c.categoryId)) {
        c.categoryId = BUILTIN_IDS.import;
        c.updatedAt = Date.now();
        n++;
      }
    }
    if (n) this.save();
    return n;
  }

  // 卡片
  addCard(data: any): Card {
    // 标题必填（规格 3.3：空不允许保存），与 updateCard 口径一致
    if (!data || !String(data.title ?? "").trim()) throw new Error("TITLE_REQUIRED");
    const now = Date.now();
    if (!data.categoryId || !this.state.categories.some((c) => c.id === data.categoryId)) {
      data.categoryId = BUILTIN_IDS.import;
    }
    const card = {
      id: genId("pp"), title: data.title, prompt: data.prompt || "",
      titleEn: data.titleEn, promptEn: data.promptEn,
      categoryId: data.categoryId, tags: dedupe(data.tags || []),
      badges: data.badges || [], badgesEn: data.badgesEn, tagsEn: data.tagsEn,
      order: nextOrder(this.state.cards, data.categoryId),
      createdAt: now, updatedAt: now, usageCount: 0,
      presetId: data.presetId, presetVersion: data.presetVersion,
      userModified: data.userModified, sourceCardId: data.sourceCardId,
      manualVars: typeof data.manualVars === "boolean" ? data.manualVars : undefined,
    };
    // 新建卡默认把所属分类名加入 tags（3.2⑤）；英文界面用英文分类名，
    // 收藏副本（skipCategoryTag）不加，避免快捷区中文标签残留
    const cat = this.state.categories.find((c) => c.id === card.categoryId);
    const catTag = cat ? (data.locale === "en" && cat.nameEn ? cat.nameEn : cat.name) : "";
    if (cat && !data.skipCategoryTag && catTag && !card.tags.includes(catTag)) card.tags.push(catTag);
    this.state.cards.push(card);
    this.save();
    return card;
  }

  updateCard(id, patch) {
    const c = this.state.cards.find((x) => x.id === id);
    if (!c || c.deletedAt) return null;
    if (patch.title != null) { if (!String(patch.title).trim()) return null; c.title = patch.title; } // 标题必填
    if (patch.prompt != null) c.prompt = patch.prompt;
    // 英文字段：传字符串更新，传 null 明确清除（中文界面改过预置卡后英文对应失效）
    if (patch.titleEn === null) delete c.titleEn;
    else if (patch.titleEn != null) c.titleEn = patch.titleEn;
    if (patch.promptEn === null) delete c.promptEn;
    else if (patch.promptEn != null) c.promptEn = patch.promptEn;
    if (patch.tags != null) c.tags = dedupe(patch.tags);
    if (patch.badges != null) c.badges = patch.badges;
    if (patch.badgesEn === null) delete c.badgesEn;
    else if (patch.badgesEn != null) c.badgesEn = patch.badgesEn;
    if (patch.tagsEn === null) delete c.tagsEn;
    else if (patch.tagsEn != null) c.tagsEn = patch.tagsEn;
    if (typeof patch.pinned === "boolean") c.pinned = patch.pinned;
    if (patch.categoryId != null) c.categoryId = patch.categoryId;
    if (patch.manualVars === null) delete c.manualVars; // 清除显式设置，回到自动判定
    else if (typeof patch.manualVars === "boolean") c.manualVars = patch.manualVars;
    c.updatedAt = Date.now();
    c.userModified = true; // 编辑预置卡后不再跟随升级（3.8）
    this.save();
    return c;
  }

  removeCard(id) { // 软删
    const c = this.state.cards.find((x) => x.id === id);
    if (!c || c.deletedAt) return null;
    c.deletedAt = Date.now();
    // 删除预置卡：记入 dismissedPresetIds，升级时不复活（规格 3.8）
    if (c.presetId) this.dismissPreset(c.presetId);
    this.save();
    this.enforceRecentDeletedLimit();
    return c;
  }

  // 记录用户删除过的预置卡（上限 200，LRU 清理）
  dismissPreset(presetId) {
    const list = this.state.dismissedPresetIds || (this.state.dismissedPresetIds = []);
    if (!list.includes(presetId)) list.push(presetId);
    while (list.length > LIMITS.dismissedPresets) list.shift();
  }

  enforceRecentDeletedLimit() { // 上限 200，LRU 清理（2.5）
    const del = this.state.cards.filter((c) => c.deletedAt)
      .sort((a, b) => a.deletedAt - b.deletedAt);
    while (del.length > LIMITS.recentDeleted) {
      const old = del.shift();
      this.state.cards = this.state.cards.filter((c) => c.id !== old.id);
    }
  }

  // 超过保留期的已删卡自动清理（规格 3.6：保留 90 天）
  purgeExpiredDeleted(now = Date.now()) {
    const deadline = now - LIMITS.retentionDays * 24 * 3600 * 1000;
    const expired = this.state.cards.filter((c) => c.deletedAt && c.deletedAt < deadline);
    if (!expired.length) return 0;
    const ids = new Set(expired.map((c) => c.id));
    this.state.cards = this.state.cards.filter((c) => !ids.has(c.id));
    this.save();
    return expired.length;
  }

  purgeCard(id) {
    this.state.cards = this.state.cards.filter((c) => c.id !== id);
    this.save();
  }

  clearRecentDeleted() {
    this.state.cards = this.state.cards.filter((c) => !c.deletedAt);
    this.save();
  }

  restoreCard(id) { // 3.6：恢复，原分类不存在则归新导入
    const c = this.state.cards.find((x) => x.id === id && x.deletedAt);
    if (!c) return null;
    c.deletedAt = undefined;
    if (!this.state.categories.some((cat) => cat.id === c.categoryId)) {
      c.categoryId = BUILTIN_IDS.import;
    }
    c.updatedAt = Date.now();
    this.save();
    return c;
  }

  duplicateCard(id, titleBase = "副本") { // 复制：标题「副本/Copy」，紧随原卡（3.2④）
    const src = this.state.cards.find((x) => x.id === id && !x.deletedAt);
    if (!src) return null;
    const base = String(titleBase || "副本");
    const escaped = base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const siblings = this.state.cards.filter((c) => !c.deletedAt && c.categoryId === src.categoryId && new RegExp(`^${escaped}( \\d+)?$`).test(c.title));
    const n = siblings.length + 1;
    const title = n === 1 ? base : base + " " + n;
    // 副本是自定义卡：清掉预置英文对应，避免英文界面显示原预置标题/正文
    const copy = { ...src, id: genId("pp"), title, titleEn: undefined, promptEn: undefined, badgesEn: undefined, tagsEn: undefined, order: src.order + 1, createdAt: Date.now(), updatedAt: Date.now(), usageCount: 0, lastUsedAt: undefined, sourceCardId: undefined, presetId: undefined, presetVersion: undefined, userModified: undefined };
    this.state.cards.push(copy);
    // 仅当相邻 order 差 < 1 时才全量重排（规格 2.6），避免打乱用户拖拽后的顺序
    if (needsReorder(this.state.cards, src.categoryId)) normalizeOrder(this.state.cards, src.categoryId);
    this.save();
    return copy;
  }

  favoriteCard(id) { // 爱心：复制为快捷区独立卡（3.2④）
    const src = this.state.cards.find((x) => x.id === id && !x.deletedAt);
    if (!src) return null;
    const existing = this.state.cards.find((c) => !c.deletedAt && c.sourceCardId === id && c.categoryId === BUILTIN_IDS.quick);
    if (existing) return existing;
    const copy = this.addCard({
      title: src.title, prompt: src.prompt, titleEn: src.titleEn, promptEn: src.promptEn,
      categoryId: BUILTIN_IDS.quick, tags: [...src.tags], badges: [...src.badges],
      badgesEn: src.badgesEn ? [...src.badgesEn] : undefined, tagsEn: src.tagsEn ? [...src.tagsEn] : undefined,
      sourceCardId: id, manualVars: src.manualVars, skipCategoryTag: true,
    });
    return copy;
  }

  unfavoriteCard(id) { // 只删快捷副本，不动原卡
    const copy = this.state.cards.find((c) => !c.deletedAt && c.sourceCardId === id && c.categoryId === BUILTIN_IDS.quick);
    if (!copy) return null;
    copy.deletedAt = Date.now();
    this.save();
    return copy;
  }

  moveCard(id, categoryId) {
    const c = this.state.cards.find((x) => x.id === id && !x.deletedAt);
    if (!c) return null;
    c.categoryId = categoryId;
    c.order = nextOrder(this.state.cards, categoryId);
    c.updatedAt = Date.now();
    this.save();
    return c;
  }

  reorderCards(orderedIds) {
    const step = 100;
    orderedIds.forEach((id, i) => {
      const c = this.state.cards.find((x) => x.id === id);
      if (c) c.order = (i + 1) * step;
    });
    this.save();
  }

  batchMove(ids, categoryId) {
    for (const id of ids) this.moveCard(id, categoryId);
  }

  batchTag(ids, tags) {
    for (const id of ids) {
      const c = this.state.cards.find((x) => x.id === id && !x.deletedAt);
      if (c) { c.tags = dedupe([...c.tags, ...tags]); c.updatedAt = Date.now(); }
    }
    this.save();
  }

  batchDelete(ids) {
    for (const id of ids) this.removeCard(id);
  }

  // 分类（3.2③）
  addCategory(name: string, nameEn?: string) {
    // 重名判定按 trim 后比较（规格 3.2③「不重名」），避免「学习理解」与「学习理解 」视觉重复
    const trimmed = String(name ?? "").trim();
    if (!trimmed) throw new Error("EMPTY_NAME");
    if (this.state.categories.some((c) => (c.name || "").trim() === trimmed)) throw new Error("DUP_NAME");
    // 用户新增分类插在「新导入」之前
    const importCat = this.state.categories.find((c) => c.builtin === "import");
    const order = importCat ? importCat.order - 1 : 100;
    const cat = { id: genId("cat"), name: trimmed, nameEn, order }; // 存储也用 trim 后的名字
    this.state.categories.push(cat);
    this.state.categories.sort((a, b) => a.order - b.order);
    this.save();
    return cat;
  }

  renameCategory(id, name, field = "name") {
    const cat = this.state.categories.find((c) => c.id === id);
    if (!cat) throw new Error("NOT_FOUND");
    if (!name || !String(name).trim()) throw new Error("EMPTY_NAME");
    // 英文界面重命名预置分类只改英文名；中文界面改名后清英文名（变为自定义名）
    if (field === "nameEn" && cat.nameEn) cat.nameEn = name;
    else { cat.name = name; delete cat.nameEn; }
    this.save();
    return cat;
  }

  removeCategory(id) { // 卡片软删进最近删除
    const cat = this.state.categories.find((c) => c.id === id);
    // 任何内置分类都不可删：预置分类必须走 removePresetCategory 以记录 dismissedPresetCats，
    // 否则升级时分类与其下预置卡会被重新注入（复活）。
    if (!cat || cat.builtin) {
      throw new Error("NOT_DELETABLE");
    }
    const ids = this.state.cards.filter((c) => c.categoryId === id && !c.deletedAt).map((c) => c.id);
    for (const cid of ids) this.removeCard(cid);
    this.state.categories = this.state.categories.filter((c) => c.id !== id);
    this.save();
    return ids.length;
  }

  // 删除预置分类：其下所有预置卡记入 dismissedPresetIds，分类本身记入 dismissedPresetCats，
  // 升级时均不复活（规格 3.8）。返回软删卡数。
  removePresetCategory(id) {
    const cat = this.state.categories.find((c) => c.id === id);
    if (!cat || cat.builtin !== "primary") throw new Error("NOT_PRESET");
    const cards = this.state.cards.filter((c) => c.categoryId === id && !c.deletedAt);
    for (const c of cards) {
      c.deletedAt = Date.now();
      if (c.presetId) this.dismissPreset(c.presetId);
    }
    // 分类级 dismiss 记录
    if (!this.state.dismissedPresetCats) this.state.dismissedPresetCats = [];
    if (!this.state.dismissedPresetCats.includes(id)) this.state.dismissedPresetCats.push(id);
    while (this.state.dismissedPresetCats.length > LIMITS.dismissedPresets) this.state.dismissedPresetCats.shift();
    this.state.categories = this.state.categories.filter((c) => c.id !== id);
    this.save();
    return cards.length;
  }

  // 使用频次口径（2.7）：单击填入才 +1，5 秒内去重。
  // 从快捷副本填入时源卡同步 +1，快捷区按源卡频率排序才不会越用越靠后。
  recordUsage(id, now = Date.now()) {
    const c = this.state.cards.find((x) => x.id === id);
    if (!c) return;
    if (c.lastUsedAt && now - c.lastUsedAt < 5000) return;
    c.usageCount += 1;
    c.lastUsedAt = now;
    const source = c.sourceCardId ? this.state.cards.find((x) => x.id === c.sourceCardId) : undefined;
    if (source && source.id !== c.id) {
      source.usageCount = Math.max(source.usageCount || 0, c.usageCount);
      source.lastUsedAt = now;
    }
    this.save();
  }

  // 快捷区排序：固定卡最前（按源卡固定判定），其余按源卡使用频率降序
  quickAccessCards() {
    const byId = new Map<string, Card>(this.state.cards.map((c) => [c.id, c]));
    const effective = (card: any) => {
      const source = card.sourceCardId ? byId.get(card.sourceCardId) : undefined;
      return {
        pinned: Boolean(card.pinned || source?.pinned),
        usage: Math.max(card.usageCount || 0, source?.usageCount || 0),
        lastUsedAt: Math.max(card.lastUsedAt || 0, source?.lastUsedAt || 0),
      };
    };
    return this.state.cards.filter((c) => !c.deletedAt && c.categoryId === BUILTIN_IDS.quick)
      .sort((a, b) => {
        const ea = effective(a);
        const eb = effective(b);
        return Number(eb.pinned) - Number(ea.pinned)
          || (ea.pinned && eb.pinned ? a.order - b.order : 0)
          || eb.usage - ea.usage
          || eb.lastUsedAt - ea.lastUsedAt
          || a.order - b.order;
      });
  }

  // ---------- 导入（规格 2.8 / 3.7） ----------
  // mode: "merge" 按 id/presetId 去重追加；"replace" 覆盖导入（需调用方二次确认）
  // 返回 { added, skipped: [{title, reason}] }
  importCards(incoming, categories, mode) {
    const added: any[] = [];
    const skipped: any[] = [];
    if (mode === "replace") {
      // 覆盖导入：清空用户卡片，保留内置 Tab 与预置卡。
      // 预置卡是插件的基线数据，清掉它们会让库在下次重启前变成空壳。
      this.state.cards = this.state.cards.filter((c) => c.presetId && !c.deletedAt);
      this.state.categories = this.state.categories.filter((c) => c.builtin);
    }
    // 建立分类名 → id 映射，导入的分类按名字并入已有分类
    const catByName = new Map(this.state.categories.map((c) => [c.name, c.id]));
    for (const cat of categories || []) {
      if (!cat || !cat.name) continue;
      if (catByName.has(cat.name)) continue;
      const c = this.addCategory(cat.name, cat.nameEn);
      catByName.set(cat.name, c.id);
    }
    for (const inc of incoming || []) {
      if (!inc || !inc.title) { skipped.push({ title: "(无标题)", reason: "缺少标题" }); continue; }
      const dup = this.state.cards.find((c) =>
        !c.deletedAt && ((inc.id && c.id === inc.id) || (inc.presetId && c.presetId === inc.presetId)));
      if (dup) { skipped.push({ title: inc.title, reason: "已存在" }); continue; }
      const categoryId = inc.categoryId && this.state.categories.some((c) => c.id === inc.categoryId)
        ? inc.categoryId
        : (catByName.get(inc.categoryName) || BUILTIN_IDS.import);
      // 保留来源 id：merge 的「按 id 去重」才有意义，同一份备份连导两次不会翻倍。
      // 只有与现有卡片 id 冲突时才另分配。
      const keepId = inc.id && !this.state.cards.some((c) => c.id === inc.id) ? inc.id : genId("pp");
      const card = {
        id: keepId, title: inc.title, titleEn: inc.titleEn,
        prompt: inc.prompt || "", promptEn: inc.promptEn,
        categoryId, tags: dedupe(inc.tags || []), badges: inc.badges || [],
        badgesEn: Array.isArray(inc.badgesEn) ? inc.badgesEn : undefined,
        tagsEn: Array.isArray(inc.tagsEn) ? inc.tagsEn : undefined,
        order: nextOrder(this.state.cards, categoryId),
        createdAt: inc.createdAt || Date.now(), updatedAt: Date.now(), usageCount: 0,
        presetId: inc.presetId, sourceCardId: inc.sourceCardId,
        manualVars: typeof inc.manualVars === "boolean" ? inc.manualVars : undefined,
      };
      this.state.cards.push(card);
      added.push(card);
    }
    this.save();
    return { added, skipped };
  }

  // ---------- 容量监控（规格 2.5） ----------
  // 返回占用比例；> 80% 时调用方 Toast 预警
  storageUsage() {
    const used = estimateBytes(JSON.stringify(this.state));
    return { used, ratio: used / STORAGE_QUOTA_BYTES };
  }

  needsCapacityWarning() {
    return this.storageUsage().ratio > LIMITS.capacityWarnRatio;
  }
}

function dedupe(arr: any[]): string[] {
  return [...new Set(arr.map((s) => String(s).trim()).filter(Boolean))];
}
