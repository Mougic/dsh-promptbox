// transfer-ext.ts — 导入/导出适配层：复用 core/transfer 的 Markdown/JSON 格式，
// 只补一件事：分类的 parentId / url 等扩展字段透传不丢（v3.2 多级分类/链接分类
// 由插件本体线实现，扩展线只保证数据格式兼容、不实现层级编辑 UI）。
//
// 透传口径：
// - JSON：core exportJson/parseJson 本就保留未知字段（safeJsonValue），原样复用；
//   但 core Store.importCards 只按 name/id 建分类、会丢 parentId/url，
//   因此导入后由本层按分类名/id 把扩展字段回填到 state 并重映射 parentId。
// - Markdown：core 格式只写分类名。本层在文件末尾追加一行
//   <!-- promptbox:categories [...] --> 携带全部分类元数据（含无卡分类）；
//   DSH 插件的 parseMarkdown 会忽略该行（已由单测验证），扩展导入时读回。
//   注意：文件经 DSH 插件重新导出后该行会消失，Markdown 不是无损通道，JSON 才是。
// - skill 格式：presets.json（{categories, cards}）与 custom-cards.json（卡片数组）
//   均可导入；导出 JSON 与 skill 的字段口径一致（id/categoryId/title/prompt/tags…）。
import {
  decodeMeta,
  encodeMeta,
  exportJson,
  exportMarkdown,
  mdFilename,
  parseJson,
  parseMarkdown,
} from "../../src/core/transfer.ts";
import type { Store } from "../../src/core/store.ts";

export { mdFilename };

/** 分类扩展字段（v3.2 预留）：parentId=父分类 id（多级），url=链接分类网址 */
export interface CategoryExtras {
  parentId?: string;
  url?: string;
  [key: string]: any;
}

const CATEGORIES_MARK = "promptbox:categories";

/** 从分类对象提取需透传的扩展字段（已知字段之外的全部保留） */
export function categoryExtras(cat: any): CategoryExtras {
  if (!cat || typeof cat !== "object") return {};
  const { id, name, nameEn, builtin, order, pinned, ...rest } = cat;
  const out: CategoryExtras = {};
  for (const [k, v] of Object.entries(rest)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

export function hasExtras(cat: any): boolean {
  return Object.keys(categoryExtras(cat)).length > 0;
}

/** Markdown 导出：core 格式 + 末尾分类元数据行（仅当存在扩展字段或无卡分类时才需要，统一写出保证回环稳定） */
export function exportExtMarkdown(state: any, now = Date.now()): string {
  const md = exportMarkdown(state, now);
  const cats = (Array.isArray(state?.categories) ? state.categories : []).map((c: any) => ({
    id: c.id,
    name: c.name,
    nameEn: c.nameEn,
    builtin: c.builtin,
    order: c.order,
    ...categoryExtras(c),
  }));
  if (!cats.length) return md;
  return md.replace(/\n*$/, "\n") + `<!-- ${CATEGORIES_MARK} ${encodeMeta(cats)} -->\n`;
}

/** JSON 导出：core 格式本身保留未知字段，直接复用 */
export function exportExtJson(state: any, now = Date.now()): string {
  return exportJson(state, undefined, now);
}

export interface ParsedImport {
  kind: "json" | "markdown" | "skill-array";
  cards: any[];
  categories: any[];
  tagColors?: Record<string, string>;
}

/**
 * 解析导入文件（按内容嗅探，不依赖扩展名）：
 * - JSON 对象含 cards 数组 → DSH 插件 JSON / skill presets.json
 * - JSON 数组 → skill custom-cards.json
 * - 其余按 Markdown 解析（core parseMarkdown + 本层分类元数据行）
 * 解析失败返回 { ok:false }，调用方提示且不触碰现有数据。
 */
export function parseImportFile(text: string): { ok: true; data: ParsedImport } | { ok: false; error: string } {
  const raw = String(text ?? "");
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: "EMPTY_FILE" };

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    let parsed: any;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return { ok: false, error: "FILE_FORMAT" };
    }
    if (Array.isArray(parsed)) {
      // skill custom-cards.json：卡片数组，无分类表；categoryId 原样带入，
      // 导入时由 importCards 归入已有分类或「新导入」
      const cards = parsed.filter((c) => c && typeof c === "object");
      if (!cards.length) return { ok: false, error: "FILE_FORMAT" };
      return { ok: true, data: { kind: "skill-array", cards, categories: [] } };
    }
    const checked = parseJson(raw); // core 校验 + manualVars 净化 + 危险键剔除
    if (!checked.ok) return { ok: false, error: checked.error || "FILE_FORMAT" };
    return {
      ok: true,
      data: {
        kind: "json",
        cards: checked.data.cards || [],
        categories: Array.isArray(checked.data.categories) ? checked.data.categories : [],
        tagColors: checked.data.ui?.tagColors,
      },
    };
  }

  // Markdown：先摘出分类元数据行，再交 core 解析（DSH 插件导出文件无此行，同样可导入）
  let categories: any[] = [];
  const lines = raw.split("\n").filter((line) => {
    if (!line.includes(CATEGORIES_MARK)) return true;
    const m = line.match(/promptbox:categories\s+([\s\S]*?)\s*-->/);
    const meta = m ? decodeMeta(m[1]) : null;
    if (Array.isArray(meta)) categories = meta;
    return false;
  });
  const parsed = parseMarkdown(lines.join("\n"));
  if (!parsed.cards.length && !categories.length) return { ok: false, error: "FILE_FORMAT" };
  // 无元数据行时（DSH 导出），分类只能从卡片 categoryName 还原
  if (!categories.length) {
    const names = [...new Set(parsed.cards.map((c: any) => c.categoryName).filter(Boolean))];
    categories = names.map((name) => ({ name }));
  }
  return {
    ok: true,
    data: { kind: "markdown", cards: parsed.cards, categories, tagColors: parsed.tagColors },
  };
}

/**
 * 执行导入：core Store.importCards 做去重/归类，本层回填分类扩展字段。
 * parentId 重映射：源父分类先按 id 在导入分类表里找，再按其 name 映射到
 * 本库最终分类 id；父分类不在导入表但本库已有同 id 时保留原 parentId；
 * 都找不到则丢弃 parentId（不留悬空引用），url 等其余字段原样保留。
 */
export function importIntoStore(
  store: Store,
  parsed: ParsedImport,
  mode: "merge" | "replace",
): { added: number; skipped: Array<{ title: string; reason: string }> } {
  const result = store.importCards(parsed.cards, parsed.categories, mode);
  const state: any = store.state;
  const byName = new Map<string, any>(state.categories.map((c: any) => [c.name, c]));
  const byId = new Map<string, any>(state.categories.map((c: any) => [c.id, c]));
  const sourceById = new Map<string, any>(
    (parsed.categories || []).filter((c: any) => c && c.id).map((c: any) => [String(c.id), c]),
  );

  let changed = false;
  for (const src of parsed.categories || []) {
    if (!src || !src.name) continue;
    const extras = categoryExtras(src);
    if (!Object.keys(extras).length) continue;
    const target = byName.get(src.name) || (src.id ? byId.get(String(src.id)) : undefined);
    if (!target) continue;
    for (const [k, v] of Object.entries(extras)) {
      if (k === "parentId") continue; // 下面单独重映射
      if (target[k] !== v) {
        target[k] = v;
        changed = true;
      }
    }
    if (extras.parentId != null && String(extras.parentId) !== "") {
      const parentSource = sourceById.get(String(extras.parentId));
      const parentTarget =
        (parentSource && byName.get(parentSource.name)) || byId.get(String(extras.parentId));
      const nextParent = parentTarget && parentTarget.id !== target.id ? parentTarget.id : undefined;
      if (nextParent && target.parentId !== nextParent) {
        target.parentId = nextParent;
        changed = true;
      } else if (!nextParent && target.parentId !== undefined) {
        delete target.parentId;
        changed = true;
      }
    }
  }
  if (changed) store.save();
  return { added: result.added.length, skipped: result.skipped };
}

/** 分类在树中的深度（parentId 链，带环保护，上限 5 级与插件本体口径一致） */
export function categoryDepth(cat: any, categories: any[]): number {
  const byId = new Map((categories || []).map((c: any) => [c.id, c]));
  let depth = 0;
  let cur = cat;
  const seen = new Set<string>();
  while (cur?.parentId && byId.has(cur.parentId) && !seen.has(cur.id) && depth < 5) {
    seen.add(cur.id);
    cur = byId.get(cur.parentId);
    depth++;
  }
  return depth;
}

/** 链接分类 url 校验：只放行 http/https（与插件本体链接校验口径一致） */
export function safeCategoryUrl(cat: any): string | null {
  const url = typeof cat?.url === "string" ? cat.url.trim() : "";
  return /^https?:\/\/\S+$/i.test(url) ? url : null;
}
