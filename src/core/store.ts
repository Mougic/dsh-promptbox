// store.ts — PromptBox 数据层唯一入口（规格 2.3-2.8）
import type { Card, State, Category } from "./types.ts";
import { PRESET_TABS } from "./presets.ts";
import {
  MAX_CATEGORY_DEPTH, descendantIds, normalizeCategoryUrl,
  repairCategoryTree, subtreeHeight, validateParentPlacement,
} from "./categories.ts";
import type { ParsedBookmarks } from "./bookmarks.ts";

export { MAX_CATEGORY_DEPTH };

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

/** 分类修改时间戳：改名/排序/置顶/移动/删除统一 bump，同步 LWW 才裁决得对 */
export function touchCategory(cat: any, now = Date.now()): void {
  if (cat) cat.updatedAt = Math.max(now, (cat.updatedAt || 0) + 1);
}

/** 记录分类墓碑到 state.deletedCategories（同 id 取新者）；内置三 Tab 永不墓碑化 */
export function recordCategoryTombstone(state: any, cat: any, now = Date.now()): void {
  if (!cat || ["cat_quick", "cat_all", "cat_import"].includes(cat.id)) return;
  const list = Array.isArray(state.deletedCategories) ? state.deletedCategories : (state.deletedCategories = []);
  const tombstone = { ...cat, deletedAt: now, updatedAt: Math.max(now, cat.updatedAt || 0) };
  delete tombstone.parentId;
  const at = list.findIndex((c: any) => c.id === cat.id);
  if (at >= 0) list[at] = tombstone;
  else list.push(tombstone);
}

/** 墓碑本体清理后记紧凑账本，旧设备回来仍不复活；上限 5000 条取新者 */
export function recordTombstoneLedger(state: any, id: string, kind: "card" | "category", deletedAt: number): void {
  if (!id || !Number.isFinite(deletedAt)) return;
  const list = Array.isArray(state.tombstoneLedger) ? state.tombstoneLedger : (state.tombstoneLedger = []);
  const prev = list.find((e: any) => e.id === id && e.kind === kind);
  if (prev) prev.deletedAt = Math.max(prev.deletedAt, deletedAt);
  else list.push({ id, kind, deletedAt });
  if (list.length > 5000) {
    list.sort((a: any, b: any) => b.deletedAt - a.deletedAt);
    state.tombstoneLedger = list.slice(0, 5000);
  }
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
    links: [],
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
    if (!existing.parentId && raw.parentId) existing.parentId = raw.parentId;
    if (!existing.url && raw.url) existing.url = raw.url;
    if (!existing.kind && raw.kind) existing.kind = raw.kind;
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
  // v3.2：多级分类树修复（悬空父级/环/超 5 级上提/非法链接清除），旧单级数据零变化
  repairCategoryTree(next);
  const kept = new Set(next.map((c) => c.id));
  const dropped = new Set(src.map((c: any) => c && c.id).filter((id: any) => id && !kept.has(id)));
  if (dropped.size && Array.isArray(state.cards)) {
    for (const card of state.cards) {
      if (card && dropped.has(card.categoryId)) card.categoryId = BUILTIN_IDS.import;
    }
  }
  let changed = JSON.stringify(next) !== JSON.stringify(src);
  state.categories = next;
  // v3.2 链接项归一化：非法网址丢弃、按网址去重、悬空文件夹回收藏夹根层
  if (Array.isArray(state.links)) {
    const folderIds = new Set(next.filter((c) => c.kind === "bookmark-folder").map((c) => c.id));
    const seenUrls = new Set<string>();
    const cleanLinks: any[] = [];
    for (const raw of state.links) {
      if (!raw || typeof raw !== "object") continue;
      const url = normalizeCategoryUrl(raw.url);
      if (!url || seenUrls.has(url)) continue;
      seenUrls.add(url);
      cleanLinks.push({
        id: String(raw.id || genId("lnk")),
        title: asText(raw.title) || url,
        url,
        folderId: raw.folderId && folderIds.has(String(raw.folderId)) ? String(raw.folderId) : null,
        order: Number.isFinite(raw.order) ? raw.order : (cleanLinks.length + 1) * 100,
        createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : 0,
        ...(raw.source === "bookmark" ? { source: "bookmark" } : {}),
      });
    }
    if (JSON.stringify(cleanLinks) !== JSON.stringify(state.links)) changed = true;
    state.links = cleanLinks;
  }
  // 分类墓碑/账本归一化（旧数据无此字段零变化）：墓碑比存活新则存活移除，
  // 存活比墓碑新则墓碑丢弃；内置三 Tab 墓碑一律丢弃。
  if (Array.isArray(state.deletedCategories)) {
    const byId = new Map<string, any>();
    for (const raw of state.deletedCategories) {
      if (!raw || typeof raw !== "object" || !raw.id || !Number.isFinite(raw.deletedAt)) continue;
      if (([BUILTIN_IDS.quick, BUILTIN_IDS.all, BUILTIN_IDS.import] as string[]).includes(String(raw.id))) continue;
      const prev = byId.get(String(raw.id));
      if (!prev || raw.deletedAt > prev.deletedAt) byId.set(String(raw.id), { ...raw, id: String(raw.id) });
    }
    const aliveById = new Map<string, any>(state.categories.map((c: any) => [c.id, c]));
    for (const [id, tombstone] of [...byId]) {
      const alive = aliveById.get(id);
      if (!alive) continue;
      if (tombstone.deletedAt > (alive.updatedAt || 0)) {
        state.categories = state.categories.filter((c: any) => c.id !== id);
        changed = true;
      } else {
        byId.delete(id);
      }
    }
    const nextTombstones = [...byId.values()];
    if (JSON.stringify(nextTombstones) !== JSON.stringify(state.deletedCategories)) changed = true;
    state.deletedCategories = nextTombstones;
  }
  if (Array.isArray(state.tombstoneLedger)) {
    const seen = new Map<string, any>();
    for (const raw of state.tombstoneLedger) {
      if (!raw || typeof raw.id !== "string" || !raw.id) continue;
      if (raw.kind !== "card" && raw.kind !== "category") continue;
      if (!Number.isFinite(raw.deletedAt)) continue;
      const key = raw.kind + ":" + raw.id;
      const prev = seen.get(key);
      if (!prev || raw.deletedAt > prev.deletedAt) {
        seen.set(key, { id: raw.id, kind: raw.kind, deletedAt: raw.deletedAt });
      }
    }
    const nextLedger = [...seen.values()]
      .sort((a, b) => b.deletedAt - a.deletedAt).slice(0, 5000);
    if (JSON.stringify(nextLedger) !== JSON.stringify(state.tombstoneLedger)) changed = true;
    state.tombstoneLedger = nextLedger;
  }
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
    const targetCat = this.state.categories.find((c) => c.id === data.categoryId);
    if (!data.categoryId || !targetCat || targetCat.kind === "bookmark-folder" || targetCat.builtin === "all") {
      data.categoryId = BUILTIN_IDS.import;
    }
    const card = {
      id: genId("pp"), title: asText(data.title), prompt: asText(data.prompt ?? data.content),
      titleEn: asOptionalText(data.titleEn), promptEn: asOptionalText(data.promptEn),
      categoryId: data.categoryId, tags: dedupe(data.tags || []),
      badges: asTextArray(data.badges), badgesEn: data.badgesEn == null ? undefined : asTextArray(data.badgesEn),
      tagsEn: data.tagsEn == null ? undefined : asTextArray(data.tagsEn),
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
    if (patch.title != null) { if (!asText(patch.title).trim()) return null; c.title = asText(patch.title); } // 标题必填
    if (patch.prompt != null) c.prompt = asText(patch.prompt);
    // 英文字段：传字符串更新，传 null 明确清除（中文界面改过预置卡后英文对应失效）
    if (patch.titleEn === null) delete c.titleEn;
    else if (patch.titleEn != null) c.titleEn = asText(patch.titleEn);
    if (patch.promptEn === null) delete c.promptEn;
    else if (patch.promptEn != null) c.promptEn = asText(patch.promptEn);
    if (patch.tags != null) c.tags = dedupe(patch.tags);
    if (patch.badges != null) c.badges = asTextArray(patch.badges);
    if (patch.badgesEn === null) delete c.badgesEn;
    else if (patch.badgesEn != null) c.badgesEn = asTextArray(patch.badgesEn);
    if (patch.tagsEn === null) delete c.tagsEn;
    else if (patch.tagsEn != null) c.tagsEn = asTextArray(patch.tagsEn);
    if (typeof patch.pinned === "boolean") c.pinned = patch.pinned;
    if (patch.categoryId != null) c.categoryId = patch.categoryId;
    if (patch.manualVars === null) delete c.manualVars; // 清除显式设置，回到自动判定
    else if (typeof patch.manualVars === "boolean") c.manualVars = patch.manualVars;
    c.updatedAt = Date.now();
    c.userModified = true; // 编辑预置卡后不再跟随升级（3.8）
    this.save();
    return c;
  }

  removeCard(id) { // 软删；updatedAt 同步 bump，否则删除前对方的编辑会赢过墓碑复活
    const c = this.state.cards.find((x) => x.id === id);
    if (!c || c.deletedAt) return null;
    c.deletedAt = Date.now();
    c.updatedAt = Math.max(c.deletedAt, (c.updatedAt || 0) + 1);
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
      recordTombstoneLedger(this.state, old.id, "card", old.deletedAt);
      this.state.cards = this.state.cards.filter((c) => c.id !== old.id);
    }
  }

  // 超过保留期的已删卡自动清理（规格 3.6：保留 90 天）
  purgeExpiredDeleted(now = Date.now()) {
    const deadline = now - LIMITS.retentionDays * 24 * 3600 * 1000;
    const expired = this.state.cards.filter((c) => c.deletedAt && c.deletedAt < deadline);
    if (!expired.length) {
      const catsPurged = this.purgeExpiredCategoryTombstones(now, false);
      if (catsPurged) this.save();
      return catsPurged;
    }
    const ids = new Set(expired.map((c) => c.id));
    for (const c of expired) recordTombstoneLedger(this.state, c.id, "card", c.deletedAt);
    this.state.cards = this.state.cards.filter((c) => !ids.has(c.id));
    const catsPurged = this.purgeExpiredCategoryTombstones(now, false);
    this.save();
    return expired.length + catsPurged;
  }

  purgeCard(id) {
    const card = this.state.cards.find((c) => c.id === id);
    if (card?.deletedAt) recordTombstoneLedger(this.state, id, "card", card.deletedAt);
    this.state.cards = this.state.cards.filter((c) => c.id !== id);
    this.save();
  }

  clearRecentDeleted() {
    for (const c of this.state.cards) {
      if (c.deletedAt) recordTombstoneLedger(this.state, c.id, "card", c.deletedAt);
    }
    this.state.cards = this.state.cards.filter((c) => !c.deletedAt);
    this.save();
  }

  /** 分类墓碑超保留期清理进账本（返回清理数）；save=false 时由调用方统一落盘 */
  purgeExpiredCategoryTombstones(now = Date.now(), save = true) {
    const deadline = now - LIMITS.retentionDays * 24 * 3600 * 1000;
    const list = Array.isArray(this.state.deletedCategories) ? this.state.deletedCategories : [];
    const expired = list.filter((c: any) => c.deletedAt && c.deletedAt < deadline);
    if (!expired.length) return 0;
    for (const c of expired) recordTombstoneLedger(this.state, c.id, "category", c.deletedAt);
    const ids = new Set(expired.map((c: any) => c.id));
    this.state.deletedCategories = list.filter((c: any) => !ids.has(c.id));
    if (save) this.save();
    return expired.length;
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
    if (needsReorder(this.state.cards, src.categoryId)) {
      const before = new Map(this.state.cards.map((c: any) => [c.id, c.order]));
      normalizeOrder(this.state.cards, src.categoryId);
      for (const c of this.state.cards) {
        if (before.get(c.id) !== c.order) c.updatedAt = Date.now();
      }
    }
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
      categoryId: BUILTIN_IDS.quick, tags: [...(Array.isArray(src.tags) ? src.tags : [])],
      badges: [...(Array.isArray(src.badges) ? src.badges : [])],
      badgesEn: Array.isArray(src.badgesEn) ? [...src.badgesEn] : undefined,
      tagsEn: Array.isArray(src.tagsEn) ? [...src.tagsEn] : undefined,
      sourceCardId: id, manualVars: src.manualVars, skipCategoryTag: true,
    });
    return copy;
  }

  unfavoriteCard(id) { // 只删快捷副本，不动原卡
    const copy = this.state.cards.find((c) => !c.deletedAt && c.sourceCardId === id && c.categoryId === BUILTIN_IDS.quick);
    if (!copy) return null;
    copy.deletedAt = Date.now();
    copy.updatedAt = Math.max(copy.deletedAt, (copy.updatedAt || 0) + 1);
    this.save();
    return copy;
  }

  moveCard(id, categoryId) {
    const c = this.state.cards.find((x) => x.id === id && !x.deletedAt);
    const target = this.state.categories.find((x) => x.id === categoryId);
    if (!c || !target || target.kind === "bookmark-folder" || target.builtin === "all") return null;
    c.categoryId = categoryId;
    c.order = nextOrder(this.state.cards, categoryId);
    c.updatedAt = Date.now();
    this.save();
    return c;
  }

  reorderCards(orderedIds) {
    const step = 100;
    const now = Date.now();
    orderedIds.forEach((id, i) => {
      const c = this.state.cards.find((x) => x.id === id);
      // order 真变了才 bump updatedAt，取消/改序才能同步过去（同戳字典序 pinned 恒胜的反例）
      if (c && c.order !== (i + 1) * step) {
        c.order = (i + 1) * step;
        c.updatedAt = Math.max(now, (c.updatedAt || 0) + 1);
      }
    });
    this.save();
  }

  /** 置顶/取消置顶卡片：bump updatedAt 保证双向同步（不标 userModified） */
  togglePinCard(id) {
    const c = this.state.cards.find((x) => x.id === id && !x.deletedAt);
    if (!c) return null;
    c.pinned = !c.pinned;
    c.updatedAt = Math.max(Date.now(), (c.updatedAt || 0) + 1);
    this.save();
    return c;
  }

  /** 置顶/取消置顶分类：bump 分类 updatedAt */
  togglePinCategory(id) {
    const cat = this.state.categories.find((c) => c.id === id);
    if (!cat) return null;
    cat.pinned = !cat.pinned;
    touchCategory(cat);
    this.save();
    return cat;
  }

  /** 分类同级排序落盘：order 真变了才 bump 该分类 updatedAt */
  reorderCategories(orderedIds) {
    const now = Date.now();
    orderedIds.forEach((id, i) => {
      const cat = this.state.categories.find((c) => c.id === id);
      if (cat && cat.order !== (i + 1) * 100) {
        cat.order = (i + 1) * 100;
        touchCategory(cat, now);
      }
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

  // 分类（3.2③ + v3.2 多级/链接）
  // opts: { parentId?, url? }；重名判定限同父级同类（不同父级可同名）
  addCategory(name: string, nameEn?: string, opts: { parentId?: string; url?: string } = {}) {
    const trimmed = String(name ?? "").trim();
    if (!trimmed) throw new Error("EMPTY_NAME");
    const parentId = opts.parentId || undefined;
    if (parentId) {
      const parent = this.state.categories.find((c) => c.id === parentId);
      if (!parent) throw new Error("PARENT_NOT_FOUND");
      if (parent.kind === "bookmark-folder" || (parent.builtin && parent.builtin !== "primary")) {
        throw new Error("INVALID_PARENT");
      }
      const err = validateParentPlacement(this.state.categories, null, parentId, 1);
      if (err) throw new Error(err);
    }
    let url: string | undefined;
    if (opts.url !== undefined && String(opts.url).trim() !== "") {
      url = normalizeCategoryUrl(opts.url) || undefined;
      if (!url) throw new Error("INVALID_URL");
    }
    if (this.state.categories.some((c) =>
      !c.kind && (c.parentId || undefined) === parentId && (c.name || "").trim() === trimmed)) {
      throw new Error("DUP_NAME");
    }
    // order 按同级递增；顶级新分类自然落在预置之后、「新导入」(999900) 之前
    const siblings = this.state.categories.filter((c) =>
      (c.parentId || undefined) === parentId && c.builtin !== "import" && c.builtin !== "all");
    const order = Math.max(0, ...siblings.map((c) => c.order ?? 0)) + 100;
    const cat: Category = { id: genId("cat"), name: trimmed, nameEn, order, updatedAt: Date.now() };
    if (parentId) cat.parentId = parentId;
    if (url) cat.url = url;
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
    touchCategory(cat);
    this.save();
    return cat;
  }

  /**
   * 编辑分类（v3.2）：name / url（null 或空串清除链接）/ parentId（null 移到顶级）。
   * 校验：链接仅 http/https；移动不得成环、子树整体深度不得超 5 级；
   * 内置快捷/全部/新导入不可挂链接、不可移动；预置分类可挂链接不可移动。
   */
  updateCategory(id, patch: { name?: string; url?: string | null; parentId?: string | null }) {
    const cat = this.state.categories.find((c) => c.id === id);
    if (!cat) throw new Error("NOT_FOUND");
    if (patch.name !== undefined) {
      const trimmed = String(patch.name).trim();
      if (!trimmed) throw new Error("EMPTY_NAME");
      if (this.state.categories.some((c) => c.id !== id && !c.kind === !cat.kind
        && (c.parentId || undefined) === (cat.parentId || undefined)
        && (c.name || "").trim() === trimmed)) throw new Error("DUP_NAME");
      cat.name = trimmed;
      delete cat.nameEn;
    }
    if (patch.url !== undefined) {
      if (cat.builtin && cat.builtin !== "primary") throw new Error("INVALID_URL");
      if (patch.url === null || String(patch.url).trim() === "") delete cat.url;
      else {
        const url = normalizeCategoryUrl(patch.url);
        if (!url) throw new Error("INVALID_URL");
        cat.url = url;
      }
    }
    if (patch.parentId !== undefined) {
      if (cat.builtin) throw new Error("INVALID_PARENT");
      const parentId = patch.parentId || undefined;
      if (parentId) {
        const parent = this.state.categories.find((c) => c.id === parentId);
        if (!parent) throw new Error("PARENT_NOT_FOUND");
        if (Boolean(parent.kind) !== Boolean(cat.kind)
          || (parent.builtin && parent.builtin !== "primary")) throw new Error("INVALID_PARENT");
        const err = validateParentPlacement(
          this.state.categories, id, parentId, subtreeHeight(this.state.categories, id));
        if (err) throw new Error(err);
      }
      if (parentId) cat.parentId = parentId;
      else delete cat.parentId;
    }
    touchCategory(cat);
    this.save();
    return cat;
  }

  removeCategory(id) {
    const cat = this.state.categories.find((c) => c.id === id);
    // 任何内置分类都不可删：预置分类必须走 removePresetCategory 以记录 dismissedPresetCats，
    // 否则升级时分类与其下预置卡会被重新注入（复活）。收藏夹文件夹走 removeBookmarkFolder。
    if (!cat || cat.builtin || cat.kind === "bookmark-folder") {
      throw new Error("NOT_DELETABLE");
    }
    const children = this.state.categories.filter((c) => c.parentId === id);
    const ids = this.state.cards.filter((c) => c.categoryId === id && !c.deletedAt).map((c) => c.id);
    if (children.length) {
      // 删除父级（v3.2 明确处置，不丢卡）：子级上提到被删分类的父级（无则顶级），
      // 本级卡片移到父级分类（无父级则「新导入」），卡片不删除。
      for (const child of children) {
        if (cat.parentId) child.parentId = cat.parentId;
        else delete child.parentId;
        touchCategory(child);
      }
      const home = cat.parentId || BUILTIN_IDS.import;
      for (const card of this.state.cards) {
        if (card.categoryId === id && !card.deletedAt) {
          card.categoryId = home;
          card.updatedAt = Math.max(Date.now(), (card.updatedAt || 0) + 1);
        }
      }
    } else {
      // 叶子分类保持旧口径：卡片软删进最近删除（可恢复）
      for (const cid of ids) this.removeCard(cid);
    }
    recordCategoryTombstone(this.state, cat);
    this.state.categories = this.state.categories.filter((c) => c.id !== id);
    this.save();
    return ids.length;
  }

  // 删除预置分类：其下所有预置卡记入 dismissedPresetIds，分类本身记入 dismissedPresetCats，
  // 升级时均不复活（规格 3.8）。子级上提到顶级不丢。返回软删卡数。
  removePresetCategory(id) {
    const cat = this.state.categories.find((c) => c.id === id);
    if (!cat || cat.builtin !== "primary") throw new Error("NOT_PRESET");
    const cards = this.state.cards.filter((c) => c.categoryId === id && !c.deletedAt);
    for (const c of cards) {
      c.deletedAt = Date.now();
      c.updatedAt = Math.max(c.deletedAt, (c.updatedAt || 0) + 1);
      if (c.presetId) this.dismissPreset(c.presetId);
    }
    for (const child of this.state.categories) {
      if (child.parentId === id) {
        if (cat.parentId) child.parentId = cat.parentId;
        else delete child.parentId;
        touchCategory(child);
      }
    }
    // 分类级 dismiss 记录
    if (!this.state.dismissedPresetCats) this.state.dismissedPresetCats = [];
    if (!this.state.dismissedPresetCats.includes(id)) this.state.dismissedPresetCats.push(id);
    while (this.state.dismissedPresetCats.length > LIMITS.dismissedPresets) this.state.dismissedPresetCats.shift();
    recordCategoryTombstone(this.state, cat);
    this.state.categories = this.state.categories.filter((c) => c.id !== id);
    this.save();
    return cards.length;
  }

  // ---------- 收藏夹链接项（v3.2） ----------
  addLink(title: string, url: string, folderId: string | null = null) {
    const normalized = normalizeCategoryUrl(url);
    if (!normalized) throw new Error("INVALID_URL");
    const links = this.state.links || (this.state.links = []);
    const existing = links.find((l) => l.url === normalized);
    if (existing) return existing; // 按网址去重
    const folder = folderId
      ? this.state.categories.find((c) => c.id === folderId && c.kind === "bookmark-folder")
      : null;
    const link = {
      id: genId("lnk"),
      title: String(title || "").trim() || normalized,
      url: normalized,
      folderId: folder ? folder.id : null,
      order: Math.max(0, ...links.map((l) => l.order ?? 0)) + 100,
      createdAt: Date.now(),
      source: "bookmark" as const,
    };
    links.push(link);
    this.save();
    return link;
  }

  renameLink(id: string, title: string) {
    const link = (this.state.links || []).find((l) => l.id === id);
    if (!link) return null;
    const trimmed = String(title || "").trim();
    if (!trimmed) throw new Error("EMPTY_NAME");
    link.title = trimmed;
    this.save();
    return link;
  }

  removeLink(id: string) {
    const before = (this.state.links || []).length;
    this.state.links = (this.state.links || []).filter((l) => l.id !== id);
    if (this.state.links.length === before) return false;
    this.save();
    return true;
  }

  /** 整体删除收藏夹文件夹（含子文件夹与其中链接，只删导入副本） */
  removeBookmarkFolder(id: string) {
    const cat = this.state.categories.find((c) => c.id === id && c.kind === "bookmark-folder");
    if (!cat) throw new Error("NOT_FOUND");
    const doomed = new Set([id, ...descendantIds(this.state.categories, id)]);
    const linksBefore = (this.state.links || []).length;
    this.state.links = (this.state.links || []).filter((l) => !l.folderId || !doomed.has(l.folderId));
    this.state.categories = this.state.categories.filter((c) => !doomed.has(c.id));
    this.save();
    return { folders: doomed.size, links: linksBefore - this.state.links.length };
  }

  /**
   * 导入解析好的收藏夹：文件夹按路径复用/新建（kind=bookmark-folder，≤5 级已在解析时平铺），
   * 链接按网址去重。返回实际新建计数。
   */
  importBookmarks(parsed: ParsedBookmarks) {
    const links = this.state.links || (this.state.links = []);
    const existingUrls = new Set(links.map((l) => l.url));
    // 已有文件夹路径 → id
    const folderByPath = new Map<string, string>();
    const pathOf = (cat: Category): string => {
      const names = [cat.name];
      let cur = cat;
      const seen = new Set([cat.id]);
      while (cur.parentId && !seen.has(cur.parentId)) {
        const parent = this.state.categories.find((c) => c.id === cur.parentId);
        if (!parent) break;
        names.unshift(parent.name);
        seen.add(parent.id);
        cur = parent;
      }
      return names.join("\u0001");
    };
    for (const cat of this.state.categories) {
      if (cat.kind === "bookmark-folder") folderByPath.set(pathOf(cat), cat.id);
    }
    let foldersCreated = 0;
    const ensureFolder = (path: string[]): string | null => {
      if (!path.length) return null;
      let parentId: string | undefined;
      for (let i = 0; i < path.length; i++) {
        const key = path.slice(0, i + 1).join("\u0001");
        let id = folderByPath.get(key);
        if (!id) {
          const siblings = this.state.categories.filter((c) =>
            c.kind === "bookmark-folder" && (c.parentId || undefined) === parentId);
          const cat: Category = {
            id: genId("cat"),
            name: path[i],
            kind: "bookmark-folder",
            order: Math.max(0, ...siblings.map((c) => c.order ?? 0)) + 100,
          };
          if (parentId) cat.parentId = parentId;
          this.state.categories.push(cat);
          id = cat.id;
          folderByPath.set(key, id);
          foldersCreated++;
        }
        parentId = id;
      }
      return parentId || null;
    };
    for (const folder of parsed.folders) ensureFolder(folder);
    let linksAdded = 0;
    let skipped = parsed.duplicateInFile + parsed.skippedInvalid;
    let order = Math.max(0, ...links.map((l) => l.order ?? 0));
    for (const item of parsed.links) {
      if (existingUrls.has(item.url)) { skipped++; continue; }
      existingUrls.add(item.url);
      order += 100;
      links.push({
        id: genId("lnk"),
        title: item.title,
        url: item.url,
        folderId: ensureFolder(item.folderPath),
        order,
        createdAt: Date.now(),
        source: "bookmark",
      });
      linksAdded++;
    }
    this.save();
    return { foldersCreated, linksAdded, skipped };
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

  // ---------- 导入（规格 2.8 / 3.7 + v3.2 层级/链接/收藏夹） ----------
  // mode: "merge" 按 id/presetId 去重追加；"replace" 覆盖导入（需调用方二次确认）
  // incomingLinks：收藏夹链接项（可选），按网址去重，folderId 经分类 id 映射还原
  // 返回 { added, skipped: [{title, reason}], linksAdded, linksSkipped }
  importCards(incoming, categories, mode, incomingLinks: any[] = []) {
    const added: any[] = [];
    const skipped: any[] = [];
    if (mode === "replace") {
      // 覆盖导入：清空用户卡片与链接，保留内置 Tab 与预置卡。
      // 预置卡是插件的基线数据，清掉它们会让库在下次重启前变成空壳。
      // 覆盖导入的删除也要同步得出去：用户卡进账本、用户分类留墓碑，防远端复活
      for (const c of this.state.cards) {
        if (!(c.presetId && !c.deletedAt)) {
          recordTombstoneLedger(this.state, c.id, "card", Date.now());
        }
      }
      for (const cat of this.state.categories) {
        if (!cat.builtin && cat.kind !== "bookmark-folder") {
          recordCategoryTombstone(this.state, cat);
        }
      }
      this.state.cards = this.state.cards.filter((c) => c.presetId && !c.deletedAt);
      this.state.categories = this.state.categories.filter((c) => c.builtin);
      for (const cat of this.state.categories) delete cat.parentId;
      this.state.links = [];
    }
    // 分类映射（v3.2）：优先按 id 对齐，其次按「父级映射 + 名称 + kind」并入，
    // 新建保留来源 id（不冲突时）与 parentId/url/kind；超 5 级/环由 repairCategoryTree 平铺修复。
    const incomingCats = (categories || []).filter((c) => c && c.name);
    const idMap = new Map<string, string>();
    for (const cat of incomingCats) {
      if (cat.id && this.state.categories.some((c) => c.id === cat.id)) idMap.set(String(cat.id), String(cat.id));
    }
    // 按来源深度排序，保证父级先建（来源本身有环时深度计算安全截断）
    const depthOf = (cat: any): number => {
      let d = 1;
      let cur = cat;
      const seen = new Set<string>();
      while (cur?.parentId && !seen.has(String(cur.parentId))) {
        seen.add(String(cur.parentId));
        cur = incomingCats.find((c) => String(c.id) === String(cur.parentId));
        if (!cur) break;
        d++;
      }
      return d;
    };
    const ordered = [...incomingCats].sort((a, b) => depthOf(a) - depthOf(b));
    for (const cat of ordered) {
      if (cat.id && idMap.has(String(cat.id))) {
        // 已有分类：补齐缺失的链接/层级信息（不覆盖已有值）
        const existing = this.state.categories.find((c) => c.id === idMap.get(String(cat.id)));
        if (existing && !existing.url && cat.url) {
          const url = normalizeCategoryUrl(cat.url);
          if (url) { existing.url = url; touchCategory(existing); }
        }
        continue;
      }
      const parentId = cat.parentId ? idMap.get(String(cat.parentId)) : undefined;
      const kind = cat.kind === "bookmark-folder" ? "bookmark-folder" as const : undefined;
      const same = this.state.categories.find((c) =>
        Boolean(c.kind) === Boolean(kind)
        && (c.parentId || undefined) === (parentId || undefined)
        && (c.name || "").trim() === String(cat.name).trim());
      if (same) {
        if (cat.id) idMap.set(String(cat.id), same.id);
        if (!same.url && cat.url) {
          const url = normalizeCategoryUrl(cat.url);
          if (url) { same.url = url; touchCategory(same); }
        }
        continue;
      }
      const keepId = cat.id && !this.state.categories.some((c) => c.id === String(cat.id))
        ? String(cat.id) : genId("cat");
      const siblings = this.state.categories.filter((c) =>
        (c.parentId || undefined) === (parentId || undefined) && c.builtin !== "import" && c.builtin !== "all");
      const created: Category = {
        id: keepId,
        name: String(cat.name).trim(),
        nameEn: cat.nameEn ? String(cat.nameEn) : undefined,
        order: Number.isFinite(cat.order) ? cat.order : Math.max(0, ...siblings.map((c) => c.order ?? 0)) + 100,
        updatedAt: Number.isFinite(cat.updatedAt) ? cat.updatedAt : Date.now(),
      };
      if (parentId) created.parentId = parentId;
      if (kind) created.kind = kind;
      const url = cat.url ? normalizeCategoryUrl(cat.url) : null;
      if (url) created.url = url;
      this.state.categories.push(created);
      if (Array.isArray(this.state.deletedCategories)) {
        this.state.deletedCategories = this.state.deletedCategories
          .filter((c: any) => c.id !== keepId || c.deletedAt > (created.updatedAt || 0));
      }
      if (cat.id) idMap.set(String(cat.id), keepId);
    }
    repairCategoryTree(this.state.categories);
    // 名称/路径兜底映射（Markdown 导入只有分类名或「父 / 子」路径）
    const catByName = new Map<string, string>();
    for (const cat of this.state.categories) {
      if (!catByName.has(cat.name)) catByName.set(cat.name, cat.id);
      const names = [cat.name];
      let cur = cat;
      const seen = new Set([cat.id]);
      while (cur.parentId && !seen.has(cur.parentId)) {
        const parent = this.state.categories.find((c) => c.id === cur.parentId);
        if (!parent) break;
        names.unshift(parent.name);
        seen.add(parent.id);
        cur = parent;
      }
      catByName.set(names.join(" / "), cat.id);
    }
    for (const inc of incoming || []) {
      if (!inc || !inc.title) { skipped.push({ title: "(无标题)", reason: "缺少标题" }); continue; }
      const dup = this.state.cards.find((c) =>
        !c.deletedAt && ((inc.id && c.id === inc.id) || (inc.presetId && c.presetId === inc.presetId)));
      if (dup) { skipped.push({ title: inc.title, reason: "已存在" }); continue; }
      const mapped = inc.categoryId ? idMap.get(String(inc.categoryId)) : undefined;
      const direct = inc.categoryId && this.state.categories.some((c) => c.id === inc.categoryId && c.kind !== "bookmark-folder")
        ? inc.categoryId : undefined;
      const categoryId = mapped && this.state.categories.some((c) => c.id === mapped && c.kind !== "bookmark-folder")
        ? mapped
        : (direct || catByName.get(inc.categoryName) || BUILTIN_IDS.import);
      // 保留来源 id：merge 的「按 id 去重」才有意义，同一份备份连导两次不会翻倍。
      // 只有与现有卡片 id 冲突时才另分配。
      const keepId = inc.id && !this.state.cards.some((c) => c.id === inc.id) ? inc.id : genId("pp");
      const card = {
        id: keepId, title: asText(inc.title), titleEn: asOptionalText(inc.titleEn),
        prompt: asText(inc.prompt ?? inc.content), promptEn: asOptionalText(inc.promptEn),
        categoryId, tags: dedupe(inc.tags || []), badges: asTextArray(inc.badges),
        badgesEn: inc.badgesEn == null ? undefined : asTextArray(inc.badgesEn),
        tagsEn: inc.tagsEn == null ? undefined : asTextArray(inc.tagsEn),
        order: nextOrder(this.state.cards, categoryId),
        createdAt: inc.createdAt || Date.now(), updatedAt: Date.now(), usageCount: 0,
        presetId: inc.presetId, sourceCardId: inc.sourceCardId,
        manualVars: typeof inc.manualVars === "boolean" ? inc.manualVars : undefined,
        pinned: typeof inc.pinned === "boolean" ? inc.pinned : undefined,
        conflictOf: typeof inc.conflictOf === "string" ? inc.conflictOf : undefined,
        conflictAt: Number.isFinite(inc.conflictAt) ? inc.conflictAt : undefined,
      };
      this.state.cards.push(card);
      added.push(card);
    }
    // 收藏夹链接项：按网址去重，文件夹经 id 映射还原（映射不到回根层，不丢链接）
    const links = this.state.links || (this.state.links = []);
    const existingUrls = new Set(links.map((l) => l.url));
    let linksAdded = 0;
    let linksSkipped = 0;
    let linkOrder = Math.max(0, ...links.map((l) => l.order ?? 0));
    for (const inc of incomingLinks || []) {
      const url = inc ? normalizeCategoryUrl(inc.url) : null;
      if (!url || existingUrls.has(url)) { linksSkipped++; continue; }
      existingUrls.add(url);
      const mappedFolder = inc.folderId ? idMap.get(String(inc.folderId)) : undefined;
      const folderId = mappedFolder
        && this.state.categories.some((c) => c.id === mappedFolder && c.kind === "bookmark-folder")
        ? mappedFolder : null;
      linkOrder += 100;
      links.push({
        id: inc.id && !links.some((l) => l.id === inc.id) ? String(inc.id) : genId("lnk"),
        title: asText(inc.title) || url,
        url,
        folderId,
        order: Number.isFinite(inc.order) ? inc.order : linkOrder,
        createdAt: Number.isFinite(inc.createdAt) ? inc.createdAt : Date.now(),
        ...(inc.source === "bookmark" ? { source: "bookmark" as const } : {}),
      });
      linksAdded++;
    }
    this.save();
    return { added, skipped, linksAdded, linksSkipped };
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

function dedupe(arr: any): string[] {
  const list = Array.isArray(arr) ? arr : arr == null ? [] : [arr];
  return [...new Set(list.map((s) => asText(s).trim()).filter(Boolean))];
}

/**
 * 文本字段归一化：导入/外部数据可能把正文写成数字/对象/缺失，
 * 若原样入库，导出时 c.prompt.split 会抛 TypeError 并拖垮整份备份。
 * 入库即统一为字符串（对象优先取 text/content/prompt 字段）。
 */
export function asText(value: any): string {
  if (typeof value === "string") return value;
  if (value == null) return "";
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
  if (typeof value === "object") {
    const inner = value.text ?? value.content ?? value.prompt;
    if (typeof inner === "string") return inner;
    try { return JSON.stringify(value) ?? ""; } catch { return ""; }
  }
  return "";
}

function asTextArray(value: any): string[] {
  return dedupe(value);
}

function asOptionalText(value: any): string | undefined {
  return value == null ? undefined : asText(value);
}
