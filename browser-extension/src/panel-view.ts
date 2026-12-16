// panel-view.ts — 面板 HTML 纯构建函数（无 DOM 依赖，可单测）。
//
// 为什么不直接复用 src/client/views.ts + app.ts：它们与 DSH 宿主强耦合——
// PanelHost 回调、宿主 ctx、localStorage 直读、邮件/润色路由、i18n 资源、
// 全局样式注入与宿主页面结构探测，搬进扩展等于把宿主假设一起搬进来。
// 最小适配层口径：数据与纯逻辑全复用（core/store、core/transfer、
// client/logic、client/dom），只有视图层在本目录重写为 Shadow DOM 面板，
// 避免污染站点页面样式、也避免站点样式污染面板。
import { escapeHtml } from "../../src/core/transfer.ts";
import { cardPromptText, macroValue, parseVariables, previewText, quickCards, railCategories } from "../../src/client/logic.ts";
import { categoryDepth, safeCategoryUrl } from "./transfer-ext.ts";

export { escapeHtml };

/** 分类栏：railCategories 排序 + parentId 缩进（只读层级展示）+ url 链接分类外链标记 */
export function categoryRailHtml(state: any, activeId: string): string {
  const cats = railCategories(state);
  return cats
    .map((cat: any) => {
      const depth = categoryDepth(cat, state.categories);
      const url = safeCategoryUrl(cat);
      const count =
        cat.builtin === "all"
          ? state.cards.filter((c: any) => !c.deletedAt).length
          : state.cards.filter((c: any) => !c.deletedAt && c.categoryId === cat.id).length;
      return `<div class="pb-cat${cat.id === activeId ? " active" : ""}" data-action="category" data-id="${escapeHtml(cat.id)}" style="padding-left:${10 + depth * 14}px" title="${escapeHtml(cat.name)}">
        <span class="pb-cat-name">${escapeHtml(cat.name)}</span>
        ${url ? `<a class="pb-cat-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" title="打开链接分类网址" data-action="cat-link">↗</a>` : ""}
        <span class="pb-cat-count">${count}</span>
      </div>`;
    })
    .join("");
}

/** 收藏快捷区：快捷区卡片横向 chips（quickCards 排序口径与插件一致） */
export function quickStripHtml(state: any): string {
  const cards = quickCards(state).slice(0, 12);
  if (!cards.length) return "";
  return `<div class="pb-quick"><span class="pb-quick-label">⚡ 快捷</span>${cards
    .map(
      (c: any) =>
        `<button class="pb-chip" data-action="fill" data-id="${escapeHtml(c.id)}" title="${escapeHtml(previewText(cardPromptText(c, state.cards), 80))}">${escapeHtml(c.title)}</button>`,
    )
    .join("")}</div>`;
}

/** 标签筛选 chips */
export function tagChipsHtml(tags: string[], activeTag: string): string {
  if (!tags.length) return "";
  return `<div class="pb-tags">${tags
    .map(
      (t) =>
        `<button class="pb-tag${t === activeTag ? " active" : ""}" data-action="tag" data-tag="${escapeHtml(t)}">${escapeHtml(t)}</button>`,
    )
    .join("")}</div>`;
}

export interface CardListOptions {
  insertLabel: string; // content script: 填入；popup: 复制
  favoriteIds: Set<string>; // 已收藏源卡 id 集合
}

/** 卡片列表：标题/徽标/标签/正文预览 + 填入/追加/预览/收藏/编辑 */
export function cardListHtml(state: any, cards: any[], opts: CardListOptions): string {
  if (!cards.length) return `<div class="pb-empty">没有匹配的提示词卡片</div>`;
  return cards
    .map((c: any) => {
      const fav = c.categoryId === "cat_quick" || opts.favoriteIds.has(c.id);
      const badges = [...(c.badges || []), ...(c.tags || [])].slice(0, 4);
      return `<div class="pb-card" data-id="${escapeHtml(c.id)}">
        <div class="pb-card-head">
          <button class="pb-card-title" data-action="fill" data-id="${escapeHtml(c.id)}" title="点击${escapeHtml(opts.insertLabel)}">${escapeHtml(c.title)}</button>
          <button class="pb-icon${fav ? " fav" : ""}" data-action="favorite" data-id="${escapeHtml(c.id)}" title="${fav ? "取消收藏" : "收藏到快捷区"}">${fav ? "♥" : "♡"}</button>
          <button class="pb-icon" data-action="preview" data-id="${escapeHtml(c.id)}" title="预览">👁</button>
          <button class="pb-icon" data-action="edit" data-id="${escapeHtml(c.id)}" title="编辑">✎</button>
        </div>
        ${badges.length ? `<div class="pb-badges">${badges.map((b: string) => `<span class="pb-badge">${escapeHtml(b)}</span>`).join("")}</div>` : ""}
        <div class="pb-card-body">${escapeHtml(previewText(cardPromptText(c, state.cards), 140))}</div>
        <div class="pb-card-actions">
          <button class="pb-btn primary" data-action="fill" data-id="${escapeHtml(c.id)}">${escapeHtml(opts.insertLabel)}</button>
          <button class="pb-btn" data-action="append" data-id="${escapeHtml(c.id)}">追加</button>
        </div>
      </div>`;
    })
    .join("");
}

/** 变量填充表单：默认值预填、单选下拉、系统宏说明（解析口径来自 client/logic parseVariables） */
export function variableFormHtml(
  card: any,
  specs: Array<{ name: string; kind: string; defaultValue?: string; options?: string[] }>,
  remembered: Record<string, string>,
  prompt = "",
): string {
  const fields = specs
    .map((spec) => {
      const value = remembered[spec.name] ?? spec.defaultValue ?? "";
      if (spec.kind === "choice" && spec.options?.length) {
        const options = spec.options
          .map(
            (o) =>
              `<option value="${escapeHtml(o)}"${o === (value || spec.options?.[0]) ? " selected" : ""}>${escapeHtml(o)}</option>`,
          )
          .join("");
        return `<label class="pb-field"><span>${escapeHtml(spec.name)}</span><select data-var="${escapeHtml(spec.name)}">${options}</select></label>`;
      }
      return `<label class="pb-field"><span>${escapeHtml(spec.name)}</span><input data-var="${escapeHtml(spec.name)}" value="${escapeHtml(value)}" placeholder="${spec.defaultValue ? `默认：${escapeHtml(spec.defaultValue)}` : "填写变量"}"></label>`;
    })
    .join("");
  return `<div class="pb-sheet">
    <div class="pb-sheet-title">填充变量 · ${escapeHtml(card.title)}</div>
    ${fields}
    <div class="pb-note">{{$date}} / {{$time}} 系统宏会自动填入当前日期/时间</div>
    <div class="pb-var-preview-label">填入预览</div>
    <div class="pb-var-preview" data-var-preview aria-live="polite">${variablePreviewHtml(prompt, initialVarValues(specs, remembered))}</div>
    <div class="pb-sheet-actions">
      <button class="pb-btn" data-action="back">返回</button>
      <button class="pb-btn" data-action="fill-raw" data-id="${escapeHtml(card.id)}">原样填入</button>
      <button class="pb-btn" data-action="vars-append" data-id="${escapeHtml(card.id)}">追加</button>
      <button class="pb-btn primary" data-action="vars-fill" data-id="${escapeHtml(card.id)}">填入</button>
    </div>
  </div>`;
}

/** 预览页：全文 + 填入/追加/复制/编辑 */
export function previewHtml(state: any, card: any, insertLabel: string): string {
  return `<div class="pb-sheet">
    <div class="pb-sheet-title">${escapeHtml(card.title)}</div>
    <pre class="pb-preview">${escapeHtml(cardPromptText(card, state.cards))}</pre>
    <div class="pb-sheet-actions">
      <button class="pb-btn" data-action="back">返回</button>
      <button class="pb-btn" data-action="edit" data-id="${escapeHtml(card.id)}">编辑</button>
      <button class="pb-btn" data-action="append" data-id="${escapeHtml(card.id)}">追加</button>
      <button class="pb-btn primary" data-action="fill" data-id="${escapeHtml(card.id)}">${escapeHtml(insertLabel)}</button>
    </div>
  </div>`;
}

/** 新建/编辑表单 */
export function editorHtml(state: any, card: any | null): string {
  const cats = (state.categories || []).filter((c: any) => c.builtin !== "all");
  const options = cats
    .map(
      (c: any) =>
        `<option value="${escapeHtml(c.id)}"${card && c.id === card.categoryId ? " selected" : ""}>${escapeHtml(c.name)}</option>`,
    )
    .join("");
  const manual = card?.manualVars;
  return `<div class="pb-sheet">
    <div class="pb-sheet-title">${card ? "编辑卡片" : "新建卡片"}</div>
    <label class="pb-field"><span>标题</span><input id="pb-edit-title" value="${escapeHtml(card?.title || "")}" placeholder="必填"></label>
    <label class="pb-field"><span>分类</span><select id="pb-edit-category">${options}</select></label>
    <label class="pb-field"><span>标签</span><input id="pb-edit-tags" value="${escapeHtml((card?.tags || []).join(", "))}" placeholder="逗号分隔"></label>
    <label class="pb-field"><span>正文</span><textarea id="pb-edit-prompt" rows="8" placeholder="支持 {{变量}}、{{变量=默认值}}、{{变量=[选项1|选项2]}}、{{$date}}">${escapeHtml(card ? cardPromptText(card, state.cards) : "")}</textarea></label>
    <label class="pb-field"><span>变量填充</span><select id="pb-edit-manual">
      <option value="auto"${manual === undefined ? " selected" : ""}>自动（含变量才弹窗）</option>
      <option value="true"${manual === true ? " selected" : ""}>总是弹窗填充</option>
      <option value="false"${manual === false ? " selected" : ""}>原样填入不弹窗</option>
    </select></label>
    <div class="pb-sheet-actions">
      <button class="pb-btn" data-action="back">返回</button>
      ${card ? `<button class="pb-btn danger" data-action="delete" data-id="${escapeHtml(card.id)}">删除</button>` : ""}
      <button class="pb-btn primary" data-action="save" data-id="${escapeHtml(card?.id || "")}">保存</button>
    </div>
  </div>`;
}

/** 变量表单初始值：记忆 > 默认值 > 单选第一项（与 DSH 插件口径一致） */
export function initialVarValues(
  specs: Array<{ name: string; kind: string; defaultValue?: string; options?: string[] }>,
  remembered: Record<string, string>,
): Record<string, string> {
  const values: Record<string, string> = {};
  for (const spec of specs) {
    values[spec.name] =
      remembered[spec.name] ??
      spec.defaultValue ??
      (spec.kind === "choice" && spec.options?.length ? spec.options[0] : "");
  }
  return values;
}

/**
 * 变量填写实时预览（与 DSH v3.1 一致并补未填高亮）：
 * 已填值原样显示、系统宏替换为当前日期/时间、未填变量保留 {{占位}} 并高亮标示。
 * values 为空串视为未填（用户清掉默认值时预览如实显示占位，不偷偷套默认）。
 */
export function variablePreviewHtml(
  prompt: string,
  values: Record<string, string>,
  now: Date = new Date(),
): string {
  const specs = new Map(parseVariables(prompt).map((v) => [v.name, v]));
  return escapeHtml(String(prompt || "")).replace(/\{\{([^{}]*)\}\}/g, (whole, raw: string) => {
    const inner = String(raw).trim();
    if (inner === "$date" || inner === "$time") {
      return escapeHtml(macroValue(inner === "$date" ? "date" : "time", now));
    }
    const name = inner.split(/[=\[]/)[0].trim();
    const spec = specs.get(name);
    if (!spec) return whole;
    const value = values[name];
    if (value !== undefined && value !== "") return escapeHtml(value);
    return `<mark class="pb-var-unfilled">{{${escapeHtml(name)}}}</mark>`;
  });
}
