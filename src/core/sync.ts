// sync.ts — 卡片同步 core 层（卡片全同步；设置只同步少数通用项：语言、分类顺序）
//
// 设计约定：
// - 只同步卡片内容（正文/标题/分类标签/收藏/变量定义 manualVars）与普通分类；
//   不同步设置、usageCount/lastUsedAt、收藏夹（kind=bookmark-folder 分类与 links）。
// - 冲突谁新听谁（updatedAt 大者胜）；删除靠 deletedAt 墓碑防复活，墓碑随快照保留。
// - Token 绝不进同步数据：extract/validate/merge 全部走字段白名单，未知字段一律剔除。
import type { State } from "./types.ts";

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
}

function cleanSharedPrefs(raw: any): SyncSnapshot["sharedPrefs"] {
  if (!isRecord(raw)) return undefined;
  const out: NonNullable<SyncSnapshot["sharedPrefs"]> = {};
  if (raw.locale === "zh" || raw.locale === "en") out.locale = raw.locale;
  if (isFiniteNumber(raw.localeUpdatedAt)) out.localeUpdatedAt = raw.localeUpdatedAt;
  return out.locale ? out : undefined;
}

export type SyncStage = "connect" | "auth" | "pull" | "merge" | "push" | "done";

// ---------- 白名单字段 ----------
const CARD_STRING_FIELDS = [
  "id", "presetId", "presetHash", "title", "titleEn", "prompt", "promptEn",
  "categoryId", "sourceCardId", "syncDeviceId",
];
const CARD_NUMBER_FIELDS = ["presetVersion", "order", "createdAt", "updatedAt", "deletedAt"];
const CARD_BOOLEAN_FIELDS = ["userModified", "pinned", "manualVars"];
const CARD_STRING_ARRAY_FIELDS = ["tags", "badges", "badgesEn", "tagsEn"];
// 缺省时补默认值的必填字段（其余字段缺省即不出现）
const CARD_DEFAULTS: Record<string, any> = {
  title: "", prompt: "", categoryId: "", tags: [], badges: [],
  order: 0, createdAt: 0, updatedAt: 0,
};

const CATEGORY_STRING_FIELDS = ["id", "name", "nameEn", "parentId", "url"];
const BUILTIN_TABS = ["quick", "all", "import", "primary"];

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
function cleanCard(raw: any, strict: boolean): any | null {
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
    if (isFiniteNumber(v)) out[field] = v;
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
function cleanCategory(raw: any, strict: boolean): any | null {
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
  if (raw.builtin !== undefined) {
    if (BUILTIN_TABS.includes(raw.builtin)) out.builtin = raw.builtin;
    else if (strict) return null;
  }
  if (raw.order !== undefined) {
    if (isFiniteNumber(raw.order)) out.order = raw.order;
    else if (strict) return null;
  }
  if (raw.pinned !== undefined) {
    if (typeof raw.pinned === "boolean") out.pinned = raw.pinned;
    else if (strict) return null;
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
  const safeState: any = isRecord(state) ? state : {};
  const categories = (Array.isArray(safeState.categories) ? safeState.categories : [])
    .map((c: any) => cleanCategory(c, false))
    .filter(Boolean);
  const cards = (Array.isArray(safeState.cards) ? safeState.cards : [])
    .map((c: any) => cleanCard(c, false))
    .filter(Boolean)
    .map((c: any) => ({ ...c, syncDeviceId: String(deviceId ?? "") }));
  const ui = isRecord(safeState.ui) ? safeState.ui : {};
  const sharedPrefs = cleanSharedPrefs({
    locale: ui.locale,
    localeUpdatedAt: ui.localeUpdatedAt,
  });
  return {
    schemaVersion: SYNC_SCHEMA_VERSION,
    exportedAt: isFiniteNumber(now) ? now : Date.now(),
    deviceId: String(deviceId ?? ""),
    categories,
    cards,
    ...(sharedPrefs ? { sharedPrefs } : {}),
  };
}

/**
 * 结构校验 + 白名单清洗外部快照（如远端文件）。顶层结构非法、schemaVersion 不支持、
 * 任一卡片/分类字段类型错误时返回 null（调用方应中止同步，绝不拿残缺数据覆盖远端）；
 * 未知字段（含 token/githubToken/usageCount）一律剔除。收藏夹分类直接丢弃。
 */
export function validateSyncSnapshot(x: any): SyncSnapshot | null {
  if (!isRecord(x)) return null;
  if (x.schemaVersion !== SYNC_SCHEMA_VERSION) return null;
  if (!isFiniteNumber(x.exportedAt) || x.exportedAt < 0) return null;
  if (typeof x.deviceId !== "string") return null;
  if (!Array.isArray(x.categories) || !Array.isArray(x.cards)) return null;

  const categories: any[] = [];
  for (const raw of x.categories) {
    if (isRecord(raw) && raw.kind === "bookmark-folder") continue; // 收藏夹不同步，静默丢弃
    const cat = cleanCategory(raw, true);
    if (!cat) return null;
    categories.push(cat);
  }
  const cards: any[] = [];
  for (const raw of x.cards) {
    const card = cleanCard(raw, true);
    if (!card) return null;
    cards.push(card);
  }
  return {
    schemaVersion: SYNC_SCHEMA_VERSION,
    exportedAt: x.exportedAt,
    deviceId: x.deviceId,
    categories: dedupeCategories(categories, x.exportedAt, x.exportedAt),
    cards: dedupeCards(cards),
    ...(cleanSharedPrefs(x.sharedPrefs) ? { sharedPrefs: cleanSharedPrefs(x.sharedPrefs) } : {}),
  };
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

/** 分类冲突：exportedAt 较新快照的那条胜；相等时按内容字典序，保证确定性。 */
function pickCategoryWinner(
  a: any, aExportedAt: number, b: any, bExportedAt: number,
): any {
  if (aExportedAt !== bExportedAt) return aExportedAt > bExportedAt ? a : b;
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
 * 合并两份快照：卡片按 id 合并（谁新听谁、墓碑优先），分类按 id 并集
 * （冲突取 exportedAt 较新快照的那条）。结果 exportedAt=max，deviceId 取 a.deviceId。
 * 输入即使带未知字段也会被白名单清洗，合并结果永不含 Token 等非同步字段。
 */
export function mergeSyncSnapshots(a: SyncSnapshot, b: SyncSnapshot): SyncSnapshot {
  const aExportedAt = isFiniteNumber(a?.exportedAt) ? a.exportedAt : 0;
  const bExportedAt = isFiniteNumber(b?.exportedAt) ? b.exportedAt : 0;

  const cardById = new Map<string, any>();
  for (const raw of [...(Array.isArray(a?.cards) ? a.cards : []), ...(Array.isArray(b?.cards) ? b.cards : [])]) {
    const card = cleanCard(raw, false);
    if (!card) continue;
    const prev = cardById.get(card.id);
    cardById.set(card.id, prev ? pickCardWinner(prev, card) : card);
  }

  const categoryById = new Map<string, { cat: any; exportedAt: number }>();
  const addCategories = (list: any, exportedAt: number) => {
    for (const raw of Array.isArray(list) ? list : []) {
      const cat = cleanCategory(raw, false);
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

  const pa = cleanSharedPrefs(a?.sharedPrefs);
  const pb = cleanSharedPrefs(b?.sharedPrefs);
  const sharedPrefs = !pa ? pb : !pb ? pa
    : (pb.localeUpdatedAt || 0) > (pa.localeUpdatedAt || 0) ? pb : pa;
  return {
    schemaVersion: SYNC_SCHEMA_VERSION,
    exportedAt: Math.max(aExportedAt, bExportedAt),
    deviceId: typeof a?.deviceId === "string" ? a.deviceId : "",
    categories: [...categoryById.values()].map((e) => e.cat).sort(byOrderThenId),
    cards: [...cardById.values()].sort(byOrderThenId),
    ...(sharedPrefs ? { sharedPrefs } : {}),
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
 * 返回 changed = 与原 state 不同的卡片数（新增 + 内容变化，分类变化不计）。
 * 快照非法时不改动 state，返回 { changed: 0 }。
 */
export function applySyncSnapshot(state: State, snap: SyncSnapshot): { changed: number } {
  const clean = validateSyncSnapshot(snap);
  if (!clean || !isRecord(state)) return { changed: 0 };

  const local = extractSyncSnapshot(state, clean.deviceId, clean.exportedAt);
  const merged = mergeSyncSnapshots(local, clean);

  const beforeById = new Map<string, any>();
  for (const raw of Array.isArray(state.cards) ? state.cards : []) {
    const card = cleanCard(raw, false);
    if (card && !beforeById.has(card.id)) beforeById.set(card.id, card);
  }
  const localCardById = new Map<string, any>();
  for (const raw of Array.isArray(state.cards) ? state.cards : []) {
    if (isRecord(raw) && typeof raw.id === "string" && !localCardById.has(raw.id)) {
      localCardById.set(raw.id, raw);
    }
  }

  let changed = 0;
  const mergedCardById = new Map<string, any>();
  for (const card of merged.cards) {
    const { syncDeviceId: _dropped, ...content } = card;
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
      const { syncDeviceId: _beforeDevice, ...beforeContent } = before;
      if (stableStringify(beforeContent) !== stableStringify(content)) changed += 1;
    }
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

  // 分类数组：本地顺序为准（收藏夹分类原样保留），合并新增的分类追加在后
  const mergedCategoryById = new Map(merged.categories.map((c) => [c.id, c]));
  const nextCategories: any[] = [];
  const placedCategories = new Set<string>();
  for (const raw of Array.isArray(state.categories) ? state.categories : []) {
    if (!isRecord(raw) || typeof raw.id !== "string" || placedCategories.has(raw.id)) continue;
    if (raw.kind === "bookmark-folder") {
      nextCategories.push(raw); // 收藏夹不同步，本地原样保留
    } else if (mergedCategoryById.has(raw.id)) {
      nextCategories.push(mergedCategoryById.get(raw.id));
    } else {
      continue;
    }
    placedCategories.add(raw.id);
  }
  for (const cat of merged.categories) {
    if (!placedCategories.has(cat.id)) {
      nextCategories.push(cat);
      placedCategories.add(cat.id);
    }
  }

  state.cards = nextCards;
  state.categories = nextCategories;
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
  return { changed };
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
