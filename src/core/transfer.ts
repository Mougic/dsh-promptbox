// transfer.ts — 导入/导出（规格 3.7、3.10 安全）
import type { Card, Category, State } from "./types.ts";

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
export function encodeMeta(obj) {
  return JSON.stringify(obj).replace(/-->/g, "_ARROW_").replace(/\*\//g, "_STAR_SLASH_");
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
  const tagColors = sanitizeTagColors(state.ui && state.ui.tagColors);
  const meta: any = { version: 1, exportedAt: new Date(now).toISOString(), locale: "zh" };
  if (Object.keys(tagColors).length) meta.tagColors = tagColors;
  const metaComment = "{/* promptbox:meta " + encodeMeta(meta) + " */}";
  const lines = ["# PromptBox Export", metaComment, ""];
  // 只跳过虚拟 Tab「全部」；快捷区必须导出，否则收藏卡在导出→导入回环里丢失
  for (const cat of state.categories.filter((c) => c.builtin !== "all").sort((a, b) => a.order - b.order)) {
    const cards = state.cards.filter((c) => c.categoryId === cat.id && !c.deletedAt).sort((a, b) => a.order - b.order);
    if (!cards.length) continue;
    lines.push("## 分类：" + cat.name);
    for (const c of cards) {
      const md = { id: c.id, presetId: c.presetId, titleEn: c.titleEn, promptEn: c.promptEn, tags: c.tags, badges: c.badges, order: c.order, createdAt: c.createdAt, updatedAt: c.updatedAt };
      lines.push("### " + c.title);
      lines.push("{/* promptbox:card " + encodeMeta(md) + " */}");
      // 正文首行以【开头或含换行时，外层再加一对定界标记避免与【】正文符号混淆
      lines.push("**输入**：【" + c.prompt + "】");
      lines.push("");
    }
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
  let cat: string | null = null;
  let cur: any = null;
  let inPrompt = false;
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const ln = i + 1;
    // 文件头元数据：带回徽标颜色，保证导出→导入后配色不丢
    if (!cur && line.includes("promptbox:meta")) {
      const m = line.match(/promptbox:meta\s+([\s\S]*?)\s*\*\//);
      const meta = m ? decodeMeta(m[1]) : null;
      if (meta) tagColors = sanitizeTagColors(meta.tagColors);
      continue;
    }
    if (line.startsWith("## 分类：")) { cat = line.slice("## 分类：".length).trim(); cur = null; continue; }
    if (line.startsWith("### ")) {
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
        cur.order = meta.order;
        cur.createdAt = meta.createdAt;
        cur.updatedAt = meta.updatedAt;
      }
      continue;
    }
    if (cur && line.startsWith("**输入**：【")) {
      // 剥离前缀后，用【】深度计数判定正文边界：起始深度 1（已遇一个【）
      cur.prompt = line.slice("**输入**：【".length);
      cur.depth = 1;
      for (const ch of cur.prompt) {
        if (ch === "【") cur.depth++;
        else if (ch === "】") cur.depth--;
      }
      if (cur.depth <= 0) {
        // 深度归零：从尾部剥掉恰好闭合的】及其后的内容（正常为空）
        cur.prompt = stripClosing(cur.prompt);
        cur.depth = 0;
      } else {
        cur.promptOpen = true; // 跨行，继续累积
      }
      inPrompt = true;
      continue;
    }
    if (cur && inPrompt && cur.promptOpen && line !== "" && !/^\*\*|^#|^###/.test(line)) {
      for (const ch of line) {
        if (ch === "【") cur.depth++;
        else if (ch === "】") cur.depth--;
      }
      if (cur.depth <= 0) {
        cur.prompt += "\n" + stripClosing(line);
        cur.promptOpen = false;
      } else {
        cur.prompt += "\n" + line;
      }
    }
  }
  return { cards, errors, tagColors };
}

// ---------- JSON 导出/导入 ----------
export function exportJson(state, deletedCards, now = Date.now()) {
  const tagColors = sanitizeTagColors(state.ui && state.ui.tagColors);
  const data: any = {
    version: 1,
    exportedAt: new Date(now).toISOString(),
    categories: state.categories,
    cards: state.cards.filter((c) => !c.deletedAt),
    deletedCards: state.cards.filter((c) => c.deletedAt),
  };
  if (Object.keys(tagColors).length) data.ui = { tagColors };
  return JSON.stringify(data, null, 2);
}

export function parseJson(text) {
  let p;
  try { p = JSON.parse(text); } catch { return { ok: false, error: "FILE_FORMAT" }; }
  p = sanitizeJson(p);
  if (!p || !Array.isArray(p.cards)) return { ok: false, error: "FILE_FORMAT" };// 结构校验失败不覆盖
  return { ok: true, data: p };
}
