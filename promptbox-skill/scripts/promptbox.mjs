#!/usr/bin/env node
// promptbox.mjs — PromptBox skill CLI（无第三方依赖）
// 数据：data/presets.json（预置 35 张，只读）+ data/custom-cards.json（自定义卡，读写）
// 变量语法与插件一致；v3.2 数据格式兼容：分类 parentId/url/kind 与收藏夹 links 导入导出不丢（不做层级 UI）
// 变量语法与插件 v3.1.0 一致：{{变量}} / {{变量=默认}} / {{变量=[选项1|选项2]}} / {{$date}} / {{$time}}
import { readFileSync, writeFileSync, existsSync} from "node:fs";
import { dirname, join} from "node:path";
import { fileURLToPath} from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PRESETS = JSON.parse(readFileSync(join(ROOT, "data/presets.json"), "utf8"));
const CUSTOM_PATH = join(ROOT, "data/custom-cards.json");

// v3.2：custom-cards.json 可为旧数组格式，或 {cards, categories, links} 对象格式（分类层级/链接/收藏夹）
function loadStore() {
if (!existsSync(CUSTOM_PATH)) return { cards: [], categories: [], links: []};
try { const d = JSON.parse(readFileSync(CUSTOM_PATH, "utf8"));
if (Array.isArray(d)) return { cards: d, categories: [], links: []};
return { cards: d.cards || [], categories: d.categories || [], links: d.links || []};}
catch { return { cards: [], categories: [], links: []};}
}
function loadCustom() { return loadStore().cards;}
function saveStore(store) {
const out = (store.categories?.length || store.links?.length)
? { cards: store.cards, categories: store.categories || [], links: store.links || []}
: store.cards;
writeFileSync(CUSTOM_PATH, JSON.stringify(out, null, 2) + "\n");
}
function saveCustom(cards) { const store = loadStore(); store.cards = cards; saveStore(store);}
function validUrl(u) { try { const x = new URL(String(u || "")); return (x.protocol === "http:" || x.protocol === "https:")? x.href: null;} catch { return null;}}
// 合并导入的分类/链接进本地存储：按 id/网址去重，保留 parentId/url/kind，不丢层级
function mergeCategoriesLinks(store, categories, links) {
const byId = new Map(store.categories.map(c => [c.id, c]));
for (const c of categories || []) {
if (!c || !c.id || !c.name || PRESETS.categories.some(x => x.id === c.id)) continue;
const clean = { id: String(c.id), name: String(c.name), order: c.order || 0};
if (c.nameEn) clean.nameEn = c.nameEn;
if (c.parentId) clean.parentId = String(c.parentId);
const url = c.url? validUrl(c.url): null; if (url) clean.url = url;
if (c.kind === "bookmark-folder") clean.kind = "bookmark-folder";
if (c.builtin) clean.builtin = c.builtin;
if (!byId.has(clean.id)) { store.categories.push(clean); byId.set(clean.id, clean);}
}
const seenUrls = new Set(store.links.map(l => l.url));
for (const l of links || []) {
const url = l? validUrl(l.url): null;
if (!url || seenUrls.has(url)) continue;
seenUrls.add(url);
store.links.push({ id: l.id || "lnk-" + Date.now().toString(36) + "-" + store.links.length,
title: l.title || url, url, folderId: l.folderId || null,
order: l.order || (store.links.length + 1) * 100, createdAt: l.createdAt || Date.now(),
...(l.source === "bookmark"? { source: "bookmark"}: {})});
}
}
function allCards() {
return [...PRESETS.cards.map(c => ({...c, source: "preset"})),
...loadCustom().map(c => ({...c, source: "custom"}))];
}
function catName(id) {
const c = PRESETS.categories.find(x => x.id === id) || loadStore().categories.find(x => x.id === id);
return c? c.name: (id || "未分类");
}
function findCard(key) {
const cards = allCards();
return cards.find(c => c.id === key) || cards.find(c => c.title === key)
|| cards.find(c => c.title.includes(key)) || null;
}
// 变量解析与插件 template-vars.ts parseVariables 同口径（阶段2 同步）：
// 去重保序，同名合并默认/选项，{{$date}}/{{$time}}/{{$selection}} 宏不算需填变量，
// {{变量!}} 必填（fill 缺值拦截报错），{cursor} 与秘密注释在 fill 输出时剥离。
export function parseVars(text) {
const out = [], byName = new Map(), re = /\{\{([^{}]*)\}\}/g; let m;
while ((m = re.exec(text || ""))) {
const raw = m[1].trim(); if (!raw) continue;
let spec;
if (raw === "$date" || raw === "$time" || raw === "$selection") spec = { name: raw, kind: "macro", macro: raw.slice(1) };
else {
const eq = raw.indexOf("=");
if (eq > 0) {
let name = raw.slice(0, eq).trim(); const rest = raw.slice(eq + 1).trim();
const required = name.endsWith("!") || name.endsWith("！");
if (required) name = name.slice(0, -1).trim();
if (!name) continue;
if (rest.startsWith("[") && rest.endsWith("]")) {
const options = rest.slice(1, -1).split("|").map(x => x.trim()).filter(Boolean);
spec = options.length ? { name, kind: "choice", options, required } : { name, kind: "text", required };
} else spec = { name, kind: "text", defaultValue: rest, required };
} else {
const required = raw.endsWith("!") || raw.endsWith("！");
const name = required ? raw.slice(0, -1).trim() : raw;
if (!name) continue;
spec = { name, kind: "text", required };
}
}
const prev = byName.get(spec.name);
if (!prev) { byName.set(spec.name, spec); out.push(spec); continue; }
if (spec.required) prev.required = true;
if (prev.kind === "text" && !prev.defaultValue && spec.defaultValue) prev.defaultValue = spec.defaultValue;
if (prev.kind === "text" && spec.kind === "choice") { prev.kind = "choice"; prev.options = spec.options; delete prev.defaultValue; }
}
return out;
}
export function extractVars(text) {
return parseVars(text).filter(v => v.kind !== "macro").map(v => v.name);
}
function macroValue(macro, now = new Date()) {
const p = n => String(n).padStart(2, "0");
return macro === "date" ? `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}` : `${p(now.getHours())}:${p(now.getMinutes())}`;
}
export function missingRequired(text, values) {
return parseVars(text)
.filter(v => v.required && v.kind === "text" && !String(v.defaultValue ?? "").trim())
.filter(v => !String(values?.[v.name] ?? "").trim())
.map(v => v.name);
}
export function fillText(text, values) {
const specs = new Map(parseVars(text).map(v => [v.name, v]));
const filled = String(text || "").replace(/\{\{([^{}]*)\}\}/g, (whole, raw0) => {
const raw = raw0.trim();
if (raw === "$date" || raw === "$time") return macroValue(raw.slice(1));
if (raw === "$selection") return String(values?.selection ?? "");
const eq = raw.indexOf("=");
let name = (eq > 0 ? raw.slice(0, eq) : raw).trim();
if (name.endsWith("!") || name.endsWith("！")) name = name.slice(0, -1).trim();
if (!name) return whole;
if (Object.prototype.hasOwnProperty.call(values, name)) return String(values[name] ?? "");
const spec = specs.get(name);
if (spec?.kind === "choice" && spec.options?.length) return spec.options[0];
if (spec?.defaultValue !== undefined) return spec.defaultValue;
return whole;
});
// 与插件 finalizeInsertText 同口径：剥秘密注释、移除 {cursor}、可选 Profile 前缀
const stripped = filled
.replace(/<!--\s*(?:secret|private|秘密|私密)\s*[:：][\s\S]*?-->/gi, "")
.replace(/\{cursor\}|\{\{\s*\$cursor\s*\}\}/g, "");
const profile = String(values?.profile ?? "").trim();
return profile && !stripped.startsWith(profile) ? profile + "\n\n" + stripped.replace(/^\n+/, "") : stripped;
}
function describeVar(v) {
const mark = v.required ? "（必填）" : "";
if (v.kind === "choice") return `{{${v.name}=[${v.options.join("|")}]}}（单选，默认 ${v.options[0]}）${mark}`;
if (v.defaultValue !== undefined) return `{{${v.name}=${v.defaultValue}}}（默认 ${v.defaultValue}）${mark}`;
return `{{${v.name}${v.required ? "!" : ""}}}${mark}`;
}
function fail(msg) { console.error("错误：" + msg); process.exit(1);}
function parseOpts(args) {
const pos = [], opts = {};
for (const a of args) {
const m = a.match(/^--([^=]+)=(.*)$/s);
if (m) opts[m[1]] = m[2]; else pos.push(a);
}
return { pos, opts};
}

const [cmd,...rest] = process.argv.slice(2);
const { pos, opts} = parseOpts(rest);

switch (cmd) {
case "list": {
const cards = allCards();
for (const cat of PRESETS.categories) {
const inCat = cards.filter(c => c.categoryId === cat.id);
if (!inCat.length) continue;
console.log(`\n## ${cat.name}（${inCat.length} 张）`);
for (const c of inCat) console.log(`- ${c.title} [${c.id}] 标签：${(c.tags || []).join("、") || "无"}`);
}
const others = cards.filter(c =>!PRESETS.categories.some(cat => cat.id === c.categoryId));
if (others.length) {
console.log(`\n## 自定义/其他（${others.length} 张）`);
for (const c of others) console.log(`- ${c.title} [${c.id}] 分类：${catName(c.categoryId)} 标签：${(c.tags || []).join("、") || "无"}`);
}
console.log(`\n共 ${cards.length} 张（预置 ${PRESETS.cards.length} + 自定义 ${loadCustom().length}）`);
break;
}
case "search": {
const kw = pos.join(" ").trim(); if (!kw) fail("用法：search <关键词>");
const hits = allCards().filter(c =>
[c.title, c.titleEn, c.prompt,...(c.tags || [])].join("\n").toLowerCase().includes(kw.toLowerCase()));
if (!hits.length) { console.log(`没有找到含「${kw}」的卡片`); break;}
console.log(`找到 ${hits.length} 张：`);
for (const c of hits) console.log(`- ${c.title} [${c.id}]（${catName(c.categoryId)}）标签：${(c.tags || []).join("、") || "无"}`);
break;
}
case "show": {
const c = findCard(pos.join(" ")); if (!c) fail(`找不到卡片：${pos.join(" ")}`);
console.log(`# ${c.title}${c.titleEn? " / " + c.titleEn: ""}`);
console.log(`分类：${catName(c.categoryId)}｜来源：${c.source === "preset"? "预置": "自定义"}｜标签：${(c.tags || []).join("、") || "无"}`);
console.log(`\n${opts.lang === "en" && c.promptEn? c.promptEn: c.prompt}`);
const vars = parseVars(c.prompt).filter(v => v.kind !== "macro");
if (vars.length) console.log(`\n变量：${vars.map(describeVar).join(" ")}`);
break;
}
case "vars": {
const c = findCard(pos.join(" ")); if (!c) fail(`找不到卡片：${pos.join(" ")}`);
const vars = parseVars(c.prompt).filter(v => v.kind !== "macro");
console.log(vars.length? vars.map(describeVar).join("\n"): "（无变量）");
break;
}
case "fill": {
const c = findCard(pos.join(" ")); if (!c) fail(`找不到卡片：${pos.join(" ")}`);
const rawText = opts.lang === "en" && c.promptEn? c.promptEn: c.prompt;
const missing = missingRequired(rawText, opts);
if (missing.length) fail(`必填变量未填：${missing.join("、")}（用 --${missing[0]}=值 补齐）`);
const text = fillText(rawText, opts);
console.log(text);
const left = extractVars(text);
if (left.length) console.error(`\n[未填变量，保留占位：${left.map(v => "{{" + v + "}}").join(" ")}]`);
break;
}
case "add": {
if (!opts.title ||!opts.prompt) fail('用法：add --title=标题 --prompt=正文 [--category=分类名或id] [--tags=标签1,标签2]');
const custom = loadCustom();
const cat = PRESETS.categories.find(x => x.id === opts.category || x.name === opts.category);
const card = {
id: "custom-" + Date.now().toString(36),
categoryId: cat? cat.id: (opts.category || "custom"),
title: opts.title, titleEn: opts.titleEn || "",
prompt: opts.prompt, promptEn: opts.promptEn || "",
tags: opts.tags? opts.tags.split(/[,，]/).map(s => s.trim()).filter(Boolean): [],
tagsEn: [], order: 1000 + custom.length,
createdAt: Date.now(), updatedAt: Date.now(),
};
custom.push(card); saveCustom(custom);
console.log(`已新增自定义卡：${card.title} [${card.id}]（${catName(card.categoryId)}）`);
break;
}
case "edit": {
const key = pos.join(" "); const custom = loadCustom();
const c = custom.find(x => x.id === key || x.title === key);
if (!c) fail(`自定义卡里找不到：${key}（预置卡不可直接改，可 add 一张新的）`);
if (opts.title) c.title = opts.title;
if (opts.prompt) c.prompt = opts.prompt;
if (opts.tags) c.tags = opts.tags.split(/[,，]/).map(s => s.trim()).filter(Boolean);
if (opts.category) { const cat = PRESETS.categories.find(x => x.id === opts.category || x.name === opts.category); c.categoryId = cat? cat.id: opts.category;}
c.updatedAt = Date.now(); saveCustom(custom);
console.log(`已更新：${c.title} [${c.id}]`);
break;
}
case "remove": {
const key = pos.join(" "); const custom = loadCustom();
const idx = custom.findIndex(x => x.id === key || x.title === key);
if (idx < 0) fail(`自定义卡里找不到：${key}（预置卡不可删）`);
const [gone] = custom.splice(idx, 1); saveCustom(custom);
console.log(`已删除自定义卡：${gone.title} [${gone.id}]`);
break;
}
case "export": {
const fmt = (opts.format || "json").toLowerCase();
const cards = allCards();
if (fmt === "json") {
// 与 DSH 插件 exportJson 兼容：{version, exportedAt, categories, cards, deletedCards}
const store = loadStore();
const data = {
version: 1, exportedAt: new Date().toISOString(),
categories: [...PRESETS.categories.map(c => ({...c, builtin: c.id === "cat_quick"? "quick": "primary"})),
...store.categories.filter(c => !PRESETS.categories.some(x => x.id === c.id))],
links: store.links,
cards: cards.map(c => ({
id: c.id, presetId: c.source === "preset"? c.id: undefined,
categoryId: c.categoryId, title: c.title, titleEn: c.titleEn,
prompt: c.prompt, promptEn: c.promptEn,
tags: c.tags || [], badges: c.tags || [], badgesEn: c.tagsEn || [], tagsEn: c.tagsEn || [],
order: c.order || 0, createdAt: c.createdAt || 0, updatedAt: c.updatedAt || 0,
})),
deletedCards: [],
};
const out = JSON.stringify(data, null, 2);
if (opts.out) { writeFileSync(opts.out, out + "\n"); console.log(`已导出 ${cards.length} 张到 ${opts.out}`);}
else console.log(out);
} else if (fmt === "md" || fmt === "markdown") {
// 与 DSH 插件 exportMarkdown 兼容格式
const store = loadStore();
const meta = { version: 1, exportedAt: new Date().toISOString(), locale: "zh"};
if (store.categories.length) meta.categories = [...PRESETS.categories, ...store.categories];
if (store.links.length) meta.links = store.links;
const lines = ["# PromptBox Export", "{/* promptbox:meta " + JSON.stringify(meta).replace(/-->/g, "_ARROW_").replace(/\*\//g, "_STAR_SLASH_") + " */}", ""];
for (const cat of PRESETS.categories) {
const inCat = cards.filter(c => c.categoryId === cat.id);
if (!inCat.length) continue;
lines.push("## 分类：" + cat.name);
for (const c of inCat) {
const md = { id: c.id, presetId: c.source === "preset"? c.id: undefined, titleEn: c.titleEn, promptEn: c.promptEn, tags: c.tags || [], badges: c.tags || [], badgesEn: c.tagsEn || [], tagsEn: c.tagsEn || [], order: c.order || 0};
const ambiguous = c.prompt.split("\n").some(l =>!l.trim() || /^\*\*|^#/.test(l));
if (ambiguous) md.prompt = c.prompt;
lines.push("### " + c.title);
lines.push("{/* promptbox:card " + JSON.stringify(md).replace(/-->/g, "_ARROW_").replace(/\*\//g, "_STAR_SLASH_") + " */}");
lines.push("**输入**：\u3010" + c.prompt + "\u3011");
if (ambiguous) lines.push("<!-- promptbox:end -->");
lines.push("");
}
}
const others = cards.filter(c => !PRESETS.categories.some(cat => cat.id === c.categoryId));
if (others.length) {
lines.push("## 分类：自定义");
for (const c of others) {
const md = { id: c.id, titleEn: c.titleEn, promptEn: c.promptEn, tags: c.tags || [], badges: c.tags || [], order: c.order || 0 };
const ambiguous = c.prompt.split("\n").some(l => !l.trim() || /^\*\*|^#/.test(l));
if (ambiguous) md.prompt = c.prompt;
lines.push("### " + c.title);
lines.push("{/* promptbox:card " + JSON.stringify(md).replace(/-->/g, "_ARROW_").replace(/\*\//g, "_STAR_SLASH_") + " */}");
lines.push("**输入**：\u3010" + c.prompt + "\u3011");
if (ambiguous) lines.push("<!-- promptbox:end -->");
lines.push("");
}
}
if (store.links.length) {
lines.push("## 收藏夹", "");
for (const l of store.links) lines.push(`- [${String(l.title).replace(/[\[\]]/g, "")}](${l.url})`);
lines.push("");
}
const out = lines.join("\n");
if (opts.out) { writeFileSync(opts.out, out); console.log(`已导出 ${cards.length} 张到 ${opts.out}`);}
else console.log(out);
} else fail("format 只支持 json / md");
break;
}
case "import": {
const file = pos[0]; if (!file ||!existsSync(file)) fail("用法：import <文件路径>（.json 或.md，DSH 插件导出格式）");
const text = readFileSync(file, "utf8");
let incoming = [], incomingCategories = [], incomingLinks = [];
if (file.endsWith(".json")) {
let p; try { p = JSON.parse(text);} catch { fail("JSON 解析失败");}
if (!Array.isArray(p.cards)) fail("不是 PromptBox JSON 格式（缺 cards 数组）");
incoming = p.cards; incomingCategories = p.categories || []; incomingLinks = p.links || [];
} else {
// Markdown：解析 ## 分类：/ ### 标题 / promptbox:card 元数据 / **输入**：
let cat = null, cur = null;
for (const line of text.split("\n")) {
const metaMatch = line.match(/promptbox:meta\s+([\s\S]*?)\s*\*\//);
if (metaMatch) { try { const meta = JSON.parse(metaMatch[1].replace(/_ARROW_/g, "-->").replace(/_STAR_SLASH_/g, "*/"));
incomingCategories = meta.categories || []; incomingLinks = meta.links || [];} catch {} continue;}
if (line.startsWith("## 收藏夹")) { cur = null; cat = null; continue;}
if (line.startsWith("## 分类：")) { cat = line.slice(6).trim(); cur = null; continue;}
if (line.startsWith("### ")) { cur = { title: line.slice(4).trim(), categoryName: cat, prompt: "", tags: []}; incoming.push(cur); continue;}
if (!cur) continue;
const m = line.match(/promptbox:card\s+([\s\S]*?)\s*\*\//);
if (m) { try { const md = JSON.parse(m[1].replace(/_ARROW_/g, "-->").replace(/_STAR_SLASH_/g, "*/")); Object.assign(cur, { id: md.id, presetId: md.presetId, titleEn: md.titleEn, promptEn: md.promptEn, tags: md.tags || md.badges || [], prompt: typeof md.prompt === "string"? md.prompt: cur.prompt});} catch {} continue;}
if (line.startsWith("**输入**：\u3010") && !cur.prompt) {
          const rest = line.slice(8);
          cur.prompt = rest.endsWith("\u3011") ? rest.slice(0, -1) : rest;
          cur._open = !rest.endsWith("\u3011");
          continue;
        }
        if (cur._open) {
if (line.includes("promptbox:end") || line === "") { cur._open = false; continue;}
cur.prompt += "\n" + (line.endsWith("】")? line.slice(0, -1): line);
if (line.endsWith("】")) cur._open = false;
}
}
}
const store = loadStore();
mergeCategoriesLinks(store, incomingCategories, incomingLinks);
const custom = store.cards;
const presetIds = new Set(PRESETS.cards.map(c => c.id));
let added = 0, skipped = 0;
for (const c of incoming) {
if (!c.title ||!c.prompt) { skipped++; continue;}
if (c.presetId && presetIds.has(c.presetId)) { skipped++; continue;} // 预置已有，不重复导入
if (custom.some(x => x.title === c.title && x.prompt === c.prompt)) { skipped++; continue;}
const cat = PRESETS.categories.find(x => x.id === c.categoryId || x.name === c.categoryName)
|| store.categories.find(x => x.id === c.categoryId || x.name === c.categoryName);
custom.push({
id: "custom-" + Date.now().toString(36) + "-" + added,
categoryId: cat? cat.id: (c.categoryId || "custom"),
title: c.title, titleEn: c.titleEn || "",
prompt: c.prompt, promptEn: c.promptEn || "",
tags: c.tags || c.badges || [], tagsEn: c.tagsEn || c.badgesEn || [],
order: 1000 + custom.length, createdAt: Date.now(), updatedAt: Date.now(),
});
added++;
}
store.cards = custom; saveStore(store);
console.log(`导入完成：新增自定义卡 ${added} 张，跳过 ${skipped} 张（预置已有/重复/无正文）；分类 ${store.categories.length} 个、链接 ${store.links.length} 个已保留`);
break;
}
default:
console.log(`PromptBox skill CLI
用法：node scripts/promptbox.mjs <命令>
list 按分类列全部卡片
search <关键词> 搜标题/标签/正文
show <标题或id> [--lang=en] 看卡片全文
vars <标题或id> 列 {{变量}}
fill <标题或id> --变量=值... 输出填好的提示词（默认值/单选首项/{{$date}} {{$time}} {{$selection}} 宏自动填，--selection=选中文本，--profile=全局前缀；{{变量!}} 必填缺值报错，未填普通变量保留占位，{cursor}/秘密注释剥离）
add --title= --prompt= [--category=] [--tags=a,b] 新增自定义卡
edit <标题或id> --title=/--prompt=/--tags= 改自定义卡
remove <标题或id> 删自定义卡
export [--format=json|md] [--out=文件] 导出（DSH 插件兼容格式）
import <文件> 导入 DSH 插件导出的 json/md`);
}
