// transfer.ts — 导入/导出（规格 3.7、3.10 安全）
import type { Card, Category, State } from "./types.ts";
import { normalizeCategoryUrl } from "./categories.ts";

// escapeHtml（3.10 强制）
export function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// JSON 导入安全过滤（3.10）：剔除 __proto__/constructor/prototype
export function sanitizeJson(obj) {
  if (Array.isArray(obj)) return obj.map(sanitizeJson);
  if (obj && typeof obj === "object") {
    const out = Object.create(null);
    for (const [k, v] of Object.entries(obj)) {
      if (["__proto__", "constructor", "prototype"].includes(k)) continue;
      out[k] = sanitizeJson(v);
    }
    return out;
  }
  return obj;
}
// 元数据编码：转义会破坏注释结构的字符（--> 与 */）
// 序列化必须容错：异常卡片字段（循环引用/BigInt/函数）不得让整份导出抛 TypeError
export function safeJsonStringify(value, space?: number): string {
  const seen = new WeakSet();
  const text = JSON.stringify(value, (_key, val) => {
    if (typeof val === "bigint") return String(val);
    if (typeof val === "function" || typeof val === "symbol") return undefined;
    if (val && typeof val === "object") {
      if (seen.has(val)) return undefined; // 循环引用：丢弃该分支，不拖垮整份导出
      seen.add(val);
    }
    return val;
  }, space);
  return text ?? "null";
}

export function encodeMeta(obj) {
  return safeJsonStringify(obj).replace(/-->/g, "_ARROW_").replace(/\*\//g, "_STAR_SLASH_");
}

// ---------- 异常数据归一化（导出永不因单张坏卡抛错） ----------
// 历史/导入数据可能出现正文缺失、字段类型异常、空卡、循环引用等；
// 导出层统一归一化为安全类型，单张坏卡降级为可读文本，其余卡片不受影响。
export function safeText(value: any): string {
  if (typeof value === "string") return value;
  if (value == null) return "";
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
  if (typeof value === "object") {
    // 形如 { text: "..." } / { content: "..." } 的正文对象优先取文本字段
    const inner = value.text ?? value.content ?? value.prompt;
    if (typeof inner === "string") return inner;
    try { return safeJsonStringify(value); } catch { return ""; }
  }
  return "";
}

export function safeTextArray(value: any): string[] {
  if (Array.isArray(value)) return value.map(safeText).filter(Boolean);
  const single = safeText(value).trim();
  return single ? [single] : [];
}

function safeNumber(value: any): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function isRecord(value: any): boolean {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** 深拷贝为 JSON 安全值：去循环引用、BigInt 转字符串、危险键剔除，永不抛错 */
export function safeJsonValue(value: any, seen = new WeakSet()): any {
  if (value == null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "bigint") return String(value);
  if (typeof value !== "object") return undefined; // function/symbol/undefined
  if (value instanceof Date) return value.toISOString();
  if (seen.has(value)) return undefined;
  seen.add(value);
  try {
    if (Array.isArray(value)) return value.map((item) => safeJsonValue(item, seen) ?? null);
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      if (["__proto__", "constructor", "prototype"].includes(k)) continue;
      const clean = safeJsonValue(v, seen);
      if (clean !== undefined) out[k] = clean;
    }
    return out;
  } finally {
    seen.delete(value);
  }
}

/** 导出用分类归一化：非对象/无 id 的分类丢弃，字段统一安全类型 */
function normalizeExportCategory(raw: any): any | null {
  if (!isRecord(raw) || raw.id == null || String(raw.id) === "") return null;
  const cat = safeJsonValue(raw) || {};
  cat.id = String(raw.id);
  cat.name = safeText(raw.name);
  if (raw.nameEn != null) cat.nameEn = safeText(raw.nameEn); else delete cat.nameEn;
  cat.order = safeNumber(raw.order);
  // v3.2：层级/链接/收藏夹文件夹标记；非法链接不进导出文件
  if (raw.parentId != null && String(raw.parentId)) cat.parentId = String(raw.parentId);
  else delete cat.parentId;
  const url = raw.url != null ? normalizeCategoryUrl(raw.url) : null;
  if (url) cat.url = url; else delete cat.url;
  if (raw.kind === "bookmark-folder") cat.kind = "bookmark-folder";
  else delete cat.kind;
  delete cat.syncDeviceId;
  return cat;
}

/** 导出用卡片归一化：保留未知字段（JSON 安全化），已知字段统一安全类型 */
function normalizeExportCard(raw: any): any | null {
  if (!isRecord(raw)) return null;
  const card = safeJsonValue(raw) || {};
  card.id = raw.id == null ? "" : String(raw.id);
  card.title = safeText(raw.title);
  card.prompt = safeText(raw.prompt ?? raw.content);
  card.categoryId = raw.categoryId == null ? "" : String(raw.categoryId);
  card.tags = safeTextArray(raw.tags);
  card.badges = safeTextArray(raw.badges);
  if (raw.titleEn != null) card.titleEn = safeText(raw.titleEn); else delete card.titleEn;
  if (raw.promptEn != null) card.promptEn = safeText(raw.promptEn); else delete card.promptEn;
  if (raw.badgesEn != null) card.badgesEn = safeTextArray(raw.badgesEn); else delete card.badgesEn;
  if (raw.tagsEn != null) card.tagsEn = safeTextArray(raw.tagsEn); else delete card.tagsEn;
  if (raw.presetId != null) card.presetId = String(raw.presetId); else delete card.presetId;
  card.order = safeNumber(raw.order);
  card.createdAt = safeNumber(raw.createdAt);
  card.updatedAt = safeNumber(raw.updatedAt);
  if (typeof raw.manualVars === "boolean") card.manualVars = raw.manualVars;
  else delete card.manualVars;
  // baseHash 是同步内部共同祖先，不进导出文件；冲突标记保留回环
  delete card.baseHash;
  delete card.syncDeviceId;
  if (typeof raw.conflictOf === "string") card.conflictOf = raw.conflictOf;
  else delete card.conflictOf;
  if (Number.isFinite(raw.conflictAt)) card.conflictAt = raw.conflictAt;
  else delete card.conflictAt;
  return card;
}

function exportCategories(state: any): any[] {
  const list = Array.isArray(state?.categories) ? state.categories : [];
  return list.map(normalizeExportCategory).filter(Boolean);
}

function exportCards(state: any): any[] {
  const list = Array.isArray(state?.cards) ? state.cards : [];
  return list.map(normalizeExportCard).filter(Boolean);
}

/** 导出用链接项归一化：非法网址丢弃、按网址去重 */
function exportLinks(state: any): any[] {
  const list = Array.isArray(state?.links) ? state.links : [];
  const seen = new Set<string>();
  const out: any[] = [];
  for (const raw of list) {
    if (!isRecord(raw)) continue;
    const url = normalizeCategoryUrl(raw.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push({
      id: raw.id == null ? "" : String(raw.id),
      title: safeText(raw.title) || url,
      url,
      folderId: raw.folderId == null ? null : String(raw.folderId),
      order: safeNumber(raw.order),
      createdAt: safeNumber(raw.createdAt),
      ...(raw.source === "bookmark" ? { source: "bookmark" } : {}),
    });
  }
  return out;
}

// 元数据解码：还原转义并解析 JSON；解析失败返回 null（触发宽松兜底）
export function decodeMeta(text) {
  try {
    const raw = text.replace(/_ARROW_/g, "-->").replace(/_STAR_SLASH_/g, "*/");
    const obj = JSON.parse(raw);
    return obj && typeof obj === "object" ? obj : null;
  } catch {
    return null;
  }
}

// 徽标颜色：只接受 #rrggbb，导入时不必信任外部文件
export function sanitizeTagColors(raw) {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v !== "string" || !/^#[0-9a-fA-F]{6}$/.test(v)) continue;
    const key = String(k).trim().slice(0, 40);
    if (key && !["__proto__", "constructor", "prototype"].includes(key)) out[key] = v.toLowerCase();
  }
  return out;
}

// ---------- Markdown 导出（3.7） ----------
export function exportMarkdown(state, now = Date.now()) {
  const safeState = isRecord(state) ? state : {};
  const tagColors = sanitizeTagColors(safeState.ui && safeState.ui.tagColors);
  const meta: any = { version: 1, exportedAt: new Date(now).toISOString(), locale: "zh" };
  if (Object.keys(tagColors).length) meta.tagColors = tagColors;
  // v3.2：分类层级/链接与收藏夹链接项进文件头元数据，Markdown 回环不丢
  const allCategories = exportCategories(safeState);
  const allLinks = exportLinks(safeState);
  if (allCategories.some((c) => c.parentId || c.url || c.kind)) meta.categories = allCategories;
  if (allLinks.length) meta.links = allLinks;
  const metaComment = "{/* promptbox:meta " + encodeMeta(meta) + " */}";
  const lines = ["# PromptBox Export", metaComment, ""];
  const allCards = exportCards(safeState);
  // 只跳过虚拟 Tab「全部」；快捷区必须导出，否则收藏卡在导出→导入回环里丢失
  const catPath = (cat: any): string => {
    const names = [cat.name];
    let cur = cat;
    const seen = new Set([cat.id]);
    while (cur.parentId && !seen.has(cur.parentId)) {
      const parent = allCategories.find((c) => c.id === cur.parentId);
      if (!parent) break;
      names.unshift(parent.name);
      seen.add(parent.id);
      cur = parent;
    }
    return names.join(" / ");
  };
  // 孤儿卡（categoryId 指向不存在/虚拟「全部」/收藏夹分类）归「新导入」导出，绝不静默丢
  const exportableCatIds = new Set(
    allCategories.filter((c) => c.builtin !== "all" && c.kind !== "bookmark-folder").map((c) => c.id),
  );
  const orphanCards = allCards
    .filter((c) => !c.deletedAt && !exportableCatIds.has(c.categoryId))
    .sort((a, b) => a.order - b.order);
  const exportCats = allCategories
    .filter((c) => c.builtin !== "all" && c.kind !== "bookmark-folder")
    .sort((a, b) => a.order - b.order);
  if (orphanCards.length && !exportCats.some((c) => c.id === "cat_import")) {
    exportCats.push({ id: "cat_import", name: "新导入", builtin: "import", order: 999900 });
  }
  for (const cat of exportCats) {
    const own = allCards.filter((c) => c.categoryId === cat.id && !c.deletedAt);
    const cards = [...new Set(cat.id === "cat_import" ? [...own, ...orphanCards] : own)]
      .sort((a, b) => a.order - b.order);
    if (!cards.length && !cat.url) continue;
    lines.push("## 分类：" + catPath(cat));
    if (cat.url) lines.push("**链接**：" + cat.url, "");
    for (const c of cards) {
      try {
        const md: any = { id: c.id, presetId: c.presetId, titleEn: c.titleEn, promptEn: c.promptEn, tags: c.tags, badges: c.badges, badgesEn: c.badgesEn, tagsEn: c.tagsEn, order: c.order, createdAt: c.createdAt, updatedAt: c.updatedAt };
        if (typeof c.manualVars === "boolean") md.manualVars = c.manualVars;
        if (typeof c.conflictOf === "string") md.conflictOf = c.conflictOf;
        if (Number.isFinite(c.conflictAt)) md.conflictAt = c.conflictAt;
        // 正文含「空行 / 行首 # / 行首 **」时，纯文本格式无法与卡片结构区分（会被当成空行分隔符、
        // 分类或标题）。此时把正文同时写进元数据（解析以元数据为准），并加一行结束标记，
        // 让正文仍保持可读。常规正文不重复写，避免备份体积翻倍。
        const ambiguous = c.prompt.split("\n").some((line) => !line.trim() || /^\*\*|^#/.test(line));
        if (ambiguous) md.prompt = c.prompt;
        lines.push("### " + c.title);
        lines.push("{/* promptbox:card " + encodeMeta(md) + " */}");
        lines.push("**输入**：【" + c.prompt + "】");
        if (ambiguous) lines.push("<!-- promptbox:end -->");
        lines.push("");
      } catch {
        // 单张坏卡降级为标题+正文纯文本，绝不拖垮整份导出
        lines.push("### " + safeText(c.title));
        lines.push("**输入**：【" + safeText(c.prompt) + "】");
        lines.push("");
      }
    }
  }
  if (allLinks.length) {
    lines.push("## 收藏夹", "");
    for (const link of allLinks) {
      const folder = link.folderId ? allCategories.find((c) => c.id === link.folderId) : null;
      const where = folder ? "（" + catPath(folder) + "）" : "";
      lines.push("- [" + link.title.replace(/[\[\]]/g, "") + "](" + link.url + ")" + where);
    }
    lines.push("");
  }
  return lines.join("\n");
}

export function mdFilename(now = Date.now()) {
  const d = new Date(now);
  const p = (n) => String(n).padStart(2, "0");
  return "promptbox-" + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + "-" + p(d.getHours()) + p(d.getMinutes()) + ".md";
}
// 从行尾剥掉闭合的】：取最后一个】前的内容（导出时定界】必在行尾）
function stripClosing(line) {
  const idx = line.lastIndexOf("】");
  return idx >= 0 ? line.slice(0, idx) : line;
}

// ---------- Markdown 解析（宽松，M3 增强：注释缺失兜底） ----------
export function parseMarkdown(text) {
  const errors: any[] = [];
  const cards: any[] = [];
  let tagColors: Record<string, string> = {};
  let categories: any[] = [];
  let links: any[] = [];
  let inBookmarks = false;
  const headingPaths: string[] = [];
  const headingUrls = new Map<string, string>();
  let cat: string | null = null;
  let cur: any = null;
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // 文件头元数据：带回徽标颜色，保证导出→导入后配色不丢
    if (!cur && line.includes("promptbox:meta")) {
      const m = line.match(/promptbox:meta\s+([\s\S]*?)\s*\*\//);
      const meta = m ? decodeMeta(m[1]) : null;
      if (meta) {
        tagColors = sanitizeTagColors(meta.tagColors);
        if (Array.isArray(meta.categories)) categories = meta.categories;
        if (Array.isArray(meta.links)) links = meta.links;
      }
      continue;
    }
    // 正文以元数据为准的卡片：整段正文原样跳过，直到结束标记（正文里可能含 ### / 空行 / ## 分类）
    if (cur && cur.promptFromMeta) {
      if (line.includes("promptbox:end")) cur.promptFromMeta = false;
      continue;
    }
    if (line.startsWith("## 收藏夹") && !(cur && cur.promptOpen)) { inBookmarks = true; cat = null; cur = null; continue; }
    if (inBookmarks) {
      const m = line.match(/^- \[(.*)\]\((https?:\/\/[^)\s]+)\)/);
      if (m && !links.some((l) => l.url === m[2])) {
        links.push({ title: m[1], url: m[2], folderId: null, source: "bookmark" });
      }
      if (line.startsWith("## 分类：")) inBookmarks = false;
      else continue;
    }
    if (line.startsWith("## 分类：") && !(cur && cur.promptOpen)) {
      cat = line.slice("## 分类：".length).trim();
      if (cat && !headingPaths.includes(cat)) headingPaths.push(cat);
      cur = null;
      continue;
    }
    if (!cur && cat && line.startsWith("**链接**：")) {
      const url = normalizeCategoryUrl(line.slice("**链接**：".length).trim());
      if (url) headingUrls.set(cat, url);
      continue;
    }
    if (line.startsWith("### ") && !(cur && cur.promptOpen)) {
      const title = line.slice(4).trim();
      cur = { title, categoryId: null, categoryName: cat, prompt: "", tags: [], badges: [], line };
      cur.categoryId = cat;
      cards.push(cur);
      continue;
    }
    // 元数据注释：还原 presetId/tags/badges/order/titleEn/promptEn（规格 3.7 回环）
    if (cur && line.includes("promptbox:card")) {
      const m = line.match(/promptbox:card\s+([\s\S]*?)\s*\*\//);
      const meta = m ? decodeMeta(m[1]) : null;
      if (meta) {
        cur.id = meta.id;
        cur.presetId = meta.presetId;
        cur.titleEn = meta.titleEn;
        cur.promptEn = meta.promptEn;
        cur.tags = Array.isArray(meta.tags) ? meta.tags : [];
        cur.badges = Array.isArray(meta.badges) ? meta.badges : [];
        cur.badgesEn = Array.isArray(meta.badgesEn) ? meta.badgesEn : undefined;
        cur.tagsEn = Array.isArray(meta.tagsEn) ? meta.tagsEn : undefined;
        cur.order = meta.order;
        cur.createdAt = meta.createdAt;
        cur.updatedAt = meta.updatedAt;
        if (typeof meta.manualVars === "boolean") cur.manualVars = meta.manualVars;
        if (typeof meta.conflictOf === "string") cur.conflictOf = meta.conflictOf;
        if (Number.isFinite(meta.conflictAt)) cur.conflictAt = meta.conflictAt;
        // 导出时遇到无法用纯文本表达的正文（空行/行首 #/**），会在元数据里带全量正文
        if (typeof meta.prompt === "string") { cur.prompt = meta.prompt; cur.promptFromMeta = true; }
      }
      continue;
    }
    if (cur && line.startsWith("**输入**：【")) {
      const rest = line.slice("**输入**：【".length);
      // 正文结尾判据：下一行为空（导出格式每张卡后必留空行）。
      // 只有最后一行才可能是正文结尾，用「最后一个 】」剥离，
      // 这样正文内部/行尾的 】 不会被误当成定界符（旧的深度计数会丢字）。
      if (cur.promptFromMeta) continue;
      if (!(lines[i + 1] || "").trim()) {
        cur.prompt = stripClosing(rest);
      } else {
        cur.prompt = rest;
        cur.promptOpen = true; // 跨行，继续累积
      }
      continue;
    }
    if (cur && cur.promptOpen && !cur.promptFromMeta && line !== "" && !/^\*\*|^#|^###/.test(line)) {
      if (!(lines[i + 1] || "").trim()) {
        cur.prompt += "\n" + stripClosing(line);
        cur.promptOpen = false;
      } else {
        cur.prompt += "\n" + line;
      }
    }
  }
  // 无元数据分类时，从「父 / 子」标题路径合成层级分类（手写 Markdown 也能导入多级+链接）
  if (!categories.length && headingPaths.length) {
    const byPath = new Map<string, any>();
    let seq = 0;
    for (const path of headingPaths) {
      const parts = path.split(" / ").map((x) => x.trim()).filter(Boolean);
      let parentId: string | undefined;
      for (let i = 0; i < parts.length; i++) {
        const key = parts.slice(0, i + 1).join(" / ");
        let entry = byPath.get(key);
        if (!entry) {
          entry = { id: "mdcat_" + (++seq), name: parts[i], order: seq * 100 };
          if (parentId) entry.parentId = parentId;
          byPath.set(key, entry);
          categories.push(entry);
        }
        parentId = entry.id;
      }
      const url = headingUrls.get(path);
      if (url && parentId) byPath.get(path).url = url;
    }
  }
  return { cards, errors, tagColors, categories, links };
}

// ---------- JSON 导出/导入 ----------
export function exportJson(state, deletedCards, now = Date.now()) {
  const safeState = isRecord(state) ? state : {};
  const tagColors = sanitizeTagColors(safeState.ui && safeState.ui.tagColors);
  const cards = exportCards(safeState);
  const data: any = {
    version: 1,
    exportedAt: new Date(now).toISOString(),
    categories: exportCategories(safeState),
    // manualVars 非法值不外泄到备份文件（boolean 原样保留，缺失=自动）；
    // 异常字段已归一化、循环引用已剔除，序列化永不因单张坏卡抛错
    cards: cards.filter((c) => !c.deletedAt),
    deletedCards: cards.filter((c) => c.deletedAt),
    links: exportLinks(safeState),
  };
  if (Object.keys(tagColors).length) data.ui = { tagColors };
  return safeJsonStringify(data, 2);
}

export function parseJson(text) {
  let p;
  try { p = JSON.parse(text); } catch { return { ok: false, error: "FILE_FORMAT" }; }
  p = sanitizeJson(p);
  if (!p || !Array.isArray(p.cards)) return { ok: false, error: "FILE_FORMAT" };// 结构校验失败不覆盖
  // manualVars 只接受 boolean（true/false/缺失=自动），非法值净化掉，不让外部文件写坏三态
  for (const list of [p.cards, p.deletedCards]) {
    if (!Array.isArray(list)) continue;
    for (const c of list) {
      if (c && typeof c === "object" && "manualVars" in c && typeof c.manualVars !== "boolean") delete c.manualVars;
    }
  }
  // v3.2：分类/链接网址只接受 http/https，非法值净化（层级 parentId 原样保留，入库时修复）
  if (Array.isArray(p.categories)) {
    for (const c of p.categories) {
      if (!c || typeof c !== "object") continue;
      const url = c.url != null ? normalizeCategoryUrl(c.url) : null;
      if (url) c.url = url; else delete c.url;
      if (c.kind !== "bookmark-folder") delete c.kind;
    }
  }
  if (Array.isArray(p.links)) {
    p.links = p.links.filter((l) => l && typeof l === "object" && normalizeCategoryUrl(l.url));
    for (const l of p.links) l.url = normalizeCategoryUrl(l.url);
  } else {
    p.links = [];
  }
  return { ok: true, data: p };
}
