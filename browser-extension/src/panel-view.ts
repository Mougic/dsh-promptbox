// panel-view.ts — 面板 HTML 纯构建函数（无 DOM 依赖，可单测）。
//
// 为什么不直接复用 src/client/views.ts + app.ts：它们与 DSH 宿主强耦合——
// PanelHost 回调、宿主 ctx、localStorage 直读、邮件/润色路由、i18n 资源、
// 全局样式注入与宿主页面结构探测，搬进扩展等于把宿主假设一起搬进来。
// 最小适配层口径：数据与纯逻辑全复用（core/store、core/transfer、
// client/logic、client/dom），只有视图层在本目录重写为 Shadow DOM 面板，
// 避免污染站点页面样式、也避免站点样式污染面板。
// 文案走 panel-i18n.ts 字典；预置标题/正文/分类名本地化走 client/logic，
// 自定义内容不翻译。已有导出函数签名保持兼容，新能力全走可选参数。
import { escapeHtml } from "../../src/core/transfer.ts";
import { linkDomain } from "../../src/core/bookmarks.ts";
import { descendantIds } from "../../src/core/categories.ts";
import {
  cardBadges,
  cardPromptText,
  cardTags,
  cardTitle,
  categoryName,
  categorySelectOptions,
  formatTime,
  localizedCardPrompt,
  macroValue,
  parseVariables,
  previewText,
  quickCards,
  railCategories,
  recentlyDeleted,
  remainingDays,
} from "../../src/client/logic.ts";
import { categoryDepth, safeCategoryUrl } from "./transfer-ext.ts";
import { charCount, estimateTokens } from "../../src/core/prompt-features.ts";
import { panelT, type PanelLocale } from "./panel-i18n.ts";
import type { ContextMenuItem } from "./context-menu.ts";

export { escapeHtml };
export type { PanelLocale };

/** 「图像提示词」外链（与 DSH 插件 views.ts 同址，固定在预置分类之后） */
export const IMAGE_PROMPTS_URL = "https://prompt.newzone.top/zh";
/** 检查更新外链（GitHub Releases） */
export const RELEASES_URL = "https://github.com/Mougic/dsh-promptbox/releases";
/** 独立仓（浏览器扩展单独开源，与原仓同版本同步） */
export const STANDALONE_REPO_URL = "https://github.com/Mougic/promptbox-browser";
export const ORIGINAL_REPO_URL = "https://github.com/Mougic/dsh-promptbox";
/** 关于页展示版本（与本轮面板功能对应；manifest/package 版本由发版流程统一升） */
export const PANEL_VERSION = "3.5.1";

// ---------- SVG 线性图标（替 emoji/文字，currentColor 跟随主题） ----------
const ICON_PATHS: Record<string, string> = {
  gear: '<circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.51 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9c.23.6.86 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1z"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/>',
  chevronRight: '<path d="m9 6 6 6-6 6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  external: '<path d="M14 4h6v6M20 4 11 13M19 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h6"/>',
  pencil: '<path d="M17 3a2.8 2.8 0 1 1 4 4L8 20l-5 1 1-5L17 3z"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
  check: '<path d="m4 12.5 5 5L20 6.5"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4V3z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  heart: '<path d="M12 20.5S3.5 15.5 3.5 9.3A4.8 4.8 0 0 1 12 6a4.8 4.8 0 0 1 8.5 3.3c0 6.2-8.5 11.2-8.5 11.2z"/>',
};

/**
 * 图标 sprite（A5 减 DOM）：路径只在面板根部定义一次（ICON_SPRITE_HTML），
 * 每处图标只剩一个 <svg><use> 节点，1000 卡列表不再重复内联 5000 份路径。
 */
export const ICON_SPRITE_HTML = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${Object.entries(ICON_PATHS)
  .map(([name, path]) => `<symbol id="pb-i-${name}" viewBox="0 0 24 24">${path}</symbol>`)
  .join("")}</defs></svg>`;

export function iconSvg(name: string, size = 15): string {
  if (!ICON_PATHS[name]) return "";
  return `<svg class="pb-icon-svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><use href="#pb-i-${name}"/></svg>`;
}

export interface ViewOpts {
  locale?: PanelLocale;
}

function localeOf(opts?: ViewOpts): PanelLocale {
  return opts?.locale === "en" ? "en" : "zh";
}

/**
 * 子界面统一标题栏（面板内切换、不居中弹窗）：左返回（逐级）、中标题、右 X（退出整个插件）。
 * 整行标题栏为下拉关闭热区（grab 条视觉不变，热区扩到标题栏全宽约 44px 高）；
 * 返回/X 按钮区不触发下拉（panel.ts 手势层排除按钮）。
 */
export function sheetHeadHtml(titleHtml: string, locale: PanelLocale): string {
  const t = panelT(locale);
  return `<div class="pb-sheet-grab" aria-hidden="true"></div>
    <div class="pb-sheet-title pb-sheet-head">
      <button class="pb-sheet-back" data-action="back" aria-label="${escapeHtml(t("back"))}">‹ ${escapeHtml(t("back"))}</button>
      <span class="pb-sheet-title-text">${titleHtml}</span>
      <button class="pb-sheet-close" data-action="close-panel" aria-label="${escapeHtml(t("close"))}" title="${escapeHtml(t("close"))}">✕</button>
    </div>`;
}

// ---------- 自定义下拉（替原生 select 的可见部分） ----------
// 可见层是按钮 + pb-menu 浮层（panel.ts 定位/钳制/点外部与 Esc 关闭）；
// 隐藏的原生 select 只承载值，现有读值代码（#pb-edit-category、[data-var]）不变。
export interface DropdownOption {
  value: string;
  label: string;
}

export function dropdownHtml(opts: {
  /** 隐藏 select 的 id（可选） */
  id?: string;
  /** 隐藏 select 的额外属性串，如 data-var="主题"（调用方负责转义） */
  selectAttrs?: string;
  value: string;
  options: DropdownOption[];
}): string {
  const current = opts.options.find((o) => o.value === opts.value) || opts.options[0];
  const options = opts.options
    .map(
      (o) =>
        `<option value="${escapeHtml(o.value)}"${current && o.value === current.value ? " selected" : ""}>${escapeHtml(o.label)}</option>`,
    )
    .join("");
  return `<div class="pb-dropdown">
    <button type="button" class="pb-select" data-action="dropdown" aria-haspopup="listbox" aria-expanded="false">
      <span class="pb-select-label">${escapeHtml(current?.label || "")}</span>${iconSvg("chevronDown", 13)}
    </button>
    <select${opts.id ? ` id="${escapeHtml(opts.id)}"` : ""} ${opts.selectAttrs || ""} hidden tabindex="-1" aria-hidden="true">${options}</select>
  </div>`;
}

/** 下拉浮层菜单项（复用 pb-menu 样式，当前值打勾） */
export function dropdownMenuHtml(options: DropdownOption[], value: string): string {
  return options
    .map(
      (o) =>
        `<button class="pb-menu-item pb-dropdown-item${o.value === value ? " is-selected" : ""}" data-dropdown-value="${escapeHtml(o.value)}" role="option" aria-selected="${o.value === value}"><span class="pb-menu-check">${o.value === value ? iconSvg("check", 13) : ""}</span><span class="pb-dropdown-label">${escapeHtml(o.label)}</span></button>`,
    )
    .join("");
}

// ---------- 分类栏 ----------
export interface CategoryRailOpts extends ViewOpts {
  /** 收起的分类/收藏夹文件夹 id（ui.collapsedCategoryIds） */
  collapsedIds?: Iterable<string>;
  bookmarksHidden?: boolean;
  bookmarksCollapsed?: boolean;
  /** undefined=卡片分类视图；null=收藏夹根；string=收藏夹文件夹 */
  bookmarkFolderId?: string | null;
  /** 最近删除入口高亮（sheet 打开时） */
  deletedActive?: boolean;
}

/** 收藏夹文件夹（含子文件夹）链接总数 */
export function folderLinkCount(state: any, folderId: string): number {
  const ids = new Set([folderId, ...descendantIds(state.categories || [], folderId)]);
  return (state.links || []).filter((l: any) => l.folderId && ids.has(l.folderId)).length;
}

/** 收藏夹视图链接：根（null）=全部；文件夹=该层及子文件夹全部（与 DSH 一致） */
export function linksForBookmarkView(state: any, folderId: string | null): any[] {
  const links = [...(state.links || [])].sort((a: any, b: any) => (a.order ?? 0) - (b.order ?? 0));
  if (folderId === null) return links;
  const ids = new Set([folderId, ...descendantIds(state.categories || [], folderId)]);
  return links.filter((l: any) => l.folderId && ids.has(l.folderId));
}

function chevronHtml(action: string, id: string, collapsed: boolean, locale: PanelLocale, hasChildren: boolean): string {
  const t = panelT(locale);
  if (!hasChildren) return `<span class="pb-cat-expand is-leaf">${iconSvg("chevronRight", 12)}</span>`;
  return `<span class="pb-cat-expand${collapsed ? "" : " open"}" role="button" tabindex="0" data-action="${action}" data-id="${escapeHtml(id)}" aria-expanded="${!collapsed}" aria-label="${collapsed ? t("expand") : t("collapse")}" title="${collapsed ? t("expand") : t("collapse")}">${iconSvg("chevronRight", 12)}</span>`;
}

/**
 * 分类栏：railCategories 排序 + parentId 缩进 + 展开/收起 + url 链接分类外链；
 * 预置分类后「图像提示词」外链；底部最近删除 / 新建分类 / 浏览器收藏夹区。
 */
export function categoryRailHtml(state: any, activeId: string, opts: CategoryRailOpts = {}): string {
  const locale = localeOf(opts);
  const t = panelT(locale);
  const collapsed = new Set(opts.collapsedIds || []);
  const cats = railCategories(state);
  const byId = new Map((state.categories || []).map((c: any) => [c.id, c]));
  const hasChildren = (id: string) =>
    (state.categories || []).some((c: any) => c.parentId === id && c.kind !== "bookmark-folder");
  const ancestorCollapsed = (cat: any): boolean => {
    let cur = cat;
    const seen = new Set<string>();
    while (cur?.parentId && byId.has(cur.parentId) && !seen.has(cur.id)) {
      seen.add(cur.id);
      if (collapsed.has(cur.parentId)) return true;
      cur = byId.get(cur.parentId);
    }
    return false;
  };
  const countOf = (cat: any): number => {
    if (cat.builtin === "all") return state.cards.filter((c: any) => !c.deletedAt).length;
    const ids = new Set([cat.id, ...descendantIds(state.categories || [], cat.id)]);
    return state.cards.filter((c: any) => !c.deletedAt && ids.has(c.categoryId)).length;
  };

  // 「图像提示词」固定在最后一个预置分类（含其子级）之后；无预置时在快捷区之后
  const primarySubtree = new Set<string>();
  for (const c of state.categories || []) {
    if (c.builtin === "primary") {
      primarySubtree.add(c.id);
      for (const id of descendantIds(state.categories || [], c.id)) primarySubtree.add(id);
    }
  }
  let externalAfter = -1;
  cats.forEach((c: any, i: number) => {
    if (primarySubtree.has(c.id)) externalAfter = i;
  });
  if (externalAfter < 0) externalAfter = cats.findIndex((c: any) => c.builtin === "quick");
  const externalHtml = `<a class="pb-cat pb-cat-external" href="${IMAGE_PROMPTS_URL}" target="_blank" rel="noopener noreferrer" title="${IMAGE_PROMPTS_URL}">
      <span class="pb-cat-expand is-leaf">${iconSvg("chevronRight", 12)}</span>
      <span class="pb-cat-name">${escapeHtml(t("imagePrompts"))}</span>
      <span class="pb-cat-ext">${iconSvg("external", 12)}</span>
    </a>`;

  const rows: string[] = [];
  cats.forEach((cat: any, i: number) => {
    if (!ancestorCollapsed(cat)) {
      const depth = categoryDepth(cat, state.categories);
      const url = safeCategoryUrl(cat);
      const active = opts.bookmarkFolderId === undefined && !opts.deletedActive && cat.id === activeId;
      const name = categoryName(cat, locale);
      rows.push(`<div class="pb-cat${active ? " active" : ""}" data-action="category" data-id="${escapeHtml(cat.id)}" style="padding-left:${10 + depth * 14}px" title="${escapeHtml(name)}">
        ${chevronHtml("cat-toggle", cat.id, collapsed.has(cat.id), locale, hasChildren(cat.id))}
        <span class="pb-cat-name">${escapeHtml(name)}</span>
        ${url ? `<a class="pb-cat-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(t("openCategoryLink"))}" data-action="cat-link">${iconSvg("external", 12)}</a>` : ""}
        <span class="pb-cat-count">${countOf(cat)}</span>
      </div>`);
    }
    if (i === externalAfter) rows.push(externalHtml);
  });
  if (externalAfter < 0 || externalAfter >= cats.length) rows.push(externalHtml);

  rows.push(`<div class="pb-rail-sep"></div>`);
  rows.push(`<div class="pb-cat${opts.deletedActive ? " active" : ""}" data-action="recent-deleted" title="${escapeHtml(t("recentDeleted"))}">
      <span class="pb-cat-expand is-icon">${iconSvg("clock", 13)}</span>
      <span class="pb-cat-name">${escapeHtml(t("recentDeleted"))}</span>
      <span class="pb-cat-count">${recentlyDeleted(state).length}</span>
    </div>`);
  rows.push(`<div class="pb-cat pb-cat-add" data-action="new-category" title="${escapeHtml(t("newCategory"))}">
      <span class="pb-cat-expand is-icon">${iconSvg("plus", 13)}</span>
      <span class="pb-cat-name">${escapeHtml(t("newCategory"))}</span>
    </div>`);

  // 底部「浏览器收藏夹」：设置可隐藏、根节点可收起、文件夹多级展开/收起
  const folders = (state.categories || []).filter((c: any) => c.kind === "bookmark-folder");
  const links = state.links || [];
  if (!opts.bookmarksHidden && (folders.length || links.length)) {
    const rootCollapsed = Boolean(opts.bookmarksCollapsed);
    rows.push(`<div class="pb-rail-sep"></div>`);
    rows.push(`<div class="pb-cat pb-bookmark-root${opts.bookmarkFolderId === null ? " active" : ""}" data-action="bookmarks-root" title="${escapeHtml(t("bookmarks"))}">
        <span class="pb-cat-expand${rootCollapsed ? "" : " open"}" role="button" tabindex="0" data-action="bookmarks-toggle" aria-expanded="${!rootCollapsed}" aria-label="${rootCollapsed ? t("expand") : t("collapse")}" title="${rootCollapsed ? t("expand") : t("collapse")}">${iconSvg("chevronRight", 12)}</span>
        <span class="pb-cat-expand is-icon">${iconSvg("bookmark", 13)}</span>
        <span class="pb-cat-name">${escapeHtml(t("bookmarks"))}</span>
        <span class="pb-cat-count">${links.length}</span>
      </div>`);
    if (!rootCollapsed) {
      const childrenOf = (parentId: string | undefined) =>
        folders
          .filter((c: any) => (c.parentId || undefined) === parentId)
          .sort((a: any, b: any) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name));
      const renderFolder = (folder: any, depth: number): void => {
        const children = childrenOf(folder.id);
        const isCollapsed = collapsed.has(folder.id);
        rows.push(`<div class="pb-cat pb-bookmark-folder${opts.bookmarkFolderId === folder.id ? " active" : ""}" data-action="bookmark-folder" data-id="${escapeHtml(folder.id)}" style="padding-left:${10 + depth * 14}px" title="${escapeHtml(folder.name)}">
          ${chevronHtml("folder-toggle", folder.id, isCollapsed, locale, children.length > 0)}
          <span class="pb-cat-expand is-icon">${iconSvg("folder", 13)}</span>
          <span class="pb-cat-name">${escapeHtml(folder.name)}</span>
          <span class="pb-cat-count">${folderLinkCount(state, folder.id)}</span>
        </div>`);
        if (!isCollapsed) for (const child of children) renderFolder(child, depth + 1);
      };
      for (const folder of childrenOf(undefined)) renderFolder(folder, 0);
    }
  }
  return rows.join("");
}

/** 收藏快捷区：快捷区卡片横向 chips（quickCards 排序口径与插件一致） */
export function quickStripHtml(state: any, opts: ViewOpts = {}): string {
  const locale = localeOf(opts);
  const t = panelT(locale);
  const cards = quickCards(state).slice(0, 12);
  if (!cards.length) return "";
  return `<div class="pb-quick"><span class="pb-quick-label">${escapeHtml(t("quick"))}</span>${cards
    .map(
      (c: any) =>
        `<button class="pb-chip" data-action="fill" data-id="${escapeHtml(c.id)}" title="${escapeHtml(previewText(localizedCardPrompt(c, locale, state.cards), 80))}">${escapeHtml(cardTitle(c, locale, state.cards))}</button>`,
    )
    .join("")}</div>`;
}

/** 标签筛选 chips：多标签 AND 点选切换，已选高亮、可一键清除 */
export function tagChipsHtml(
  tags: string[],
  activeTag: string | string[] | Set<string>,
  opts: ViewOpts = {},
): string {
  const locale = localeOf(opts);
  const t = panelT(locale);
  const selected = new Set(
    typeof activeTag === "string" ? (activeTag ? [activeTag] : []) : [...activeTag],
  );
  if (!tags.length && !selected.size) return "";
  const chips = tags
    .map(
      (tag) =>
        `<button class="pb-tag${selected.has(tag) ? " active" : ""}" data-action="tag" data-tag="${escapeHtml(tag)}" aria-pressed="${selected.has(tag)}">${escapeHtml(tag)}</button>`,
    )
    .join("");
  const clear = selected.size
    ? `<button class="pb-tag pb-tag-clear" data-action="tags-clear" title="${escapeHtml(t("tagsSelected", { count: selected.size }))}">${escapeHtml(t("clearTags"))} ×</button>`
    : "";
  return `<div class="pb-tags">${chips}${clear}</div>`;
}

export interface CardListOptions extends ViewOpts {
  insertLabel: string; // content script: 填入；popup: 复制
  favoriteIds: Set<string>; // 已收藏源卡 id 集合
  /** 批量模式：显示复选框，点卡片切换选择 */
  batchMode?: boolean;
  selectedIds?: Set<string>;
  /** 窗口化（A5）：只渲染前 limit 张，底部提示滚动加载；缺省全量 */
  limit?: number;
  /** 键盘选卡高亮下标（B8，-1/缺省无高亮） */
  activeIndex?: number;
}

/**
 * 卡片列表：标题/徽标/标签/正文预览 + 预览/收藏/编辑。单击卡片即填入
 * （有变量进变量界面、无变量直接填入，v3.3 删旧填入/追加按钮；追加在变量/预览底部）。
 * 外层 .pb-swipe 承载滑动操作背景（右滑露收藏、左滑露编辑/删除），
 * 位移与执行判定在 panel.ts，纯判定函数见 swipeOutcome。
 */
export function cardListHtml(state: any, cards: any[], opts: CardListOptions): string {
  const locale = localeOf(opts);
  const t = panelT(locale);
  if (!cards.length) return `<div class="pb-empty">${escapeHtml(t("emptyCards"))}</div>`;
  // 热点优化：源卡索引一次建成，本地化标题/正文只传 [卡, 源卡]，
  // 避免每卡在全库线性查找（500 卡渲染 O(n²)→O(n)）。
  const byId = new Map<string, any>((state.cards || []).map((c: any) => [c.id, c]));
  const scopeOf = (c: any) => (c.sourceCardId && byId.has(c.sourceCardId) ? [c, byId.get(c.sourceCardId)] : [c]);
  const total = cards.length;
  const shown = opts.limit === undefined ? cards : cards.slice(0, Math.max(0, opts.limit));
  const footer = shown.length < total
    ? `<div class="pb-window-more" data-window-more>${escapeHtml(t("windowMore", { shown: shown.length, total }))}</div>`
    : "";
  return shown
    .map((c: any, index: number) => {
      const fav = c.categoryId === "cat_quick" || opts.favoriteIds.has(c.id);
      const badges = [...cardBadges(c, locale), ...cardTags(c, locale, state.categories)].slice(0, 4);
      const title = cardTitle(c, locale, scopeOf(c));
      const selected = Boolean(opts.selectedIds?.has(c.id));
      const eid = escapeHtml(c.id); // 热点：同卡 id 转义一次复用（原每卡 9 次）
      const etitle = escapeHtml(title);
      return `<div class="pb-swipe" data-id="${eid}">
        <div class="pb-swipe-bg pb-swipe-left"><button class="pb-swipe-action fav" data-action="favorite" data-id="${eid}">${iconSvg("heart", 16)}<span>${escapeHtml(fav ? t("unfavorite") : t("favorite"))}</span></button></div>
        <div class="pb-swipe-bg pb-swipe-right"><button class="pb-swipe-action edit" data-action="edit" data-id="${eid}">${iconSvg("pencil", 16)}<span>${escapeHtml(t("edit"))}</span></button><button class="pb-swipe-action danger" data-action="delete" data-id="${eid}">${iconSvg("trash", 16)}<span>${escapeHtml(t("delete"))}</span></button></div>
        <div class="pb-card${selected ? " is-selected" : ""}${index === opts.activeIndex ? " is-active" : ""}" data-id="${eid}" data-index="${index}"${index === opts.activeIndex ? ' aria-current="true"' : ""}>
        <div class="pb-card-head">
          ${opts.batchMode ? `<input type="checkbox" class="pb-batch-check" data-action="batch-toggle" data-id="${eid}" aria-label="${escapeHtml(t("selectCard"))}"${selected ? " checked" : ""}>` : ""}
          ${c.conflictOf ? `<span class="pb-conflict-dot" title="同步冲突另存版：与原卡内容不同，请保留一份后删除另一份" aria-label="同步冲突另存版"></span>` : ""}
          <button class="pb-card-title" data-action="${opts.batchMode ? "batch-toggle" : "fill"}" data-id="${eid}" title="${etitle}">${etitle}</button>
          <button class="pb-icon${fav ? " fav" : ""}" data-action="favorite" data-id="${eid}" title="${escapeHtml(fav ? t("unfavorite") : t("favorite"))}">${fav ? "♥" : "♡"}</button>
          <button class="pb-icon" data-action="preview" data-id="${eid}" title="${escapeHtml(t("preview"))}" aria-label="${escapeHtml(t("preview"))}">${iconSvg("eye", 16)}</button>
          <button class="pb-icon" data-action="edit" data-id="${eid}" title="${escapeHtml(t("edit"))}" aria-label="${escapeHtml(t("edit"))}">${iconSvg("pencil", 14)}</button>
        </div>
        ${badges.length ? `<div class="pb-badges">${badges.map((b: string) => `<span class="pb-badge">${escapeHtml(b)}</span>`).join("")}</div>` : ""}
        <div class="pb-card-body" data-action="${opts.batchMode ? "batch-toggle" : "fill"}" data-id="${eid}">${escapeHtml(previewText(localizedCardPrompt(c, locale, scopeOf(c)), 140))}</div>
        </div>
      </div>`;
    })
    .join("") + footer;
}

/** 收藏夹链接列表：地球图标 + 标题 + 域名，点击新窗口打开；搜索结果带 🔗 标记 */
export function linkListHtml(links: any[], opts: ViewOpts & { search?: boolean } = {}): string {
  const locale = localeOf(opts);
  const t = panelT(locale);
  if (!links.length) return `<div class="pb-empty">${escapeHtml(t("emptyLinks"))}</div>`;
  return links
    .map(
      (l: any) => `<div class="pb-link" data-action="open-link" data-id="${escapeHtml(l.id)}" data-url="${escapeHtml(l.url)}" title="${escapeHtml(l.url)}" role="button" tabindex="0">
        <span class="pb-link-globe">${iconSvg("globe", 16)}</span>
        <span class="pb-link-main"><span class="pb-link-title">${escapeHtml(l.title)}</span><span class="pb-link-domain">${escapeHtml(linkDomain(l.url))}</span></span>
        ${opts.search ? `<span class="pb-link-mark" aria-hidden="true">🔗</span>` : `<span class="pb-link-ext">${iconSvg("external", 13)}</span>`}
      </div>`,
    )
    .join("");
}

/** 批量操作栏（批量模式开启时置于列表上方） */
export function batchBarHtml(count: number, opts: ViewOpts = {}): string {
  const t = panelT(localeOf(opts));
  const disabled = count ? "" : " disabled";
  return `<div class="pb-batch-bar">
    <span class="pb-batch-count">${escapeHtml(t("batchSelected", { count }))}</span>
    <button class="pb-btn" data-action="batch-move"${disabled}>${escapeHtml(t("batchMove"))}</button>
    <button class="pb-btn" data-action="batch-tag"${disabled}>${escapeHtml(t("batchTag"))}</button>
    <button class="pb-btn" data-action="batch-export"${disabled}>${escapeHtml(t("batchExport"))}</button>
    <button class="pb-btn danger" data-action="batch-delete"${disabled}>${escapeHtml(t("batchDelete"))}</button>
    <button class="pb-btn" data-action="batch-exit">${escapeHtml(t("batchDone"))}</button>
  </div>`;
}

/** 变量填充表单：默认值预填、单选自定义下拉、系统宏说明（解析口径来自 client/logic parseVariables） */
export function variableFormHtml(
  card: any,
  specs: Array<{ name: string; kind: string; defaultValue?: string; options?: string[]; required?: boolean }>,
  remembered: Record<string, string>,
  prompt = "",
  opts: ViewOpts & { insertLabel?: string; title?: string } = {},
): string {
  const locale = localeOf(opts);
  const t = panelT(locale);
  const fields = specs
    .map((spec) => {
      const value = remembered[spec.name] ?? spec.defaultValue ?? "";
      if (spec.kind === "choice" && spec.options?.length) {
        return `<div class="pb-field"><span>${escapeHtml(spec.name)}${spec.required ? ` <span class="pb-required" title="${escapeHtml(t("requiredMark"))}">*</span>` : ""}</span>${dropdownHtml({
          selectAttrs: `data-var="${escapeHtml(spec.name)}"`,
          value: value || spec.options[0],
          options: spec.options.map((o) => ({ value: o, label: o })),
        })}</div>`;
      }
      return `<label class="pb-field"><span>${escapeHtml(spec.name)}${spec.required ? ` <span class="pb-required" title="${escapeHtml(t("requiredMark"))}">*</span>` : ""}</span><input data-var="${escapeHtml(spec.name)}"${spec.required ? ' data-required="1"' : ""} value="${escapeHtml(value)}" placeholder="${spec.defaultValue ? escapeHtml(t("varDefault", { value: spec.defaultValue })) : escapeHtml(t("varPlaceholder"))}"></label>`;
    })
    .join("");
  return `<div class="pb-sheet" data-sheet="vars">
    ${sheetHeadHtml(escapeHtml(t("fillVars", { title: opts.title || card.title })), locale)}
    ${fields}
    <div class="pb-note">${escapeHtml(t("macroNote"))}</div>
    <div class="pb-var-preview-label">${escapeHtml(t("insertPreview"))}</div>
    <div class="pb-var-preview" data-var-preview aria-live="polite">${variablePreviewHtml(prompt, initialVarValues(specs, remembered))}</div>
    <div class="pb-sheet-actions">
      <button class="pb-btn" data-action="fill-raw" data-id="${escapeHtml(card.id)}">${escapeHtml(t("fillRaw"))}</button>
      <button class="pb-btn" data-action="vars-append" data-id="${escapeHtml(card.id)}">${escapeHtml(t("append"))}</button>
      <button class="pb-btn primary" data-action="vars-fill" data-id="${escapeHtml(card.id)}">${escapeHtml(opts.insertLabel || (locale === "en" ? "Insert" : "填入"))}</button>
    </div>
  </div>`;
}

export interface PreviewOpts extends ViewOpts {
  /** 上次追加/替换选择（ui.lastPreviewInsertMode），决定底部按钮高亮 */
  lastInsertMode?: "replace" | "append";
  /** 初始正文（默认本地化正文）；与原文不同视为已修改 */
  draft?: string;
}

/**
 * 预览页（可编辑正文 + 保存三选一）：
 * 正文改动后出现保存方式单选（本次有效默认高亮/覆盖保存/另存为新卡）与未保存红点；
 * 底部取消/追加/替换，追加/替换高亮跟随上次选择。全程不弹变量填写、原文占位填入。
 */
export function previewHtml(state: any, card: any, insertLabel: string, opts: PreviewOpts = {}): string {
  const locale = localeOf(opts);
  const t = panelT(locale);
  const original = localizedCardPrompt(card, locale, state.cards);
  const draft = opts.draft ?? original;
  const dirty = draft !== original;
  const appendPrimary = opts.lastInsertMode === "append";
  const radio = (value: string, label: string, checked: boolean) =>
    `<label class="pb-save-option${checked ? " is-checked" : ""}"><input type="radio" name="pb-preview-save" value="${value}"${checked ? " checked" : ""}><span>${escapeHtml(label)}</span></label>`;
  return `<div class="pb-sheet" data-sheet="preview">
    ${sheetHeadHtml(`${escapeHtml(cardTitle(card, locale, state.cards))}<span class="pb-dirty-dot" data-preview-dirty title="${escapeHtml(t("previewDirty"))}"${dirty ? "" : " hidden"}></span>`, locale)}
    <textarea class="pb-preview-edit" id="pb-preview-text" rows="10" aria-label="${escapeHtml(t("fieldPrompt"))}">${escapeHtml(draft)}</textarea>
    <div class="pb-char-count" data-char-count aria-live="polite">${escapeHtml(t("charCount", { chars: charCount(draft), tokens: estimateTokens(draft) }))}</div>
    <div class="pb-save-modes" data-preview-save-modes${dirty ? "" : " hidden"}>
      ${radio("once", t("previewSaveOnce"), true)}
      ${radio("overwrite", t("previewSaveOverwrite"), false)}
      ${radio("saveAs", t("previewSaveAs"), false)}
    </div>
    <div class="pb-sheet-actions">
      <button class="pb-btn" data-action="edit" data-id="${escapeHtml(card.id)}">${escapeHtml(t("edit"))}</button>
      <button class="pb-btn${appendPrimary ? " primary" : ""}" data-action="preview-append" data-id="${escapeHtml(card.id)}">${escapeHtml(t("append"))}</button>
      <button class="pb-btn${appendPrimary ? "" : " primary"}" data-action="preview-replace" data-id="${escapeHtml(card.id)}">${escapeHtml(insertLabel)}</button>
    </div>
  </div>`;
}

export interface EditorOpts extends ViewOpts {
  /** 预填（另存为新卡时带改后正文/原标题/原分类） */
  prefill?: { title?: string; prompt?: string; categoryId?: string };
}

/** 新建/编辑表单：分类下拉层级缩进 + AI提示词格式（本地模板）按钮 */
export function editorHtml(state: any, card: any | null, opts: EditorOpts = {}): string {
  const locale = localeOf(opts);
  const t = panelT(locale);
  const catOptions = categorySelectOptions(state, locale).map((o) => ({
    value: o.value,
    label: o.label,
  }));
  const categoryValue =
    opts.prefill?.categoryId || card?.categoryId || catOptions[0]?.value || "";
  const manual = card?.manualVars;
  const manualValue = manual === true ? "true" : manual === false ? "false" : "auto";
  const title = opts.prefill?.title ?? (card ? cardTitle(card, locale, state.cards) : "");
  const prompt = opts.prefill?.prompt ?? (card ? localizedCardPrompt(card, locale, state.cards) : "");
  return `<div class="pb-sheet" data-sheet="editor">
    ${sheetHeadHtml(escapeHtml(card ? t("editCard") : t("newCardTitle")), locale)}
    <label class="pb-field"><span>${escapeHtml(t("fieldTitle"))}</span><input id="pb-edit-title" value="${escapeHtml(title)}" placeholder="${escapeHtml(t("titleRequired"))}"></label>
    <div class="pb-field"><span>${escapeHtml(t("fieldCategory"))}</span>${dropdownHtml({ id: "pb-edit-category", value: categoryValue, options: catOptions })}</div>
    <label class="pb-field"><span>${escapeHtml(t("fieldTags"))}</span><input id="pb-edit-tags" value="${escapeHtml((card ? cardTags(card, locale, state.categories) : []).join(", "))}" placeholder="${escapeHtml(t("tagsPlaceholder"))}"></label>
    <label class="pb-field"><span>${escapeHtml(t("fieldPrompt"))}</span><textarea id="pb-edit-prompt" rows="8" placeholder="${escapeHtml(t("promptPlaceholder"))}">${escapeHtml(prompt)}</textarea><span class="pb-char-count" data-char-count aria-live="polite">${escapeHtml(t("charCount", { chars: charCount(prompt), tokens: estimateTokens(prompt) }))}</span></label>
    <div class="pb-polish-row">
      <button class="pb-btn" data-action="polish">${escapeHtml(t("polish"))}</button>
      <span class="pb-note">${escapeHtml(t("polishNote"))}</span>
    </div>
    <div class="pb-field"><span>${escapeHtml(t("fieldManualVars"))}</span>${dropdownHtml({
      id: "pb-edit-manual",
      value: manualValue,
      options: [
        { value: "auto", label: t("manualAuto") },
        { value: "true", label: t("manualAlways") },
        { value: "false", label: t("manualNever") },
      ],
    })}</div>
    <div class="pb-sheet-actions">
      ${card ? `<button class="pb-btn danger" data-action="delete" data-id="${escapeHtml(card.id)}">${escapeHtml(t("delete"))}</button>` : ""}
      <button class="pb-btn primary" data-action="save" data-id="${escapeHtml(card?.id || "")}">${escapeHtml(t("save"))}</button>
    </div>
  </div>`;
}

export interface CategoryEditorOpts extends ViewOpts {
  /** 新建子分类时的父级 */
  parentId?: string;
}

/** 分类可否删除：内置快捷/全部/新导入不可删，预置 primary 与自定义可删 */
export function categoryDeletable(cat: any): boolean {
  return Boolean(cat) && cat.kind !== "bookmark-folder" &&
    cat.builtin !== "quick" && cat.builtin !== "all" && cat.builtin !== "import";
}

/** 分类编辑 sheet：名称 / 父级下拉（层级缩进）/ 链接 url / 删除；cat=null 为新建 */
export function categoryEditorHtml(state: any, cat: any | null, opts: CategoryEditorOpts = {}): string {
  const locale = localeOf(opts);
  const t = panelT(locale);
  const exclude = new Set<string>();
  if (cat) {
    exclude.add(cat.id);
    for (const id of descendantIds(state.categories || [], cat.id)) exclude.add(id);
  }
  const parentOptions = [
    { value: "", label: t("parentTop") },
    ...categorySelectOptions(state, locale, { excludeIds: exclude })
      .filter((o) => {
        const c = (state.categories || []).find((x: any) => x.id === o.value);
        return c && (!c.builtin || c.builtin === "primary");
      })
      .map((o) => ({ value: o.value, label: o.label })),
  ];
  const parentValue = cat ? cat.parentId || "" : opts.parentId || "";
  const isPreset = cat?.builtin === "primary";
  const title = cat ? t("editCategory") : opts.parentId ? t("newSubCategoryTitle") : t("newCategoryTitle");
  return `<div class="pb-sheet" data-sheet="category-editor">
    ${sheetHeadHtml(escapeHtml(title), locale)}
    <label class="pb-field"><span>${escapeHtml(t("fieldCatName"))}</span><input id="pb-cat-name" value="${escapeHtml(cat ? categoryName(cat, locale) : "")}" placeholder="${escapeHtml(t("titleRequired"))}"></label>
    <div class="pb-field"><span>${escapeHtml(t("fieldParent"))}</span>${
      isPreset
        ? `<div class="pb-note">${escapeHtml(t("catPresetParentNote"))}</div><select id="pb-cat-parent" hidden><option value="${escapeHtml(parentValue)}" selected></option></select>`
        : dropdownHtml({ id: "pb-cat-parent", value: parentValue, options: parentOptions })
    }</div>
    <label class="pb-field"><span>${escapeHtml(t("fieldCatUrl"))}</span><input id="pb-cat-url" value="${escapeHtml(cat?.url || "")}" placeholder="${escapeHtml(t("catUrlPlaceholder"))}"></label>
    <div class="pb-form-error" data-cat-error hidden></div>
    <div class="pb-sheet-actions">
      ${cat && categoryDeletable(cat) ? `<button class="pb-btn danger" data-action="cat-delete" data-id="${escapeHtml(cat.id)}">${escapeHtml(t("delete"))}</button>` : ""}
      <button class="pb-btn primary" data-action="cat-save" data-id="${escapeHtml(cat?.id || "")}">${escapeHtml(t("save"))}</button>
    </div>
  </div>`;
}

/** 选分类 sheet（卡片移动 / 批量移动共用）：自定义下拉 + 确认 */
export function categoryPickerHtml(
  state: any,
  opts: ViewOpts & { title: string; confirmAction: string; cardId?: string; currentCategoryId?: string },
): string {
  const locale = localeOf(opts);
  const t = panelT(locale);
  const options = categorySelectOptions(state, locale).map((o) => ({ value: o.value, label: o.label }));
  return `<div class="pb-sheet" data-sheet="category-picker">
    ${sheetHeadHtml(escapeHtml(opts.title), locale)}
    <div class="pb-field"><span>${escapeHtml(t("fieldCategory"))}</span>${dropdownHtml({
      id: "pb-pick-category",
      value: opts.currentCategoryId || options[0]?.value || "",
      options,
    })}</div>
    <div class="pb-sheet-actions">
      <button class="pb-btn primary" data-action="${escapeHtml(opts.confirmAction)}" data-id="${escapeHtml(opts.cardId || "")}">${escapeHtml(t("confirmMove"))}</button>
    </div>
  </div>`;
}

/** 最近删除 sheet：标题/删除时间/剩余天数（90 天）/恢复/彻底删除/清空 */
export function recentDeletedHtml(state: any, opts: ViewOpts & { now?: number } = {}): string {
  const locale = localeOf(opts);
  const t = panelT(locale);
  const now = opts.now ?? Date.now();
  const deleted = recentlyDeleted(state);
  const rows = deleted.length
    ? deleted
        .map(
          (c: any) => `<div class="pb-deleted-row" data-id="${escapeHtml(c.id)}">
            <div class="pb-deleted-main">
              <div class="pb-deleted-title">${escapeHtml(cardTitle(c, locale, state.cards))}</div>
              <div class="pb-deleted-meta">${escapeHtml(t("deletedAt", { time: formatTime(c.deletedAt || 0, locale) }))} · ${escapeHtml(t("remainingDays", { days: remainingDays(c.deletedAt || 0, now) }))}</div>
            </div>
            <button class="pb-btn" data-action="restore" data-id="${escapeHtml(c.id)}">${escapeHtml(t("restore"))}</button>
            <button class="pb-btn danger" data-action="purge" data-id="${escapeHtml(c.id)}">${escapeHtml(t("purge"))}</button>
          </div>`,
        )
        .join("")
    : `<div class="pb-empty">${escapeHtml(t("emptyDeleted"))}</div>`;
  return `<div class="pb-sheet" data-sheet="recent-deleted">
    ${sheetHeadHtml(escapeHtml(t("recentDeleted")), locale)}
    <div class="pb-note">${escapeHtml(t("deletedNote"))}</div>
    ${rows}
    <div class="pb-sheet-actions">
      ${deleted.length ? `<button class="pb-btn danger" data-action="clear-deleted">${escapeHtml(t("clearDeleted"))}</button>` : ""}
    </div>
  </div>`;
}

export interface SettingsOpts extends ViewOpts {
  bookmarksHidden?: boolean;
  snapshots?: Array<{ id: string; at: number }>;
  version?: string;
  /** 通用：点击外部关闭 */
  closeOnOutside?: boolean;
  /** 外观：入口形态 */
  entryMode?: "icon-text" | "icon-only";
  /** 站点：默认 7 站点开关状态 */
  sites?: Array<{ id: string; name: string; enabled: boolean }>;
  /** 站点：已授权自定义域名 */
  customSites?: string[];
  /** 设置搜索框预填（开关切换重渲染时保留查询与过滤） */
  searchQuery?: string;
  /** 当前页面主机名（可「在当前网站启用」时给出） */
  currentHost?: string;
  /** 自定义域名输入框预填（授权页跳转带入） */
  prefillCustomHost?: string;
  /** 卡片同步（v3.4）：状态点/说明/配对状态/GitHub 备份配置（令牌不回显明文到 value 之外） */
  sync?: {
    color: "green" | "yellow" | "red" | "gray";
    message: string;
    paired: boolean;
    dshBaseUrl: string;
    githubEnabled: boolean;
    githubOwner: string;
    githubRepo: string;
    hasGithubToken: boolean;
    /** 上次成功同步时间（ms，0=从未） */
    lastSyncAt?: number;
  };
  /** 已展开的折叠区 id（重渲染/重开设置保留，v3.5.1） */
  expandedFolds?: string[];
  /** 输入与填入（B1/C7）：内联唤起开关/触发词、Profile 前缀、重复卡检测 */
  inlineEnabled?: boolean;
  inlineTrigger?: string;
  profileEnabled?: boolean;
  profilePrefix?: string;
  duplicateCheck?: boolean;
}

/**
 * 设置搜索匹配：查询按空白分词，全部命中（AND）才算匹配；空查询全匹配。
 * haystack 由调用方拼 data-search 关键词 + 可见文本（已小写化亦可，内部统一小写）。
 */
export function settingsItemMatches(query: string, haystack: string): boolean {
  const tokens = String(query || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return true;
  const hay = String(haystack || "").toLowerCase();
  return tokens.every((token) => hay.includes(token));
}

/**
 * 同步状态展示守卫：GitHub 备份关时绝不显示 GitHub 已同步的假成功——
 * 历史 lastMessage 若是 GitHub 成功文案，降级为中性等待文案且状态点不绿；
 * 未配对且 GitHub 关时灰点。本地直连的真实成功（已配对）保留绿点，
 * 但文案后明确标注 GitHub 备份已关闭，避免误读为双通道都同步了。
 */
export function syncDisplayState(
  sync: SettingsOpts["sync"],
  locale: PanelLocale,
): { color: "green" | "yellow" | "red" | "gray"; message: string } {
  const en = locale === "en";
  const paired = Boolean(sync?.paired);
  const githubEnabled = Boolean(sync?.githubEnabled);
  const raw = String(sync?.message || "");
  const githubOffNote = en ? "GitHub backup is off" : "GitHub 备份已关闭";
  if (!paired && !githubEnabled) {
    return {
      color: "gray",
      message: `${en ? "Not paired yet" : "尚未配对"} · ${githubOffNote}`,
    };
  }
  if (!githubEnabled && /github/i.test(raw)) {
    return {
      color: "yellow",
      message: `${en ? "Paired, waiting to sync" : "已配对，等待同步"} · ${githubOffNote}`,
    };
  }
  const message = raw || (paired ? (en ? "Paired, waiting to sync" : "已配对，等待同步") : en ? "Not paired yet" : "尚未配对");
  return {
    color: sync?.color || "gray",
    message: githubEnabled ? message : `${message} · ${githubOffNote}`,
  };
}

/** 设置搜索的纯逻辑模型（panel.ts 从 DOM 建模后调用，可单测/属性测） */
export interface SettingsSearchItemModel {
  key: string;
  group: string;
  /** 所属折叠区 id（折叠体内项） */
  fold?: string;
  /** 本项是某折叠区的折叠头 */
  foldHead?: string;
  haystack: string;
}

/**
 * 设置搜索计划：命中折叠体内项时自动展开该折叠区并高亮命中项；
 * 折叠头/组标题命中则整区/整组显示。空查询全显示、不强制展开
 * （调用方据此恢复用户原折叠状态）。
 */
export function planSettingsSearch(
  items: SettingsSearchItemModel[],
  query: string,
  groupTitles: Record<string, string>,
): { visible: string[]; expandedFolds: string[]; highlighted: string[] } {
  const q = String(query || "").trim();
  if (!q) {
    return { visible: items.map((i) => i.key), expandedFolds: [], highlighted: [] };
  }
  const groupMatch = new Map<string, boolean>();
  for (const item of items) {
    if (!groupMatch.has(item.group)) {
      groupMatch.set(item.group, settingsItemMatches(q, groupTitles[item.group] || ""));
    }
  }
  const direct = new Map<string, boolean>();
  for (const item of items) direct.set(item.key, settingsItemMatches(q, item.haystack));
  const foldHeadHit = new Set<string>();
  for (const item of items) {
    if (item.foldHead && (direct.get(item.key) || groupMatch.get(item.group))) {
      foldHeadHit.add(item.foldHead);
    }
  }
  const visible = new Set<string>();
  const expanded = new Set<string>();
  for (const item of items) {
    const show = Boolean(
      direct.get(item.key)
      || groupMatch.get(item.group)
      || (item.fold && foldHeadHit.has(item.fold)),
    );
    if (show) {
      visible.add(item.key);
      if (item.fold) expanded.add(item.fold);
    }
  }
  // 折叠体内有可见项时折叠头必须可见（否则展开了也找不到入口）
  for (const item of items) {
    if (item.foldHead && expanded.has(item.foldHead)) visible.add(item.key);
  }
  return {
    visible: items.filter((i) => visible.has(i.key)).map((i) => i.key),
    expandedFolds: [...expanded],
    highlighted: items.filter((i) => direct.get(i.key) && !i.foldHead).map((i) => i.key),
  };
}

/**
 * 设置 sheet（v3.5.1 简化：同步卡置顶 + 通用/数据/关于，邮件并入数据）：
 * 一级 ≤15 行（默认态），低频项折叠（站点/快照/高级/危险区），
 * GitHub 输入框开关开才展开，DSH 地址默认藏高级、非默认才显一级；
 * 说明文字收副标题/折叠区。功能不删，搜索命中折叠项自动展开高亮
 * （planSettingsSearch + panel.ts applySettingsSearch）。
 */
export function settingsHtml(opts: SettingsOpts = {}): string {
  const locale = localeOf(opts);
  const t = panelT(locale);
  const snapshots = opts.snapshots || [];
  const expanded = new Set(opts.expandedFolds || []);
  const item = (
    keywords: string,
    html: string,
    o: { level?: number; fold?: string; foldHead?: string } = {},
  ) =>
    `<div class="pb-setting-item" data-setting-item data-level="${o.level || 1}"${
      o.fold ? ` data-fold-parent="${o.fold}"` : ""
    }${o.foldHead ? ` data-fold-head="${o.foldHead}"` : ""} data-search="${escapeHtml(keywords.toLowerCase())}">${html}</div>`;
  const group = (id: string, title: string, itemsHtml: string) =>
    `<section class="pb-setting-group" data-setting-group="${id}"><div class="pb-setting-section" data-setting-group-title>${escapeHtml(title)}</div>${itemsHtml}</section>`;
  const fold = (id: string, keywords: string, label: string, value: string, bodyHtml: string) =>
    item(
      keywords,
      `<button class="pb-setting-row pb-fold-head" data-action="toggle-fold" data-id="${id}" aria-expanded="${expanded.has(id)}">
        <span class="pb-setting-label">${escapeHtml(label)}</span>
        ${value ? `<span class="pb-setting-value">${escapeHtml(value)}</span>` : ""}
        <span class="pb-fold-chevron" aria-hidden="true">›</span>
      </button>`,
      { foldHead: id },
    ) + `<div class="pb-fold-body" data-fold-body="${id}"${expanded.has(id) ? "" : " hidden"}>${bodyHtml}</div>`;
  const sub = (text: string) => `<div class="pb-setting-sub">${escapeHtml(text)}</div>`;
  const snapshotRows = snapshots.length
    ? snapshots
        .map(
          (s) => item(
            "备份 快照 backup snapshot 导出 export",
            `<div class="pb-setting-row">
            <span class="pb-setting-label">${escapeHtml(formatTime(s.at, locale))}</span>
            <button class="pb-btn" data-action="backup-export" data-id="${escapeHtml(s.id)}">${escapeHtml(t("backupExport"))} MD</button>
            <button class="pb-btn" data-action="backup-export-json" data-id="${escapeHtml(s.id)}">JSON</button>
            <button class="pb-btn danger" data-action="backup-delete" data-id="${escapeHtml(s.id)}">${escapeHtml(t("delete"))}</button>
          </div>`,
            { level: 2, fold: "snapshots" },
          ),
        )
        .join("")
    : item("备份 快照 backup snapshot", sub(t("backupEmpty")), { level: 2, fold: "snapshots" });
  const langOption = (value: PanelLocale, label: string) =>
    `<button class="pb-segment${locale === value ? " is-active" : ""}" data-action="set-locale" data-locale="${value}" aria-pressed="${locale === value}">${escapeHtml(label)}</button>`;
  // 开关一眼可辨：开关旁固定状态词（开/关、On/Off），不只靠颜色/ knob 位置
  const switchHtml = (action: string, on: boolean, label: string, id = "") =>
    `<span class="pb-switch-wrap"><span class="pb-switch-state${on ? " is-on" : ""}">${escapeHtml(on ? t("switchOn") : t("switchOff"))}</span><button class="pb-switch${on ? " is-on" : ""}" data-action="${action}"${id ? ` data-id="${escapeHtml(id)}"` : ""} role="switch" aria-checked="${on}" aria-label="${escapeHtml(label)}"><span class="pb-switch-knob"></span></button></span>`;
  const entryMode = opts.entryMode === "icon-only" ? "icon-only" : "icon-text";
  const entryOption = (value: string, label: string) =>
    `<button class="pb-segment${entryMode === value ? " is-active" : ""}" data-action="set-entry-mode" data-mode="${value}" aria-pressed="${entryMode === value}">${escapeHtml(label)}</button>`;
  const sites = opts.sites || [];
  const siteRows = sites
    .map(
      (site) => item(
        `站点 site ${site.name}`,
        `<div class="pb-setting-row">
        <span class="pb-setting-label">${escapeHtml(site.name)}</span>
        ${switchHtml("toggle-site", site.enabled, site.name, site.id)}
      </div>`,
        { level: 2, fold: "sites" },
      ),
    )
    .join("");
  const customRows = (opts.customSites || [])
    .map(
      (host) => item(
        `站点 自定义 site custom ${host}`,
        `<div class="pb-setting-row">
        <span class="pb-setting-label">${escapeHtml(host)}</span>
        <button class="pb-btn danger" data-action="remove-custom-site" data-id="${escapeHtml(host)}">${escapeHtml(t("removeSite"))}</button>
      </div>`,
        { level: 2, fold: "sites" },
      ),
    )
    .join("");
  const syncState = syncDisplayState(opts.sync, locale);
  const paired = Boolean(opts.sync?.paired);
  const githubEnabled = Boolean(opts.sync?.githubEnabled);
  const dshBaseUrl = opts.sync?.dshBaseUrl || "http://127.0.0.1:3080";
  const addressNonDefault = dshBaseUrl.replace(/\/+$/, "") !== "http://127.0.0.1:3080";
  const addressItem = (level: number, foldId?: string) => item(
    "dsh 地址 address 本地 local 同步 sync 高级 advanced",
    `<div class="pb-setting-row">
      <span class="pb-setting-label">${escapeHtml(t("dshAddressLabel"))}</span>
      <input class="pb-custom-host" id="pb-sync-base" value="${escapeHtml(dshBaseUrl)}" placeholder="http://127.0.0.1:3080" aria-label="${escapeHtml(t("dshAddressLabel"))}">
    </div>`,
    { level, fold: foldId },
  );
  const pairItem = (level: number, foldId?: string) => item(
    "配对 pair dsh 本地 local 同步 sync 配对码 code",
    `<div class="pb-setting-row">
      <input class="pb-custom-host" id="pb-sync-code" value="" placeholder="${escapeHtml(t("pairCodePlaceholder"))}" aria-label="${escapeHtml(t("pairCodePlaceholder"))}">
      <button class="pb-btn primary" data-action="sync-pair">${escapeHtml(paired ? t("rePairAction") : t("pairAction"))}</button>
    </div>`,
    { level, fold: foldId },
  );

  const sync = group(
    "sync",
    t("syncSection"),
    item(
      "同步 sync 状态 status 配对 pair",
      `<div class="pb-setting-row"><span class="pb-setting-label" data-sync-status>${({ green: "🟢", yellow: "🟡", red: "🔴", gray: "⚪" } as const)[syncState.color]} ${escapeHtml(syncState.message)}</span></div>
    ${sub(locale === "en" ? "Cards only — no settings sync. Your data stays yours; sync needs no server of ours." : "只同步卡片内容，不同步设置。数据在你自己手里，同步不用我的服务器。")}`,
    ) +
      (addressNonDefault ? addressItem(1) : "") +
      (paired
        ? item(
            "同步 sync 立即 now 本地 local",
            `<div class="pb-setting-row">
      <span class="pb-setting-label">${escapeHtml(opts.sync?.lastSyncAt ? t("lastSyncAt", { time: formatTime(opts.sync.lastSyncAt, locale) }) : t("neverSynced"))}</span>
      <button class="pb-btn primary" data-action="sync-now">${escapeHtml(t("syncNow"))}</button>
    </div>`,
          )
        : pairItem(1)) +
      item(
        "github 备份 backup 私有 private token 用户 仓库 owner repo",
        `<div class="pb-setting-row">
      <span class="pb-setting-label">${escapeHtml(t("githubBackupLabel"))}</span>
      ${switchHtml("sync-github-toggle", githubEnabled, "GitHub")}
    </div>
    ${sub(locale === "en" ? "Optional, off by default. Token stays on this device only." : "可选，默认关。Token 只存本机，绝不进同步数据。")}`,
      ) +
      (githubEnabled
        ? item(
            "github 用户 仓库 owner repo 私有 private",
            `<div class="pb-setting-row">
      <input class="pb-custom-host" id="pb-sync-gh-owner" value="${escapeHtml(opts.sync?.githubOwner || "")}" placeholder="${locale === "en" ? "GitHub user" : "GitHub 用户名"}" aria-label="GitHub owner">
      <input class="pb-custom-host" id="pb-sync-gh-repo" value="${escapeHtml(opts.sync?.githubRepo || "")}" placeholder="${locale === "en" ? "Private repo" : "私有仓库名"}" aria-label="GitHub repo">
    </div>`,
          ) +
          item(
            "github token 令牌 保存 save 备份 backup",
            `<div class="pb-setting-row">
      <input class="pb-custom-host" id="pb-sync-gh-token" type="password" value="" placeholder="${opts.sync?.hasGithubToken ? (locale === "en" ? "Token saved (leave blank to keep)" : "Token 已保存（留空不改）") : "GitHub Token"}" aria-label="GitHub Token">
      <button class="pb-btn" data-action="sync-github-save">${locale === "en" ? "Save & back up" : "保存并立即备份"}</button>
    </div>`,
          )
        : "") +
      fold(
        "sync-advanced",
        "高级 advanced 同步 sync 诊断 diagnostic 地址 address 解除配对 unpair",
        t("advancedSection"),
        "",
        (addressNonDefault ? "" : addressItem(2, "sync-advanced")) +
          (paired ? pairItem(2, "sync-advanced") : "") +
          item(
            "同步 诊断 diagnostic 复制 copy 排查",
            `<div class="pb-setting-actions">
      <button class="pb-btn" data-action="sync-copy-diagnostic">${escapeHtml(t("copyDiagnostic"))}</button>
      ${paired ? `<button class="pb-btn danger" data-action="sync-unpair">${escapeHtml(t("unpair"))}</button>` : ""}
    </div>`,
            { level: 2, fold: "sync-advanced" },
          ),
      ),
  );

  const general = group(
    "general",
    t("generalSection"),
    item(
      "语言 language 中文 english",
      `<div class="pb-setting-row">
      <span class="pb-setting-label">${escapeHtml(t("language"))}</span>
      <div class="pb-segmented">${langOption("zh", t("langZh"))}${langOption("en", t("langEn"))}</div>
    </div>`,
    ) +
      item(
        "外观 入口 形态 appearance entry icon 图标 文字",
        `<div class="pb-setting-row">
      <span class="pb-setting-label">${escapeHtml(t("entryModeLabel"))}</span>
      <div class="pb-segmented">${entryOption("icon-text", t("entryIconText"))}${entryOption("icon-only", t("entryIconOnly"))}</div>
    </div>`,
      ) +
      item(
        "点击 外部 关闭 close outside esc 快捷键 shortcut",
        `<div class="pb-setting-row">
      <span class="pb-setting-label">${escapeHtml(t("closeOnOutside"))}</span>
      ${switchHtml("toggle-close-outside", opts.closeOnOutside !== false, t("closeOnOutside"))}
    </div>
    ${sub(t("escNote"))}`,
      ) +
      item(
        "收藏夹 bookmarks 隐藏 hide",
        `<div class="pb-setting-row">
      <span class="pb-setting-label">${escapeHtml(t("hideBookmarks"))}</span>
      ${switchHtml("toggle-bookmarks-hidden", Boolean(opts.bookmarksHidden), t("hideBookmarks"))}
    </div>`,
      ) +
      fold(
        "sites",
        "站点 sites 网站 website 域名 domain 自定义 custom 授权 authorize",
        t("sitesSection"),
        t("sitesEnabled", { on: sites.filter((x) => x.enabled).length, total: sites.length || 7 }),
        siteRows +
          item(
            "自定义 站点 域名 custom site domain 授权 authorize",
            `<div class="pb-setting-row">
      <span class="pb-setting-label">${escapeHtml(t("customSitesLabel"))}</span>
    </div>
    <div class="pb-setting-row">
      <input class="pb-custom-host" id="pb-custom-host" value="${escapeHtml(opts.prefillCustomHost || "")}" placeholder="${escapeHtml(t("customSitePlaceholder"))}" aria-label="${escapeHtml(t("customSitesLabel"))}">
      <button class="pb-btn primary" data-action="add-custom-site">${escapeHtml(t("addCustomSite"))}</button>
    </div>`,
            { level: 2, fold: "sites" },
          ) +
          customRows +
          (opts.currentHost
            ? item(
                `当前 网站 站点 current site ${opts.currentHost}`,
                `<div class="pb-setting-actions"><button class="pb-btn" data-action="add-current-site" data-id="${escapeHtml(opts.currentHost)}">${escapeHtml(t("addCurrentSite"))}（${escapeHtml(opts.currentHost)}）</button></div>`,
                { level: 2, fold: "sites" },
              )
            : "") +
          item(
            "站点 权限 授权 site permission firefox",
            sub(`${t("customSiteNote")} ${t("firefoxSiteNote")}`),
            { level: 2, fold: "sites" },
          ),
      ) +
      fold(
        "general-advanced",
        "高级 advanced 外观 appearance 入口 位置 重置 深色 dark 权限 permission",
        t("advancedSection"),
        "",
        item(
          "内联 唤起 inline trigger 输入框",
          `<div class="pb-setting-row">
        <span class="pb-setting-label">${escapeHtml(t("inlineLabel"))}</span>
        ${switchHtml("toggle-inline", opts.inlineEnabled !== false, t("inlineLabel"))}
      </div>`,
          { level: 2, fold: "general-advanced" },
        ) +
          item(
            "触发词 trigger 内联 inline",
            `<div class="pb-setting-row">
        <span class="pb-setting-label">${escapeHtml(t("inlineTriggerLabel"))}</span>
        <input class="pb-custom-host" id="pb-inline-trigger" value="${escapeHtml(opts.inlineTrigger || "//")}" maxlength="8" aria-label="${escapeHtml(t("inlineTriggerLabel"))}">
      </div>
      ${sub(t("inlineNote"))}`,
            { level: 2, fold: "general-advanced" },
          ) +
          item(
            "profile 前缀 全局 global prefix",
            `<div class="pb-setting-row">
        <span class="pb-setting-label">${escapeHtml(t("profileLabel"))}</span>
        ${switchHtml("toggle-profile", Boolean(opts.profileEnabled), t("profileLabel"))}
      </div>
      <div class="pb-setting-row"><input class="pb-custom-host" id="pb-profile-prefix" value="${escapeHtml(opts.profilePrefix || "")}" placeholder="${escapeHtml(t("profilePlaceholder"))}" aria-label="${escapeHtml(t("profileLabel"))}"></div>`,
            { level: 2, fold: "general-advanced" },
          ) +
          item(
            "重复 duplicate 检测 check 卡片",
            `<div class="pb-setting-row">
        <span class="pb-setting-label">${escapeHtml(t("duplicateCheckLabel"))}</span>
        ${switchHtml("toggle-duplicate-check", Boolean(opts.duplicateCheck), t("duplicateCheckLabel"))}
      </div>`,
            { level: 2, fold: "general-advanced" },
          ) +
        item(
          "外观 入口 位置 重置 appearance entry position reset",
          `<div class="pb-setting-actions">
      <button class="pb-btn" data-action="reset-entry-position">${escapeHtml(t("resetEntryPosition"))}</button>
    </div>`,
          { level: 2, fold: "general-advanced" },
        ) +
          item("深色 dark 外观 appearance", sub(t("darkFollowNote")), { level: 2, fold: "general-advanced" }) +
          item("权限 permission", sub(t("permissionNote")), { level: 2, fold: "general-advanced" }),
      ),
  );

  const data = group(
    "data",
    t("dataSection"),
    item(
      "导入 导出 import export markdown json 收藏夹 bookmarks",
      `<div class="pb-setting-actions">
      <button class="pb-btn" data-action="import">${escapeHtml(t("import"))}</button>
      <button class="pb-btn" data-action="export-md">${escapeHtml(t("exportMd"))}</button>
      <button class="pb-btn" data-action="export-json">${escapeHtml(t("exportJson"))}</button>
      <button class="pb-btn" data-action="import-bookmarks">${escapeHtml(t("importBookmarks"))}</button>
    </div>`,
    ) +
      item(
        "邮件 mail email 备份 backup 导出 export 发送 send",
        `<div class="pb-setting-row">
      <span class="pb-setting-label">${escapeHtml(t("mailSection"))}</span>
      <button class="pb-btn" data-action="mail-export">${escapeHtml(t("mailExport"))}</button>
    </div>
    ${sub(t("mailExportNote"))}`,
      ) +
      fold(
        "snapshots",
        "备份 backup 快照 snapshot",
        t("snapshotsLabel", { count: snapshots.length }),
        "",
        item(
          "备份 backup 立即 now",
          `<div class="pb-setting-actions">
      <button class="pb-btn" data-action="backup-now">${escapeHtml(t("backupNow"))}</button>
    </div>`,
          { level: 2, fold: "snapshots" },
        ) + snapshotRows,
      ) +
      fold(
        "danger",
        "危险 danger 清空 clear 重置 reset 高级 advanced",
        t("dangerSection"),
        "",
        item(
          "危险 清空 卡片 重置 偏好 danger clear reset",
          `<div class="pb-setting-actions">
      <button class="pb-btn danger" data-action="clear-user-cards">${escapeHtml(t("clearUserCards"))}</button>
      <button class="pb-btn danger" data-action="reset-ext-prefs">${escapeHtml(t("resetExtPrefs"))}</button>
    </div>`,
          { level: 2, fold: "danger" },
        ),
      ),
  );

  const about = group(
    "about",
    t("aboutSection"),
    item(
      "版本 version promptbox github 仓库 repo 更新 update releases 链接 link 图像提示词",
      `<div class="pb-setting-row"><span class="pb-setting-label">PromptBox · ${escapeHtml(t("version", { version: opts.version || PANEL_VERSION }))}</span></div>
    <div class="pb-setting-actions">
      <a class="pb-btn pb-btn-link" href="${STANDALONE_REPO_URL}" target="_blank" rel="noopener noreferrer">${escapeHtml(t("standaloneRepo"))} ${iconSvg("external", 12)}</a>
      <a class="pb-btn pb-btn-link" href="${ORIGINAL_REPO_URL}" target="_blank" rel="noopener noreferrer">${escapeHtml(t("originalRepo"))} ${iconSvg("external", 12)}</a>
      <a class="pb-btn pb-btn-link" href="${RELEASES_URL}" target="_blank" rel="noopener noreferrer">${escapeHtml(t("checkUpdate"))}</a>
      <a class="pb-btn pb-btn-link" href="${IMAGE_PROMPTS_URL}" target="_blank" rel="noopener noreferrer">${escapeHtml(t("imagePrompts"))} ${iconSvg("external", 12)}</a>
    </div>`,
    ),
  );

  return `<div class="pb-sheet" data-sheet="settings">
    ${sheetHeadHtml(escapeHtml(t("settingsTitle")), locale)}
    <div class="pb-settings-search"><input class="pb-settings-search-input" id="pb-settings-search" data-settings-search type="search" value="${escapeHtml(opts.searchQuery || "")}" placeholder="${escapeHtml(t("settingsSearchPlaceholder"))}" aria-label="${escapeHtml(t("settingsSearchPlaceholder"))}"></div>
    <div class="pb-note" data-settings-empty hidden>${escapeHtml(t("settingsSearchEmpty"))}</div>
    ${sync}${general}${data}${about}
  </div>`;
}

/** 变量表单初始值：记忆 > 默认值 > 单选第一项（与 DSH 插件口径一致） */
export function initialVarValues(
  specs: Array<{ name: string; kind: string; defaultValue?: string; options?: string[]; required?: boolean }>,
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
    if (inner === "$selection") {
      // 预览时无选区上下文：占位高亮标示填入时带入页面选中文本
      return `<mark class="pb-var-unfilled">{{$selection}}</mark>`;
    }
    const name = inner.split(/[=\[]/)[0].trim();
    const spec = specs.get(name);
    if (!spec) return whole;
    const value = values[name];
    if (value !== undefined && value !== "") return escapeHtml(value);
    return `<mark class="pb-var-unfilled">{{${escapeHtml(name)}}}</mark>`;
  });
}

/** 帮助 sheet（B8 与 DSH 帮助对齐：键盘选卡/? 唤起/内联触发/新语义） */
export function helpHtml(opts: ViewOpts = {}): string {
  const locale = localeOf(opts);
  const t = panelT(locale);
  const rows: Array<[string, string]> = [
    ["↑ ↓ / Enter", t("helpMove")],
    ["?", t("helpSearch")],
    [t("inlineTriggerLabel"), t("helpInline")],
    ["Esc", t("escNote")],
    ["{cursor}", locale === "en" ? "Caret lands at {cursor} after insert" : "填入后光标落到 {cursor} 处"],
    ["{{变量!}}", locale === "en" ? "Required variable; empty submit is blocked" : "必填变量，空填拦截；普通变量可留空"],
    ["<!-- secret: … -->", locale === "en" ? "Secret comments are stripped on insert" : "秘密注释填入时自动剥离"],
  ];
  return `<div class="pb-sheet" data-sheet="help">
    ${sheetHeadHtml(escapeHtml(t("helpTitle")), locale)}
    ${rows.map(([k, v]) => `<div class="pb-help-row"><span class="pb-help-key">${escapeHtml(k)}</span><span>${escapeHtml(v)}</span></div>`).join("")}
  </div>`;
}

/** 右键/长按菜单 HTML（苹果风浮层，定位由 panel.ts 钳制后写入 left/top） */
export function contextMenuHtml(items: ContextMenuItem[]): string {
  return items
    .map((item) =>
      item.separator
        ? `<div class="pb-menu-sep" role="separator"></div>`
        : `<button class="pb-menu-item${item.danger ? " danger" : ""}" data-menu-action="${escapeHtml(item.id)}" role="menuitem">${escapeHtml(item.label)}</button>`,
    )
    .join("");
}

export {
  SWIPE_FAV_WIDTH, SWIPE_EDIT_DELETE_WIDTH, swipeOutcome,
  SHEET_CLOSE_DY, sheetDragShouldClose, PULL_REFRESH_DY, pullRefreshShouldTrigger,
  tagChipsForDisplay, pushSheetStack, popSheetStack, reorderIds, stepReorderIds,
  canDropCardOnCategory, canReorderCategory, categorySiblingIds,
} from "./panel-gestures.ts";
