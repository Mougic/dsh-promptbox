// sync.ts — 卡片同步 core 层（卡片全同步；设置只同步少数通用项：语言、分类顺序）
//
// 设计约定：
// - 只同步卡片内容（正文/标题/分类标签/收藏/变量定义 manualVars）与普通分类；
//   不同步设置、usageCount/lastUsedAt、收藏夹（kind=bookmark-folder 分类与 links）。
// - 冲突谁新听谁（updatedAt 大者胜）；卡片与分类删除都靠 deletedAt 墓碑防复活，
//   分类合并同样按 updatedAt LWW（旧快照无 updatedAt 时靠 exportedAt 兜底）。
// - 双端基于同一共同祖先（baseHash）同改一张卡时，败版另存为冲突版（橙点，不弹窗）。
// - 未来时间戳钳制到 now+5 分钟，防时钟漂移/伪造戳永久压制正常修改。
// - Token 绝不进同步数据：extract/validate/merge 全部走字段白名单，未知字段一律剔除。
import type { State, TombstoneLedgerEntry } from "./types.ts";

export type { TombstoneLedgerEntry };

export const SYNC_SCHEMA_VERSION = 1;

export interface SyncSnapshot {
  schemaVersion: number;
  exportedAt: number;
  deviceId: string;
  categories: any[];
  cards: any[];
  /** 少数通用设置（v3.5）：仅语言；分类顺序已在 categories[].order 里。
   *  站点开关/入口位置/邮件配置/Token 永不进快照。 */
  sharedPrefs?: { locale?: "zh" | "en"; localeUpdatedAt?: number };
  /** 超期墓碑清理后的紧凑账本（旧客户端不认识此字段会丢弃，不影响其余同步） */
  tombstones?: TombstoneLedgerEntry[];
}

/** 未来时间戳允许的时钟漂移；超出钳制到 now+该值 */
export const FUTURE_SKEW_MS = 5 * 60 * 1000;

export function clampTimestamp(value: number, now: number = Date.now()): number {
  if (!Number.isFinite(value)) return value;
  const cap = (Number.isFinite(now) ? now : Date.now()) + FUTURE_SKEW_MS;
  return value > cap ? cap : value;
}

function cleanSharedPrefs(raw: any, now: number = Date.now()): SyncSnapshot["sharedPrefs"] {
  if (!isRecord(raw)) return undefined;
  const out: NonNullable<SyncSnapshot["sharedPrefs"]> = {};
  if (raw.locale === "zh" || raw.locale === "en") out.locale = raw.locale;
  if (isFiniteNumber(raw.localeUpdatedAt)) out.localeUpdatedAt = clampTimestamp(raw.localeUpdatedAt, now);
  return out.locale ? out : undefined;
}

/** 账本清洗：只留合法条目，同 id+kind 取 deletedAt 大者，未来戳钳制 */
function cleanTombstones(raw: any, now: number = Date.now()): TombstoneLedgerEntry[] {
  if (!Array.isArray(raw)) return [];
  const byKey = new Map<string, TombstoneLedgerEntry>();
  for (const entry of raw) {
    if (!isRecord(entry) || typeof entry.id !== "string" || entry.id === "") continue;
    if (entry.kind !== "card" && entry.kind !== "category") continue;
    if (!isFiniteNumber(entry.deletedAt) || entry.deletedAt < 0) continue;
    const clean: TombstoneLedgerEntry = {
      id: entry.id, kind: entry.kind, deletedAt: clampTimestamp(entry.deletedAt, now),
    };
    const key = clean.kind + ":" + clean.id;
    const prev = byKey.get(key);
    if (!prev || clean.deletedAt > prev.deletedAt) byKey.set(key, clean);
  }
  return [...byKey.values()].sort((a, b) =>
    a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export type SyncStage = "connect" | "auth" | "pull" | "merge" | "push" | "done";

// ---------- 白名单字段 ----------
const CARD_STRING_FIELDS = [
  "id", "presetId", "presetHash", "title", "titleEn", "prompt", "promptEn",
  "categoryId", "sourceCardId", "syncDeviceId", "conflictOf", "baseHash",
];
const CARD_NUMBER_FIELDS = ["presetVersion", "order", "createdAt", "updatedAt", "deletedAt", "conflictAt"];
const CARD_TIMESTAMP_FIELDS = new Set(["createdAt", "updatedAt", "deletedAt", "conflictAt"]);
const CARD_BOOLEAN_FIELDS = ["userModified", "pinned", "manualVars"];
const CARD_STRING_ARRAY_FIELDS = ["tags", "badges", "badgesEn", "tagsEn"];
// 缺省时补默认值的必填字段（其余字段缺省即不出现）
const CARD_DEFAULTS: Record<string, any> = {
  title: "", prompt: "", categoryId: "", tags: [], badges: [],
  order: 0, createdAt: 0, updatedAt: 0,
};

const CATEGORY_STRING_FIELDS = ["id", "name", "nameEn", "parentId", "url", "syncDeviceId"];
const BUILTIN_TABS = ["quick", "all", "import", "primary"];
/** 内置/预置分类 id 与 builtin 的唯一合法对应；其余 id 携带 builtin 即伪造 */
export const CANONICAL_BUILTIN: Record<string, string> = {
  cat_quick: "quick",
  cat_all: "all",
  cat_import: "import",
  cat_learn: "primary",
  cat_write: "primary",
  cat_analyze: "primary",
  cat_ideate: "primary",
  cat_execute: "primary",
  cat_deconstruct: "primary",
  cat_teach: "primary",
};

function isRecord(value: any): boolean {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isFiniteNumber(value: any): boolean {
  return typeof value === "number" && Number.isFinite(value);
}

function isStringArray(value: any): boolean {
  return Array.isArray(value) && value.every((v) => typeof v === "string");
}

function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * 白名单清洗一张卡。strict=true（外部数据校验）时字段类型错误返回 null；
 * strict=false（本地数据提取/合并）时坏字段降级为默认值/剔除，单张坏卡不拖垮整份快照。
 * 无 id 的卡两种模式都返回 null。usageCount/lastUsedAt/token 等非白名单字段永不保留。
 */
function cleanCard(raw: any, strict: boolean, now: number = Date.now()): any | null {
  if (!isRecord(raw) || typeof raw.id !== "string" || raw.id === "") return null;
  const out: Record<string, any> = {};
  for (const field of CARD_STRING_FIELDS) {
    const v = raw[field];
    if (v === undefined) continue;
    if (typeof v === "string") out[field] = v;
    else if (strict) return null;
  }
  for (const field of CARD_NUMBER_FIELDS) {
    const v = raw[field];
    if (v === undefined) continue;
    if (isFiniteNumber(v)) out[field] = CARD_TIMESTAMP_FIELDS.has(field) ? clampTimestamp(v, now) : v;
    else if (strict) return null;
  }
  for (const field of CARD_BOOLEAN_FIELDS) {
    const v = raw[field];
    if (v === undefined) continue;
    if (typeof v === "boolean") out[field] = v;
    else if (strict) return null;
  }
  for (const field of CARD_STRING_ARRAY_FIELDS) {
    const v = raw[field];
    if (v === undefined) continue;
    if (isStringArray(v)) out[field] = [...v];
    else if (strict) return null;
    else if (Array.isArray(v)) out[field] = v.filter((x) => typeof x === "string");
  }
  for (const [field, fallback] of Object.entries(CARD_DEFAULTS)) {
    if (out[field] === undefined) out[field] = Array.isArray(fallback) ? [...fallback] : fallback;
  }
  return out;
}

/** 白名单清洗一个分类；收藏夹文件夹（kind=bookmark-folder）不同步，返回 null。 */
function cleanCategory(raw: any, strict: boolean, now: number = Date.now()): any | null {
  if (!isRecord(raw) || typeof raw.id !== "string" || raw.id === "") return null;
  if (raw.kind === "bookmark-folder") return null;
  const out: Record<string, any> = {};
  for (const field of CATEGORY_STRING_FIELDS) {
    const v = raw[field];
    if (v === undefined) continue;
    if (typeof v !== "string") {
      if (strict) return null;
      continue;
    }
    if (field === "url" && !isHttpUrl(v)) {
      if (strict) return null;
      continue;
    }
    if (field === "parentId" && v === "") continue;
    out[field] = v;
  }
  // 内置伪造校验：builtin 必须与 id 的唯一合法对应一致。
  // strict（外部快照）伪造/缺失一律拒绝整份；非 strict（本地/合并）剥离伪造、补回正牌。
  const canonical = CANONICAL_BUILTIN[out.id];
  if (raw.builtin !== undefined) {
    if (BUILTIN_TABS.includes(raw.builtin) && canonical === raw.builtin) out.builtin = raw.builtin;
    else if (strict) return null;
  } else if (canonical) {
    if (strict) return null;
    out.builtin = canonical;
  }
  if (raw.order !== undefined) {
    if (isFiniteNumber(raw.order)) out.order = raw.order;
    else if (strict) return null;
  }
  if (raw.pinned !== undefined) {
    if (typeof raw.pinned === "boolean") out.pinned = raw.pinned;
    else if (strict) return null;
  }
  for (const field of ["updatedAt", "deletedAt"] as const) {
    if (raw[field] !== undefined) {
      if (isFiniteNumber(raw[field])) out[field] = clampTimestamp(raw[field], now);
      else if (strict) return null;
    }
  }
  if (out.name === undefined) out.name = "";
  if (out.order === undefined) out.order = 0;
  return out;
}

/** 稳定序列化（键排序），用于确定性比较与内容比对。 */
function stableStringify(value: any): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  const keys = Object.keys(value).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + stableStringify(value[k])).join(",") + "}";
}

/** cyrb53 双种子哈希（约 106 位），同步/浏览器通用，不依赖 crypto.subtle 的异步接口 */
export function hashString(text: string): string {
  const cyrb = (seed: number): number => {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < text.length; i++) {
      const ch = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 4294967296 * (2097151 & h2) + (h1 >>> 0);
  };
  return cyrb(0).toString(36) + "." + cyrb(0x9e3779b9).toString(36);
}

/** 卡片内容哈希：只含用户可见内容字段（不含时间戳/设备/baseHash 本身） */
export function cardContentHash(card: any): string {
  const clean = cleanCard(card, false) || {};
  const content: Record<string, any> = {};
  for (const field of [
    "title", "titleEn", "prompt", "promptEn", "categoryId", "tags", "badges",
    "badgesEn", "tagsEn", "order", "pinned", "manualVars", "presetId", "sourceCardId",
  ]) {
    if (clean[field] !== undefined) content[field] = clean[field];
  }
  return hashString(stableStringify(content));
}

/**
 * 快照内容哈希：卡片/分类/语言/墓碑账本的内容指纹，忽略 exportedAt/deviceId/
 * syncDeviceId。本地同步无变更短路与 GitHub 无变化不推共用。
 */
export function snapshotContentHash(snap: SyncSnapshot): string {
  const strip = (list: any[]) => (Array.isArray(list) ? list : [])
    .map((item) => {
      const { syncDeviceId: _dropped, ...rest } = item || {};
      return rest;
    })
    .sort((x, y) => (String(x.id) < String(y.id) ? -1 : String(x.id) > String(y.id) ? 1 : 0));
  return hashString(stableStringify({
    categories: strip(snap?.categories),
    cards: strip(snap?.cards),
    sharedPrefs: snap?.sharedPrefs || null,
    tombstones: cleanTombstones(snap?.tombstones, Number.MAX_SAFE_INTEGER),
  }));
}

// ---------- 提取 / 校验 ----------

/**
 * 从本地 state 提取同步快照：白名单字段、剔除 usageCount/lastUsedAt 与收藏夹分类，
 * 每张卡（含墓碑）打上 syncDeviceId=deviceId 供合并平局裁决。深拷贝，不与 state 共享引用。
 */
export function extractSyncSnapshot(
  state: State,
  deviceId: string,
  now: number = Date.now(),
): SyncSnapshot {
  const at = isFiniteNumber(now) ? now : Date.now();
  const safeState: any = isRecord(state) ? state : {};
  const stamp = (c: any) => ({ ...c, syncDeviceId: String(deviceId ?? "") });
  const aliveCategories = (Array.isArray(safeState.categories) ? safeState.categories : [])
    .map((c: any) => cleanCategory(c, false, at))
    .filter(Boolean);
  // 分类墓碑随快照走（防删除复活）；与存活分类同 id 时由合并 LWW 裁决，这里都带上
  const tombstoneCategories = (Array.isArray(safeState.deletedCategories) ? safeState.deletedCategories : [])
    .filter((c: any) => isRecord(c) && isFiniteNumber(c.deletedAt))
    .map((c: any) => cleanCategory(c, false, at))
    .filter(Boolean);
  const categories = [...aliveCategories, ...tombstoneCategories].map(stamp);
  const cards = (Array.isArray(safeState.cards) ? safeState.cards : [])
    .map((c: any) => cleanCard(c, false, at))
    .filter(Boolean)
    .map(stamp);
  const ui = isRecord(safeState.ui) ? safeState.ui : {};
  const sharedPrefs = cleanSharedPrefs({
    locale: ui.locale,
    localeUpdatedAt: ui.localeUpdatedAt,
  }, at);
  const tombstones = cleanTombstones(safeState.tombstoneLedger, at);
  return {
    schemaVersion: SYNC_SCHEMA_VERSION,
    exportedAt: at,
    deviceId: String(deviceId ?? ""),
    categories,
    cards,
    ...(sharedPrefs ? { sharedPrefs } : {}),
    ...(tombstones.length ? { tombstones } : {}),
  };
}

/**
 * 结构校验 + 白名单清洗外部快照（如远端文件）。顶层结构非法、schemaVersion 不支持、
 * 任一卡片/分类字段类型错误时返回 null（调用方应中止同步，绝不拿残缺数据覆盖远端）；
 * 未知字段（含 token/githubToken/usageCount）一律剔除。收藏夹分类直接丢弃。
 */
export function validateSyncSnapshot(x: any, now: number = Date.now()): SyncSnapshot | null {
  const at = isFiniteNumber(now) ? now : Date.now();
  if (!isRecord(x)) return null;
  if (x.schemaVersion !== SYNC_SCHEMA_VERSION) return null;
  if (!isFiniteNumber(x.exportedAt) || x.exportedAt < 0) return null;
  if (typeof x.deviceId !== "string") return null;
  if (!Array.isArray(x.categories) || !Array.isArray(x.cards)) return null;

  const categories: any[] = [];
  for (const raw of x.categories) {
    if (isRecord(raw) && raw.kind === "bookmark-folder") continue; // 收藏夹不同步，静默丢弃
    const cat = cleanCategory(raw, true, at);
    if (!cat) return null;
    categories.push(cat);
  }
  const dedupedCategories = dedupeCategories(categories, x.exportedAt, x.exportedAt);
  // 分类环 / 超 5 级：外部快照直接拒绝（本地合并产生的环在 merge 里确定性断开）
  if (hasCategoryCycleOrTooDeep(dedupedCategories)) return null;
  const cards: any[] = [];
  for (const raw of x.cards) {
    const card = cleanCard(raw, true, at);
    if (!card) return null;
    cards.push(card);
  }
  const sharedPrefs = cleanSharedPrefs(x.sharedPrefs, at);
  const tombstones = cleanTombstones(x.tombstones, at);
  return {
    schemaVersion: SYNC_SCHEMA_VERSION,
    exportedAt: clampTimestamp(x.exportedAt, at),
    deviceId: x.deviceId,
    categories: dedupedCategories,
    cards: dedupeCards(cards),
    ...(sharedPrefs ? { sharedPrefs } : {}),
    ...(tombstones.length ? { tombstones } : {}),
  };
}

/** 分类父链是否有环或深度 >5（悬空父级不算，apply 时上提顶级） */
function hasCategoryCycleOrTooDeep(categories: any[]): boolean {
  const byId = new Map(categories.map((c) => [c.id, c]));
  for (const cat of categories) {
    const seen = new Set<string>([cat.id]);
    let depth = 1;
    let cur = cat;
    while (cur.parentId && byId.has(cur.parentId)) {
      if (seen.has(cur.parentId)) return true;
      seen.add(cur.parentId);
      depth += 1;
      if (depth > 5) return true;
      cur = byId.get(cur.parentId);
    }
  }
  return false;
}

/**
 * 确定性断环/限深：两份各自合法的快照合并后可能成环（A 父 B、B 父 A）。
 * 每轮找环，摘掉环中 (updatedAt, id) 最小者的 parentId，与合并参数顺序无关。
 */
function breakCategoryCycles(categories: any[]): any[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const depthOf = (cat: any): number => {
    let depth = 1;
    const seen = new Set<string>([cat.id]);
    let cur = cat;
    while (cur.parentId && byId.has(cur.parentId) && !seen.has(cur.parentId)) {
      seen.add(cur.parentId);
      depth += 1;
      cur = byId.get(cur.parentId);
    }
    return depth;
  };
  for (let guard = 0; guard < categories.length * 2 + 2; guard++) {
    // 找环：沿父链走，回到链上节点即成环
    let cycle: any[] | null = null;
    for (const cat of categories) {
      const chain: any[] = [];
      const pos = new Map<string, number>();
      let cur: any = cat;
      while (cur) {
        if (pos.has(cur.id)) { cycle = chain.slice(pos.get(cur.id)); break; }
        pos.set(cur.id, chain.length);
        chain.push(cur);
        cur = cur.parentId ? byId.get(cur.parentId) : undefined;
      }
      if (cycle) break;
    }
    if (cycle) {
      const victim = [...cycle].sort((x, y) =>
        (categoryEffectiveAt(x) - categoryEffectiveAt(y)) || (x.id < y.id ? -1 : 1))[0];
      delete victim.parentId;
      continue;
    }
    const tooDeep = categories.filter((c) => depthOf(c) > 5)
      .sort((x, y) => (x.id < y.id ? -1 : 1));
    if (!tooDeep.length) break;
    delete tooDeep[0].parentId;
  }
  return categories;
}

function categoryEffectiveAt(cat: any): number {
  return Math.max(
    isFiniteNumber(cat?.updatedAt) ? cat.updatedAt : 0,
    isFiniteNumber(cat?.deletedAt) ? cat.deletedAt : 0,
  );
}

// ---------- 合并 ----------

/**
 * 两张同 id 卡谁胜：updatedAt 大者胜；相等时有 deletedAt 的墓碑胜（防复活）；
 * 再相等按 syncDeviceId 字典序大者胜；仍相等按内容稳定序列化字典序大者胜，
 * 保证 merge(a,b) 与 merge(b,a) 结果一致（确定性）。
 */
function pickCardWinner(a: any, b: any): any {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b;
  const aDeleted = isFiniteNumber(a.deletedAt);
  const bDeleted = isFiniteNumber(b.deletedAt);
  if (aDeleted !== bDeleted) return aDeleted ? a : b;
  const aDevice = typeof a.syncDeviceId === "string" ? a.syncDeviceId : "";
  const bDevice = typeof b.syncDeviceId === "string" ? b.syncDeviceId : "";
  if (aDevice !== bDevice) return aDevice > bDevice ? a : b;
  return stableStringify(a) >= stableStringify(b) ? a : b;
}

function dedupeCards(cards: any[]): any[] {
  const byId = new Map<string, any>();
  for (const card of cards) {
    const prev = byId.get(card.id);
    byId.set(card.id, prev ? pickCardWinner(prev, card) : card);
  }
  return [...byId.values()];
}

/**
 * 分类冲突 LWW：updatedAt/deletedAt 大者胜（删除墓碑与改名/排序/置顶同一口径）；
 * 两边都无时间戳（旧快照）时靠 exportedAt 兜底；再平局墓碑胜、设备字典序、
 * 内容字典序，保证 merge(a,b) 与 merge(b,a) 一致。
 */
function pickCategoryWinner(
  a: any, aExportedAt: number, b: any, bExportedAt: number,
): any {
  const aAt = categoryEffectiveAt(a);
  const bAt = categoryEffectiveAt(b);
  if (aAt !== bAt) return aAt > bAt ? a : b;
  const aDeleted = isFiniteNumber(a.deletedAt);
  const bDeleted = isFiniteNumber(b.deletedAt);
  if (aDeleted !== bDeleted) return aDeleted ? a : b;
  if (aExportedAt !== bExportedAt) return aExportedAt > bExportedAt ? a : b;
  // 内容字典序（含 syncDeviceId）兜底：与旧口径一致且与参数顺序无关
  return stableStringify(a) >= stableStringify(b) ? a : b;
}

function dedupeCategories(categories: any[], aExportedAt: number, bExportedAt: number): any[] {
  const byId = new Map<string, any>();
  for (const cat of categories) {
    const prev = byId.get(cat.id);
    byId.set(cat.id, prev ? pickCategoryWinner(prev, aExportedAt, cat, bExportedAt) : cat);
  }
  return [...byId.values()];
}

function byOrderThenId(a: any, b: any): number {
  const orderDiff = (a.order ?? 0) - (b.order ?? 0);
  if (orderDiff !== 0) return orderDiff;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * 双端同改检测：两边基于同一共同祖先（baseHash 相同且非空）、内容都已偏离祖先、
 * 且彼此不同 → 真并发冲突。顺序编辑（一方内容=其 baseHash）不触发。
 */
function isConcurrentConflict(a: any, b: any): boolean {
  if (isFiniteNumber(a.deletedAt) || isFiniteNumber(b.deletedAt)) return false;
  if (!a.baseHash || a.baseHash !== b.baseHash) return false;
  const aHash = cardContentHash(a);
  const bHash = cardContentHash(b);
  return aHash !== bHash && aHash !== a.baseHash && bHash !== b.baseHash;
}

/** 冲突败版另存：确定性 id，重复合并同一对版本不增殖 */
function conflictCopyOf(loser: any, winner: any): any {
  const at = Math.max(loser.updatedAt || 0, winner.updatedAt || 0);
  const copy: any = {
    ...loser,
    id: "pp_conflict_" + hashString(loser.id + ":" + cardContentHash(loser)).replace(".", "_"),
    title: (loser.title || "") + "（同步冲突版）",
    pinned: false,
    conflictOf: loser.id,
    conflictAt: at,
    updatedAt: at,
  };
  delete copy.deletedAt;
  copy.baseHash = cardContentHash(copy);
  return copy;
}

/**
 * 合并两份快照：卡片与分类都按 id + updatedAt LWW 合并（墓碑优先平局），
 * 双端同改另存冲突版，墓碑账本取并集并压制被账本记录删除的旧存活副本。
 * 结果 exportedAt=max，deviceId 取 a.deviceId；合并交换律/幂等由属性测试固化。
 * 输入即使带未知字段也会被白名单清洗，合并结果永不含 Token 等非同步字段。
 */
export function mergeSyncSnapshots(
  a: SyncSnapshot, b: SyncSnapshot, now: number = Date.now(),
): SyncSnapshot {
  const at = isFiniteNumber(now) ? now : Date.now();
  const aExportedAt = isFiniteNumber(a?.exportedAt) ? clampTimestamp(a.exportedAt, at) : 0;
  const bExportedAt = isFiniteNumber(b?.exportedAt) ? clampTimestamp(b.exportedAt, at) : 0;

  const sideCards = (list: any): Map<string, any> => {
    const byId = new Map<string, any>();
    for (const raw of Array.isArray(list) ? list : []) {
      const card = cleanCard(raw, false, at);
      if (!card) continue;
      const prev = byId.get(card.id);
      byId.set(card.id, prev ? pickCardWinner(prev, card) : card);
    }
    return byId;
  };
  const aCards = sideCards(a?.cards);
  const bCards = sideCards(b?.cards);
  const cardById = new Map<string, any>();
  const conflictCopies: any[] = [];
  for (const id of new Set([...aCards.keys(), ...bCards.keys()])) {
    const ca = aCards.get(id);
    const cb = bCards.get(id);
    if (!ca || !cb) {
      cardById.set(id, (ca || cb)!);
      continue;
    }
    const winner = pickCardWinner(ca, cb);
    cardById.set(id, winner);
    if (isConcurrentConflict(ca, cb)) {
      conflictCopies.push(conflictCopyOf(winner === ca ? cb : ca, winner));
    }
  }
  for (const copy of conflictCopies) {
    if (!cardById.has(copy.id)) cardById.set(copy.id, copy);
  }

  const categoryById = new Map<string, { cat: any; exportedAt: number }>();
  const addCategories = (list: any, exportedAt: number) => {
    for (const raw of Array.isArray(list) ? list : []) {
      const cat = cleanCategory(raw, false, at);
      if (!cat) continue;
      const prev = categoryById.get(cat.id);
      if (!prev) {
        categoryById.set(cat.id, { cat, exportedAt });
      } else {
        const winner = pickCategoryWinner(prev.cat, prev.exportedAt, cat, exportedAt);
        categoryById.set(cat.id, {
          cat: winner,
          exportedAt: winner === prev.cat ? prev.exportedAt : exportedAt,
        });
      }
    }
  };
  addCategories(a?.categories, aExportedAt);
  addCategories(b?.categories, bExportedAt);

  // 墓碑账本并集：被账本记录删除、且自身不比删除更新的存活/墓碑副本一律压掉，
  // 旧设备在墓碑本体超期清理后回来也不会复活。
  const tombstones = cleanTombstones(
    [...(Array.isArray(a?.tombstones) ? a.tombstones : []),
     ...(Array.isArray(b?.tombstones) ? b.tombstones : [])],
    at,
  );
  for (const entry of tombstones) {
    if (entry.kind === "card") {
      const card = cardById.get(entry.id);
      if (card && Math.max(card.updatedAt || 0, card.deletedAt || 0) <= entry.deletedAt) {
        cardById.delete(entry.id);
      }
    } else {
      const held = categoryById.get(entry.id);
      if (held && categoryEffectiveAt(held.cat) <= entry.deletedAt) {
        categoryById.delete(entry.id);
      }
    }
  }

  const pa = cleanSharedPrefs(a?.sharedPrefs, at);
  const pb = cleanSharedPrefs(b?.sharedPrefs, at);
  const sharedPrefs = !pa ? pb : !pb ? pa
    : (pb.localeUpdatedAt || 0) > (pa.localeUpdatedAt || 0) ? pb : pa;
  const categories = breakCategoryCycles(
    [...categoryById.values()].map((e) => e.cat).sort(byOrderThenId),
  );
  return {
    schemaVersion: SYNC_SCHEMA_VERSION,
    exportedAt: Math.max(aExportedAt, bExportedAt),
    deviceId: typeof a?.deviceId === "string" ? a.deviceId : "",
    categories,
    cards: [...cardById.values()].sort(byOrderThenId),
    ...(sharedPrefs ? { sharedPrefs } : {}),
    ...(tombstones.length ? { tombstones } : {}),
  };
}

// ---------- 应用到本地 state ----------

/**
 * 把快照合并进 state（先 extract 本地再 merge 再写回 cards/categories）。
 * - 本地较新的卡不被旧快照覆盖，墓碑不被复活（合并规则保证）。
 * - 保留 state.links / dismissedPresetIds / dismissedPresetCats / revision 不动
 *   （revision 由调用方 save 时处理）；本地收藏夹分类保留、不被覆盖。
 * - 本地卡的 usageCount/lastUsedAt 原样保留；远端新卡 usageCount=0。
 * - syncDeviceId 不写回 state（只存在于快照里）。
 * 返回 changed = 卡片变化数，categoriesChanged = 分类变化数，
 * metaChanged = 墓碑账本/baseHash 等元数据变化（任一为真调用方都应落盘）。
 * 快照非法时不改动 state，返回全零。
 */
export function applySyncSnapshot(
  state: State, snap: SyncSnapshot, now: number = Date.now(),
): { changed: number; categoriesChanged: number; metaChanged: boolean } {
  const at = isFiniteNumber(now) ? now : Date.now();
  const clean = validateSyncSnapshot(snap, at);
  if (!clean || !isRecord(state)) return { changed: 0, categoriesChanged: 0, metaChanged: false };

  const local = extractSyncSnapshot(state, clean.deviceId, clean.exportedAt);
  const merged = mergeSyncSnapshots(local, clean, at);

  const beforeById = new Map<string, any>();
  for (const raw of Array.isArray(state.cards) ? state.cards : []) {
    const card = cleanCard(raw, false, at);
    if (card && !beforeById.has(card.id)) beforeById.set(card.id, card);
  }
  const localCardById = new Map<string, any>();
  for (const raw of Array.isArray(state.cards) ? state.cards : []) {
    if (isRecord(raw) && typeof raw.id === "string" && !localCardById.has(raw.id)) {
      localCardById.set(raw.id, raw);
    }
  }

  // 分类先分存活/墓碑：墓碑进 deletedCategories 不进导航；父级悬空上提顶级
  const aliveCategories = merged.categories.filter((c) => !isFiniteNumber(c.deletedAt));
  const tombstoneCategories = merged.categories.filter((c) => isFiniteNumber(c.deletedAt));
  const aliveIds = new Set(aliveCategories.map((c) => c.id));
  const bookmarkIds = new Set(
    (Array.isArray(state.categories) ? state.categories : [])
      .filter((c: any) => c?.kind === "bookmark-folder")
      .map((c: any) => c.id),
  );
  let categoriesChanged = 0;
  for (const cat of aliveCategories) {
    if (cat.parentId && !aliveIds.has(cat.parentId)) {
      delete cat.parentId;
      cat.updatedAt = Math.max(categoryEffectiveAt(cat), at);
    }
  }
  // 「新导入」兜底分类必须存在，孤儿卡才有家可归
  if (!aliveIds.has("cat_import")) {
    aliveCategories.push({
      id: "cat_import", name: "新导入", nameEn: "New Imports",
      builtin: "import", order: 999900, updatedAt: at,
    });
    aliveIds.add("cat_import");
  }

  let changed = 0;
  let metaChanged = false;
  const mergedCardById = new Map<string, any>();
  for (const card of merged.cards) {
    const { syncDeviceId: _dropped, ...content } = card;
    // 孤儿卡（分类被删/不存在）归「新导入」并 bump，避免每轮同步反复改
    if (!isFiniteNumber(content.deletedAt)
      && !aliveIds.has(content.categoryId) && !bookmarkIds.has(content.categoryId)) {
      content.categoryId = "cat_import";
      content.updatedAt = Math.max(content.updatedAt || 0, at);
    }
    // 同步达成一致：共同祖先推进到当前内容，后续双端同改才检测得出来
    const nextBaseHash = cardContentHash(content);
    if (content.baseHash !== nextBaseHash) metaChanged = true;
    content.baseHash = nextBaseHash;
    const localRaw = localCardById.get(card.id);
    const next: any = {
      ...content,
      usageCount: isFiniteNumber(localRaw?.usageCount) ? localRaw.usageCount : 0,
    };
    if (isFiniteNumber(localRaw?.lastUsedAt)) next.lastUsedAt = localRaw.lastUsedAt;
    mergedCardById.set(card.id, next);

    const before = beforeById.get(card.id);
    if (!before) {
      changed += 1;
    } else {
      const { syncDeviceId: _bd, baseHash: _bb, ...beforeContent } = before;
      const { baseHash: _nb, ...nextContent } = content;
      if (stableStringify(beforeContent) !== stableStringify(nextContent)) changed += 1;
    }
  }
  // 本地卡被账本压掉（远端早已删除并清理）也算变化
  for (const id of beforeById.keys()) {
    if (!mergedCardById.has(id)) changed += 1;
  }

  // 卡片数组：保持本地原有顺序，远端新卡按合并顺序追加，避免列表无故跳动
  const nextCards: any[] = [];
  const placed = new Set<string>();
  for (const raw of Array.isArray(state.cards) ? state.cards : []) {
    if (isRecord(raw) && mergedCardById.has(raw.id) && !placed.has(raw.id)) {
      nextCards.push(mergedCardById.get(raw.id));
      placed.add(raw.id);
    }
  }
  for (const card of merged.cards) {
    if (!placed.has(card.id)) {
      nextCards.push(mergedCardById.get(card.id));
      placed.add(card.id);
    }
  }

  // 分类数组：本地顺序为准（收藏夹分类原样保留），合并新增的分类追加在后；
  // 被墓碑删除的分类从导航移除（墓碑另存 deletedCategories）
  const mergedAliveById = new Map(aliveCategories.map((c) => [c.id, c]));
  const beforeCategories = new Map<string, string>();
  for (const raw of Array.isArray(state.categories) ? state.categories : []) {
    if (isRecord(raw) && typeof raw.id === "string" && raw.kind !== "bookmark-folder") {
      const cleanCat = cleanCategory(raw, false, at);
      if (cleanCat) {
        const { syncDeviceId: _d, ...rest } = cleanCat;
        beforeCategories.set(raw.id, stableStringify(rest));
      }
    }
  }
  const nextCategories: any[] = [];
  const placedCategories = new Set<string>();
  for (const raw of Array.isArray(state.categories) ? state.categories : []) {
    if (!isRecord(raw) || typeof raw.id !== "string" || placedCategories.has(raw.id)) continue;
    if (raw.kind === "bookmark-folder") {
      nextCategories.push(raw); // 收藏夹不同步，本地原样保留
    } else if (mergedAliveById.has(raw.id)) {
      const { syncDeviceId: _d, ...rest } = mergedAliveById.get(raw.id);
      nextCategories.push(rest);
    } else {
      continue;
    }
    placedCategories.add(raw.id);
  }
  for (const cat of aliveCategories) {
    if (!placedCategories.has(cat.id)) {
      const { syncDeviceId: _d, ...rest } = cat;
      nextCategories.push(rest);
      placedCategories.add(cat.id);
    }
  }
  const afterCategories = new Map<string, string>();
  for (const cat of nextCategories) {
    if (cat.kind !== "bookmark-folder") afterCategories.set(cat.id, stableStringify(cat));
  }
  for (const id of new Set([...beforeCategories.keys(), ...afterCategories.keys()])) {
    if (beforeCategories.get(id) !== afterCategories.get(id)) categoriesChanged += 1;
  }

  const nextTombstones = tombstoneCategories.map((c) => {
    const { syncDeviceId: _d, ...rest } = c;
    return rest;
  });
  const beforeTombstoneKey = stableStringify(
    cleanTombstones((state as any).tombstoneLedger, at),
  ) + stableStringify(
    (Array.isArray(state.deletedCategories) ? state.deletedCategories : [])
      .map((c: any) => cleanCategory(c, false, at)).filter(Boolean)
      .map((c: any) => { const { syncDeviceId: _d, ...rest } = c; return rest; })
      .sort((x: any, y: any) => (x.id < y.id ? -1 : 1)),
  );
  const afterTombstoneKey = stableStringify(merged.tombstones || [])
    + stableStringify([...nextTombstones].sort((x, y) => (x.id < y.id ? -1 : 1)));
  if (beforeTombstoneKey !== afterTombstoneKey) metaChanged = true;

  state.cards = nextCards;
  state.categories = nextCategories;
  state.deletedCategories = nextTombstones;
  state.tombstoneLedger = merged.tombstones || [];
  // 语言：远端较新才覆盖本地 ui.locale（本地无 ui 时挂一个最小 ui 供调用方读）
  const remoteLocale = merged.sharedPrefs;
  if (remoteLocale?.locale) {
    const ui: any = isRecord((state as any).ui) ? (state as any).ui : ((state as any).ui = {});
    if ((remoteLocale.localeUpdatedAt || 0) >= (ui.localeUpdatedAt || 0) && ui.locale !== remoteLocale.locale) {
      ui.locale = remoteLocale.locale;
      ui.localeUpdatedAt = remoteLocale.localeUpdatedAt || 0;
      changed += 1;
    }
  }
  return { changed, categoriesChanged, metaChanged };
}

// ---------- 失败原因（分阶段中文说明，不要只报「失败」） ----------

/**
 * 按同步阶段给出中文失败原因。code 可为 HTTP 状态码或内部错误码字符串
 * （如 "network"、"invalid-remote"、"invalid-local"）。
 */
export function syncFailureMessage(stage: SyncStage, code?: number | string): string {
  // code 为内部错误码字符串（CONNECTION_REFUSED / BAD_PAIR_CODE / HTTP_500 等）或 HTTP 状态码。
  // v3.5.1 起按真实原因分类，不再一律报「连不上、确认 DSH 已打开」误导排查。
  const httpMatch = typeof code === "string" ? /^HTTP_(\d{3})$/.exec(code) : null;
  const status = typeof code === "number" ? code : httpMatch ? Number(httpMatch[1]) : undefined;
  const suffix = status !== undefined ? `（HTTP ${status}）` : "";

  if (code === "BAD_ADDRESS") {
    return "DSH 地址格式不正确：请填本机地址，如 http://127.0.0.1:3080（只支持本机 loopback 地址），本地卡片未受影响。";
  }
  if (code === "CONNECTION_REFUSED") {
    return "连接被拒绝：目标地址没有服务在监听——DSH 可能未打开，或地址端口与 DSH 实际端口不一致。请核对 DSH 地址栏的端口后重试，本地卡片未受影响。";
  }
  if (code === "PREFLIGHT_FAILED" || code === "CORS_BLOCKED") {
    return "浏览器预检（CORS）被拦截：请求没被 DSH 接受，与配对码、DSH 是否打开无关。请把扩展更新到最新版后重试（新版同步经扩展后台发送）；仍失败请复制同步诊断反馈。";
  }
  if (code === "FORBIDDEN_ORIGIN") {
    return "DSH 拒绝了请求来源（Origin 不在扩展白名单）：请把扩展更新到最新版后重试；仍失败请复制同步诊断反馈，本地卡片未受影响。";
  }
  if (code === "BACKGROUND_UNAVAILABLE") {
    return "扩展后台未响应：请在浏览器扩展管理页重新加载 PromptBox 扩展后重试，本地卡片未受影响。";
  }
  if (code === "PAIR_RATE_LIMITED") {
    return "配对尝试太频繁：配对码已因多次输错作废，请在 DSH 重新生成配对码，稍等片刻再配对。";
  }
  if (code === "TOKEN_EXPIRED") {
    return "配对令牌已过期：请在 DSH 重新生成配对码、完成配对后再同步。";
  }
  if (code === "BAD_PAIR_CODE") {
    return "配对码错误或已过期：请在 DSH 设置里重新生成配对码（5 分钟内有效），再填到扩展里配对。";
  }
  if (code === "BAD_TOKEN") {
    return "配对令牌已失效：可能已重新配对或被重置，请在 DSH 重新生成配对码、完成配对后再同步。";
  }
  if (code === "ROUTE_NOT_REGISTERED" || status === 405) {
    return "DSH 本地同步路由未注册：请重启 DSH 后重试（与 GitHub、Token、邮箱配置无关），本地卡片未受影响。";
  }
  if (code === "NOT_PAIRED") {
    return "尚未与 DSH 配对：请先在 DSH 里生成配对码，并在扩展设置里完成配对后再同步。";
  }
  if (code === "GITHUB_NOT_CONFIGURED") {
    return "GitHub 备份未配置完整：请填写 owner、repo 与 Token 后再同步。";
  }
  if (code === "UNAUTHORIZED") {
    return "认证失败：配对令牌无效或已被重置，请重新配对后再同步。";
  }
  if (code === "BAD_SNAPSHOT") {
    return "拉取远端卡片失败：对方返回的同步数据无效，为防覆盖已中止同步，本地卡片未受影响。";
  }
  if (code === "LOCAL_SAVE_FAILED") {
    return "合并完成但本地保存失败：可能是浏览器存储空间不足，合并结果仅在内存中，请清理空间后重新同步。";
  }

  if (status === 401) {
    return `GitHub 认证失败${suffix}：Token 无效或已过期，请在设置里重新填写 Token 后再同步。`;
  }
  if (status === 403) {
    return `GitHub 拒绝访问${suffix}：Token 权限不足（需要目标仓库的 Contents 读写权限），或触发了 GitHub 限流，请检查 Token 权限后稍后再试。`;
  }

  switch (stage) {
    case "connect":
      return code === "network"
        ? "连接 GitHub 失败：网络不通或请求超时，请检查网络（或代理）后重试。"
        : `连接 GitHub 失败${suffix}：无法连上 GitHub 服务，请检查网络后重试。`;
    case "auth":
      return `GitHub 认证失败${suffix}：请检查仓库名与 Token 是否填写正确、Token 是否有该仓库的读写权限。`;
    case "pull":
      if (code === "invalid-remote") {
        return "拉取远端卡片失败：远端同步文件不是有效的 PromptBox 数据（可能被手动改坏或版本不兼容），为防覆盖已中止同步，请先检查仓库里的同步文件。";
      }
      if (code === "remote-too-large") {
        return "拉取远端卡片失败：远端同步文件过大（超过 GitHub 接口可读取的上限），为防覆盖已中止同步。卡片库可能过大，请先在本地导出备份，再考虑清理最近删除后重试。";
      }
      if (code === "network") {
        return "拉取远端卡片失败：网络不通或请求超时，本地卡片未受影响，请检查网络后重试。";
      }
      if (status === 404) {
        return `拉取远端卡片失败${suffix}：找不到目标仓库或分支，请核对 owner、repo 与 branch 是否填写正确。`;
      }
      return `拉取远端卡片失败${suffix}：GitHub 返回异常，本地卡片未受影响，请稍后重试。`;
    case "merge":
      if (code === "invalid-local") {
        return "合并卡片失败：本地同步数据不完整，已中止同步以防覆盖远端，请重启应用后重试。";
      }
      return `合并卡片失败${suffix}：本地与远端数据合并时出错，已中止同步，本地与远端卡片均未改动。`;
    case "push":
      if (code === "remote-too-large") {
        return "推送合并结果失败：同步文件过大（超过 GitHub 接口上限），合并结果尚未上传。请先导出备份，再清理最近删除/大卡片后重试。";
      }
      if (status === 409 || status === 422) {
        return `推送合并结果失败${suffix}：远端文件刚被其他设备更新（版本冲突），请重新同步一次即可自动合并。`;
      }
      if (status === 404) {
        return `推送合并结果失败${suffix}：找不到目标仓库或分支，请核对 owner、repo 与 branch，且 Token 需有该仓库的写权限。`;
      }
      if (code === "network") {
        return "推送合并结果失败：网络不通或请求超时，合并结果尚未上传，请检查网络后重新同步。";
      }
      return `推送合并结果失败${suffix}：GitHub 未接受本次推送，本地卡片未受影响，请稍后重试。`;
    case "done":
      return "同步已完成。";
    default:
      return `同步失败${suffix}：未知阶段错误，请稍后重试。`;
  }
}
