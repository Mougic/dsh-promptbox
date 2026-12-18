// views.ts — 面板与编辑弹窗（原生 DOM；无框架）
// 约定：用户内容一律走 textContent 渲染，绝不用 innerHTML 拼接；只有内置 SVG 图标用 innerHTML。
import type { Card, Category, LinkItem, State, UIPrefs } from "../core/types.ts";
import type { Store } from "../core/store.ts";
import type { Translate, Locale } from "./i18n.ts";
import {
  cardBadges, cardTags, cardTitle, categoryName, estimateTokens, extractVariables, formatTime,
  hasLocalizedContent, isDirty, localizedCardPrompt, markdownBlocks, matchRanges, quickCards, remainingDays,
  categorySelectOptions, cleanTagLabel, isPopoverInternalTarget, railCategories, recentlyDeleted, resolvePreviewSaveMode,
  searchLinks, shouldClosePopoverOnFocusOut, tagTaxonomy, toggleTagSelection, visibleCards, windowLimit,
  type PreviewSaveMode, type SortMode,
} from "./logic.ts";
import { PLUGIN_VERSION_STRING, compareVersions } from "../core/version.ts";
import { appleSelect, confirmDialog, dialogHead, el, icon, iconButton, mountTopLayer, openMenu, openOverlay, placePopover, promptDialog, toast, variableHelpButton, watchPopover, type ToastOptions } from "./ui.ts";
import { MAX_CATEGORY_DEPTH, categoryDepth, childCategories, descendantIds } from "../core/categories.ts";
import { linkDomain } from "../core/bookmarks.ts";
import type { Snapshot } from "../core/backups.ts";

export const DELETED_VIEW = "cat_deleted";
export const ALL_VIEW = "cat_all";
const UPDATE_PAGE = "https://github.com/Mougic/dsh-promptbox/releases/latest";
export const IMAGE_PROMPTS_URL = "https://prompt.newzone.top/zh";

export interface PanelHost {
  t: Translate;
  store: Store;
  ui: UIPrefs;
  locale: Locale;
  readonly: boolean;
  saveUI(): void;
  onClose(): void;
  onInsert(card: Card): void;
  onExport(kind: "md" | "json" | "mail"): void;
  onExportCards?(cards: Card[], kind: "md" | "json"): void;
  onImport(): void;
  /** 设置/数据区导入浏览器收藏夹 HTML（v3.2） */
  onImportBookmarks(): void;
  onOpenPanel?(): void;
  onBackupView(): void;
  /** 设置页「备份并更新」：安全更新流程（先备份再给更新命令） */
  onSafeUpdate(): void;
  /** 设置页「卡片同步」：本地直连 + GitHub 私有备份（v3.4，扩展侧无此入口时不显示） */
  onSyncSettings?(): void;
  /** 同步状态点颜色（绿已同步/黄待同步/红失败/灰未启用） */
  syncStatusColor?(): "green" | "yellow" | "red" | "gray";
  /** 同步状态文案（设置同步卡副标题，失败含原因与上次成功时间） */
  syncStatusText?(): string;
  onReload(): void;
  onEdit(card: Card | null): void;
  /** 预览界面追加/替换：直接填入原文（含 {{变量}} 占位），不弹变量填写；返回是否已填入或已复制兜底 */
  onInsertText?(card: Card, text: string, mode: "append" | "replace"): Promise<boolean>;
  onSaveAsPreset?(card: Card): void;
  toast(msg: string, opts?: ToastOptions): void;
}

const stateOf = (host: PanelHost): State => host.store.state;

/** 在纯文本中高亮命中词（大小写不敏感） */
export function highlight(text: string, query: string): DocumentFragment {
  const frag = document.createDocumentFragment();
  const ranges = matchRanges(text, query);
  if (!ranges.length) {
    frag.append(document.createTextNode(text));
    return frag;
  }
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start > cursor) frag.append(document.createTextNode(text.slice(cursor, start)));
    const mark = el("mark", { class: "pbx-mark", text: text.slice(start, end) });
    frag.append(mark);
    cursor = end;
  }
  if (cursor < text.length) frag.append(document.createTextNode(text.slice(cursor)));
  return frag;
}

/** Markdown → 轻量 DOM（段落 / 列表 / 小标题 / 代码块），不解析行内 HTML */
export function markdownNode(text: string, query = ""): HTMLElement {
  const box = el("div", { class: "pbx-md" });
  for (const block of markdownBlocks(text)) {
    const content = query ? highlight(block.text, query) : document.createTextNode(block.text);
    if (block.kind === "li") box.append(el("div", { class: "pbx-md-li" }, [document.createTextNode("· "), content]));
    else if (block.kind === "h") box.append(el("div", { class: "pbx-md-h" }, [content]));
    else if (block.kind === "code") box.append(el("div", { class: "pbx-md-code" }, [content]));
    else box.append(el("p", { class: "pbx-md-p" }, [content]));
  }
  return box;
}

export class Panel {
  readonly root: HTMLElement;
  private host: PanelHost;
  private query = "";
  private activeIndex = -1;
  private selection = new Set<string>();
  private lastPicked = -1;
  private searchInput: HTMLInputElement;
  private railEl: HTMLElement;
  private listEl: HTMLElement;
  private tagSelect: HTMLElement;
  private tagMenu: HTMLElement | null = null;
  private tagMenuCleanup: (() => void) | null = null;
  /** 鼠标正按在标签菜单内（Safari 点按钮不聚焦，focusout 判定要认这次按下） */
  private tagMenuPointerDown = false;
  private footEl: HTMLElement;
  private bannerEl: HTMLElement;
  private titleEl: HTMLElement;
  private updateEl: HTMLElement;
  private latestTag: string | null = null;
  private debounce: number | null = null;
  private dropLine: HTMLElement;
  private pressTimer: number | null = null;
  private dragCardId: string | null = null;
  private suppressClickUntil = 0;
  // 大列表窗口化：超过阈值只渲染一页，滚动或键盘接近底部时增量追加，
  // 避免一次性为上千张卡建 DOM（首屏节点数与总量解耦）。
  private static readonly PAGE = 60;
  private static readonly WINDOW_THRESHOLD = 300;
  private renderedLimit = 0;
  private viewKey = "";
  private favCache: Set<string> | null = null;
  /** 收藏夹视图：undefined=普通分类视图，null=收藏夹根（全部链接），string=文件夹 id */
  private bookmarkFolderId: string | null | undefined = undefined;
  private countCache: Map<string, number> | null = null;

  constructor(host: PanelHost) {
    this.host = host;
    this.searchInput = el("input", {
      class: "pbx-input pbx-search",
      attrs: { type: "search", placeholder: host.t("search.placeholder"), "aria-label": host.t("aria.search") },
      on: {
        input: () => {
          // 防抖 120ms（≤150ms 规范）
          if (this.debounce !== null) window.clearTimeout(this.debounce);
          this.debounce = window.setTimeout(() => {
            this.debounce = null;
            this.query = this.searchInput.value;
            this.activeIndex = -1;
            this.renderList();
            this.renderFoot();
          }, 120);
        },
      },
    });
    this.railEl = el("nav", { class: "pbx-rail", attrs: { "aria-label": host.t("panel.title") } });
    this.railEl.addEventListener("click", (ev) => {
      const expand = (ev.target as HTMLElement).closest<HTMLElement>("[data-expand-id]");
      if (expand?.dataset.expandId) {
        ev.preventDefault();
        ev.stopPropagation();
        this.toggleCollapsed(expand.dataset.expandId);
        return;
      }
      const btn = (ev.target as HTMLElement).closest<HTMLElement>("[data-cat-id], [data-rail-action], [data-bookmark-folder]");
      if (!btn) return;
      ev.preventDefault();
      const action = btn.dataset.railAction;
      if (action === "add") return void this.addCategory();
      if (action === "deleted") return this.showDeleted();
      if (action === "image-prompts") {
        // 外链项：新窗口打开，不改变分类筛选状态
        window.open(IMAGE_PROMPTS_URL, "_blank", "noopener,noreferrer");
        return;
      }
      if (action === "bookmarks-root") return this.showBookmarks(null);
      if (btn.dataset.bookmarkFolder) return this.showBookmarks(btn.dataset.bookmarkFolder);
      if (btn.dataset.catId) {
        const cat = stateOf(this.host).categories.find((c) => c.id === btn.dataset.catId);
        if (cat?.url) {
          // 挂链接分类：点击跳转新窗口，不切换筛选
          window.open(cat.url, "_blank", "noopener,noreferrer");
          return;
        }
        this.applyCategory(btn.dataset.catId);
      }
    });
    this.dropLine = el("div", { class: "pbx-drop-line" });
    this.listEl = el("div", { class: "pbx-list", attrs: { role: "list" } });
    this.tagSelect = el("div", { class: "pbx-tag-filter" });
    this.tagSelect.addEventListener("focusout", (ev: FocusEvent) => {
      // 标签菜单挂 body 顶层、不在 tagSelect 内：焦点移到菜单选项不算离开，
      // 否则 focusout 定时器会在 click 到达前关掉菜单，选项永远点不中（v3.2.1 根因）
      const next = (ev.relatedTarget as Node | null) || document.activeElement;
      if (!shouldClosePopoverOnFocusOut(next, [this.tagSelect, this.tagMenu], this.tagMenuPointerDown)) return;
      window.setTimeout(() => {
        if (shouldClosePopoverOnFocusOut(document.activeElement, [this.tagSelect, this.tagMenu], this.tagMenuPointerDown)) {
          this.closeTagMenu();
        }
      }, 0);
    });
    this.titleEl = el("span", { class: "pbx-title", text: host.t("panel.title") });
    // 新版本提示：默认隐藏，由 App 检测到 GitHub 上更新的 tag 后点亮
    this.updateEl = el("button", {
      class: "pbx-update pbx-hide-compact",
      attrs: { type: "button", hidden: true },
      on: { click: () => window.open(UPDATE_PAGE, "_blank", "noopener") },
    });
    this.footEl = el("div", { class: "pbx-footer" });
    this.bannerEl = el("div", {});
    this.root = this.build();
    this.root.addEventListener("click", (ev) => {
      // 菜单挂顶层不在 root 内，内部判定同时认触发器与菜单，避免误关
      if (this.tagMenu && !isPopoverInternalTarget(ev.target as Node, [this.tagSelect, this.tagMenu])) this.closeTagMenu();
    });
    this.render();
    // 能力：#17 面板拖拽缩放 → 临界宽度自动切紧凑（并记忆偏好）
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(() => this.syncCompact());
      ro.observe(this.root);
    }
  }

  private get compact(): boolean {
    return this.host.ui.layoutMode === "compact";
  }

  private syncCompact(): void {
    const width = this.root.getBoundingClientRect().width;
    if (!width) return;
    const next = width < 620 ? "compact" : "standard";
    if (this.host.ui.layoutMode !== next) {
      this.host.ui.layoutMode = next;
      this.host.saveUI();
      this.root.classList.toggle("pbx-compact", next === "compact");
      this.searchInput.placeholder = next === "compact" ? "" : this.host.t("search.placeholder");
    }
  }

  // ---------- 结构 ----------
  private build(): HTMLElement {
    const t = this.host.t;
    const header = el("div", { class: "pbx-panel-header" }, [
      el("span", { class: "pbx-title-icon", attrs: { "aria-hidden": "true" }, text: "💡" }),
      this.titleEl,
      el("span", { class: "pbx-version", text: `v${PLUGIN_VERSION_STRING}` }),
      this.updateEl,
      el("span", { class: "pbx-sub pbx-hide-compact", text: t("panel.subtitle") }),
      el("span", { class: "pbx-grow" }),
      el("button", {
        class: "pbx-btn pbx-btn-ghost",
        attrs: { type: "button", title: t("settings.title"), "aria-label": t("settings.title") },
        dataset: { settingsTrigger: "" },
        on: { click: () => this.openSettings() },
      }, [icon("settings"), el("span", { class: "pbx-btn-label", text: t("settings.title") })]),
      iconButton("close", t("header.close"), () => this.host.onClose()),
    ]);

    const toolbar = el("div", { class: "pbx-toolbar" }, [
      icon("search"),
      this.searchInput,
      this.tagSelect,
    ]);

    const main = el("div", { class: "pbx-main" }, [this.listEl, this.footEl]);
    const body = el("div", { class: "pbx-body" }, [this.railEl, main]);
    const panel = el("div", {
      class: this.compact ? "pbx-panel pbx-compact" : "pbx-panel",
      attrs: { "data-promptbox-root": "", tabindex: "-1" },
      on: { keydown: (ev: KeyboardEvent) => this.onKeydown(ev) },
    }, [header, this.bannerEl, toolbar, body]);

    // 拖拽落点：卡片排序 / 跨分类
    this.listEl.addEventListener("dragleave", (ev) => {
      if (ev.target === this.listEl) this.dropLine.remove();
    });
    this.listEl.addEventListener("scroll", () => this.growWindow(), { passive: true });
    return panel;
  }

  /** 列表滚到接近底部时追加一页（窗口化渲染的增量加载） */
  private growWindow(): void {
    if (this.renderedLimit >= this.currentCards().length) return;
    const el = this.listEl;
    if (el.scrollTop + el.clientHeight < el.scrollHeight - 160) return;
    this.renderedLimit += Panel.PAGE;
    this.renderList();
  }

  focusSearch(): void {
    this.searchInput.focus();
    this.searchInput.select();
  }

  /** 有新版本时点亮头部提示；tag 为 null 表示不提示 */
  setUpdate(tag: string | null): void {
    this.latestTag = tag;
    if (!tag) {
      this.updateEl.hidden = true;
      return;
    }
    this.updateEl.textContent = this.host.t("update.available", { version: tag });
    this.updateEl.title = this.host.t("update.availableTitle");
    this.updateEl.hidden = false;
  }

  // ---------- 渲染 ----------
  render(): void {
    this.favCache = null;
    this.countCache = null;
    this.closeTagMenu();
    // #16 紧凑模式：标题缩写、搜索框只留放大镜（不显示占位提示文字）
    this.titleEl.textContent = this.compact ? "Prompt" : this.host.t("panel.title");
    this.searchInput.placeholder = this.compact ? "" : this.host.t("search.placeholder");
    this.renderBanner();
    this.renderRail();
    this.renderChips();
    this.renderList();
    this.renderFoot();
    this.root.classList.toggle("pbx-compact", this.compact);
  }

  private renderBanner(): void {
    this.bannerEl.replaceChildren();
    const { store, t } = this.host;
    let text = "";
    if (this.host.readonly) text = t("toast.anotherTab");
    else if (store.migrateFailed) text = t("toast.migrateFail");
    else if (store.storageFull) text = t("toast.storageFull");
    if (!text) return;
    const banner = el("div", { class: "pbx-banner", attrs: { role: "alert" } }, [el("span", { text })]);
    if (this.host.readonly) {
      banner.append(el("button", {
        class: "pbx-btn",
        attrs: { type: "button" },
        text: t("toast.anotherTabReload"),
        on: { click: () => this.host.onReload() },
      }));
    }
    this.bannerEl.append(banner);
  }

  private collapsedIds(): Set<string> {
    return new Set(this.host.ui.collapsedCategoryIds || []);
  }

  private toggleCollapsed(id: string): void {
    const set = this.collapsedIds();
    if (set.has(id)) set.delete(id);
    else set.add(id);
    this.host.ui.collapsedCategoryIds = [...set];
    this.host.saveUI();
    this.renderRail();
  }

  private showBookmarks(folderId: string | null): void {
    this.bookmarkFolderId = folderId;
    this.activeIndex = -1;
    this.selection.clear();
    this.render();
  }

  private renderRail(): void {
    const { ui, t } = this.host;
    const state = stateOf(this.host);
    this.railEl.replaceChildren();

    // #1：「全部」只出现一次，显示活跃卡片总数
    const allCount = this.countOf(ALL_VIEW);
    this.railEl.append(el("button", {
      class: "pbx-rail-item",
      attrs: { type: "button", "aria-current": String(this.bookmarkFolderId === undefined && ui.activeCategoryId === ALL_VIEW), "aria-label": t("aria.tab", { name: t("cat.all") }) },
      dataset: { catId: ALL_VIEW },
    }, [icon("folder"), el("span", { class: "pbx-rail-label", text: t("cat.all") }), el("span", { class: "pbx-count", text: String(allCount) })]));

    // 多级分类树：顶级（快捷/预置/用户）递归渲染，缩进 + 展开/收起
    const cats = state.categories.filter((c) => c.kind !== "bookmark-folder" && c.builtin !== "all");
    const roots = childCategories(cats, undefined);
    roots.sort((a, b) =>
      Number(!!b.pinned) - Number(!!a.pinned) || (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name));
    const collapsed = this.collapsedIds();
    const renderTree = (cat: Category, depth: number) => {
      this.railEl.append(this.railItem(cat, depth));
      if (collapsed.has(cat.id)) return;
      for (const child of childCategories(cats, cat.id)) renderTree(child, depth + 1);
    };
    // 「图像提示词」外链固定在预置分类之后（无预置时在快捷区之后）
    let externalPlaced = false;
    const placeExternal = () => {
      if (externalPlaced) return;
      externalPlaced = true;
      this.railEl.append(el("button", {
        class: "pbx-rail-item pbx-rail-external",
        attrs: { type: "button", title: IMAGE_PROMPTS_URL, "aria-label": t("cat.imagePrompts") },
        dataset: { railAction: "image-prompts" },
      }, [icon("image"), el("span", { class: "pbx-rail-label", text: t("cat.imagePrompts") }), icon("external")]));
    };
    const lastPrimaryAt = roots.map((c) => c.builtin).lastIndexOf("primary");
    roots.forEach((root, i) => {
      renderTree(root, 1);
      if (i === lastPrimaryAt) placeExternal();
    });
    placeExternal();

    this.railEl.append(el("div", { class: "pbx-menu-sep" }));
    this.railEl.append(el("button", {
      class: "pbx-rail-item",
      attrs: { type: "button", "aria-current": String(this.bookmarkFolderId === undefined && ui.activeCategoryId === DELETED_VIEW) },
      dataset: { railAction: "deleted" },
    }, [icon("clock"), el("span", { class: "pbx-rail-label", text: t("header.recentDeleted") }), el("span", { class: "pbx-count", text: String(recentlyDeleted(state).length) })]));

    this.railEl.append(el("div", { class: "pbx-menu-sep" }));
    this.railEl.append(el("button", {
      class: "pbx-rail-item pbx-rail-add",
      attrs: { type: "button" },
      dataset: { railAction: "add" },
    }, [icon("plus"), el("span", { class: "pbx-rail-label", text: t("cat.add") })]));

    this.renderBookmarksRail(state);
  }

  /** 分类栏底部「浏览器收藏夹」根节点 + 文件夹树（设置可隐藏，根节点可收起） */
  private renderBookmarksRail(state: State): void {
    const { ui, t } = this.host;
    if (ui.bookmarksHidden) return;
    const folders = state.categories.filter((c) => c.kind === "bookmark-folder");
    const links = state.links || [];
    if (!folders.length && !links.length) return;
    const collapsedRoot = Boolean(ui.bookmarksCollapsed);
    this.railEl.append(el("div", { class: "pbx-menu-sep" }));
    const rootExpand = el("span", {
      class: "pbx-rail-expand",
      attrs: {
        role: "button", tabindex: "0",
        "aria-expanded": String(!collapsedRoot),
        "aria-label": collapsedRoot ? t("cat.expand") : t("cat.collapse"),
        title: collapsedRoot ? t("cat.expand") : t("cat.collapse"),
      },
      on: {
        click: (ev: MouseEvent) => {
          ev.stopPropagation();
          ev.preventDefault();
          this.host.ui.bookmarksCollapsed = !collapsedRoot;
          this.host.saveUI();
          this.renderRail();
        },
      },
    }, [icon("chevronRight")]);
    this.railEl.append(el("button", {
      class: "pbx-rail-item pbx-bookmark-root",
      attrs: { type: "button", "aria-current": String(this.bookmarkFolderId === null) },
      dataset: { railAction: "bookmarks-root" },
    }, [
      rootExpand,
      icon("bookmark"),
      el("span", { class: "pbx-rail-label", text: t("bookmarks.title") }),
      el("span", { class: "pbx-count", text: String(links.length) }),
    ]));
    if (collapsedRoot) return;
    const collapsed = this.collapsedIds();
    const linkCountOf = (folderId: string): number => {
      const ids = new Set([folderId, ...descendantIds(state.categories, folderId)]);
      return links.filter((l) => l.folderId && ids.has(l.folderId)).length;
    };
    const renderFolder = (folder: Category, depth: number) => {
      const children = childCategories(folders, folder.id);
      const isCollapsed = collapsed.has(folder.id);
      const node = el("button", {
        class: "pbx-rail-item",
        attrs: {
          type: "button",
          "aria-current": String(this.bookmarkFolderId === folder.id),
          style: `padding-left:${8 + depth * 14}px`,
          title: t("bookmarks.linkCount", { count: linkCountOf(folder.id) }),
        },
        dataset: { bookmarkFolder: folder.id },
      }, [
        children.length
          ? el("span", {
              class: "pbx-rail-expand",
              attrs: { role: "button", tabindex: "0", "aria-expanded": String(!isCollapsed), "aria-label": isCollapsed ? t("cat.expand") : t("cat.collapse") },
              dataset: { expandId: folder.id },
            }, [icon("chevronRight")])
          : el("span", { class: "pbx-rail-expand is-leaf" }, [icon("chevronRight")]),
        icon("folder"),
        el("span", { class: "pbx-rail-label", text: folder.name }),
        el("span", { class: "pbx-count", text: String(linkCountOf(folder.id)) }),
      ]);
      node.addEventListener("contextmenu", (ev) => {
        ev.preventDefault();
        openMenu(node, [
          {
            label: t("bookmarks.deleteFolder"), danger: true,
            onSelect: async () => {
              const count = linkCountOf(folder.id);
              const yes = await confirmDialog(
                t("bookmarks.deleteFolder"),
                t("bookmarks.deleteFolderConfirm", { name: folder.name, count }),
                t("bookmarks.deleteFolder"), t("edit.cancel"));
              if (!yes) return;
              this.host.store.removeBookmarkFolder(folder.id);
              if (this.bookmarkFolderId === folder.id) this.bookmarkFolderId = null;
              this.render();
            },
          },
        ]);
      });
      this.railEl.append(node);
      if (!isCollapsed) for (const child of children) renderFolder(child, depth + 1);
    };
    for (const folder of childCategories(folders, undefined)) renderFolder(folder, 1);
  }

  private countOf(categoryId: string): number {
    if (!this.countCache) {
      this.countCache = new Map();
      for (const c of stateOf(this.host).cards) {
        if (c.deletedAt) continue;
        this.countCache.set(c.categoryId, (this.countCache.get(c.categoryId) || 0) + 1);
        this.countCache.set(ALL_VIEW, (this.countCache.get(ALL_VIEW) || 0) + 1);
      }
    }
    if (categoryId === ALL_VIEW) return this.countCache.get(ALL_VIEW) || 0;
    // 父级计数含全部子级
    let total = this.countCache.get(categoryId) || 0;
    for (const id of descendantIds(stateOf(this.host).categories, categoryId)) {
      total += this.countCache.get(id) || 0;
    }
    return total;
  }

  private selectedTags(): string[] {
    const ui = this.host.ui;
    if (ui.tagFilters?.length) return [...ui.tagFilters];
    return ui.tagFilter ? [ui.tagFilter] : [];
  }

  private setSelectedTags(tags: string[]): void {
    this.host.ui.tagFilters = [...tags];
    this.host.ui.tagFilter = tags[0] || "";
    if (tags.length) this.host.ui.badgeFilter = "";
    this.host.saveUI();
  }

  private applyCategory(id: string): void {
    this.bookmarkFolderId = undefined;
    this.host.ui.activeCategoryId = id;
    this.activeIndex = -1;
    this.selection.clear();
    this.host.saveUI();
    this.render();
  }

  private showDeleted(): void {
    // 打开最近删除时也清理超过 90 天的条目（启动时已清一次）
    const purged = this.host.store.purgeExpiredDeleted();
    if (purged) this.host.toast(this.host.t("toast.purged", { count: purged }));
    this.bookmarkFolderId = undefined;
    this.host.ui.activeCategoryId = DELETED_VIEW;
    this.activeIndex = -1;
    this.selection.clear();
    this.host.saveUI();
    this.render();
  }

  private railItem(cat: Category, depth = 1): HTMLElement {
    const { ui } = this.host;
    const state = stateOf(this.host);
    const active = this.bookmarkFolderId === undefined && ui.activeCategoryId === cat.id;
    const children = childCategories(
      state.categories.filter((c) => c.kind !== "bookmark-folder"), cat.id);
    const isCollapsed = this.collapsedIds().has(cat.id);
    const node = el("button", {
      class: "pbx-rail-item",
      attrs: {
        type: "button",
        "aria-current": String(active),
        "aria-label": this.host.t("aria.tab", { name: categoryName(cat, this.host.locale) }),
        style: `padding-left:${8 + (depth - 1) * 14}px`,
        ...(cat.url ? { title: cat.url } : {}),
      },
      dataset: { catId: cat.id },
    }, [
      children.length
        ? el("span", {
            class: "pbx-rail-expand",
            attrs: {
              role: "button", tabindex: "0",
              "aria-expanded": String(!isCollapsed),
              "aria-label": isCollapsed ? this.host.t("cat.expand") : this.host.t("cat.collapse"),
            },
            dataset: { expandId: cat.id },
          }, [icon("chevronRight")])
        : el("span", { class: "pbx-rail-expand is-leaf" }, [icon("chevronRight")]),
      el("span", { class: "pbx-rail-label", text: categoryName(cat, this.host.locale) }),
      cat.url ? el("span", { class: "pbx-ext" }, [icon("external")]) : null,
      // #11 分类置顶固定小图标（数字左边）
      el("span", {
        class: `pbx-pin${cat.pinned ? " is-pinned" : ""}`,
        attrs: { role: "button", tabindex: "0", title: cat.pinned ? this.host.t("pin.unpin") : this.host.t("pin.pin"), "aria-label": cat.pinned ? this.host.t("pin.unpin") : this.host.t("pin.pin") },
        on: {
          click: (ev: MouseEvent) => { ev.stopPropagation(); ev.preventDefault(); this.togglePinCategory(cat); },
          keydown: (ev: KeyboardEvent) => { if (ev.key === "Enter" || ev.key === " ") { ev.stopPropagation(); ev.preventDefault(); this.togglePinCategory(cat); } },
        },
      }, [icon(cat.pinned ? "pinFilled" : "pin")]),
      el("span", { class: "pbx-count", text: String(this.countOf(cat.id)) }),
    ]);
    // 导航右键：新建 / 新建子分类 / 编辑（名称·链接·父级）/ 上移 / 下移 / 删除
    node.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      const t = this.host.t;
      const items = [
        { label: t("menu.new"), onSelect: () => void this.addCategory() },
      ] as any[];
      const canHaveChild = (!cat.builtin || cat.builtin === "primary")
        && categoryDepth(state.categories, cat.id) < MAX_CATEGORY_DEPTH;
      if (canHaveChild) {
        items.push({ label: t("cat.addChild"), onSelect: () => void this.addCategory(cat.id) });
      }
      items.push({ separator: true, label: "", onSelect: () => {} });
      if (cat.builtin !== "all" && cat.builtin !== "quick" && cat.builtin !== "import") {
        items.push({ label: t("cat.edit"), onSelect: () => void this.editCategory(cat) });
      }
      items.push(
        { label: t("menu.moveUp"), onSelect: () => this.shiftCategory(cat, -1) },
        { label: t("menu.moveDown"), onSelect: () => this.shiftCategory(cat, 1) },
      );
      // #4 仅「全部 / 快捷区 / 新导入」不可删除；预置分类与新增分类都可删
      const deletable = cat.builtin !== "all" && cat.builtin !== "quick" && cat.builtin !== "import";
      if (deletable) {
        items.push({ separator: true, label: "", onSelect: () => {} });
        items.push({ label: t("menu.delete"), danger: true, onSelect: () => void this.deleteCategory(cat) });
      }
      openMenu(node, items);
    });
    // #7 跨分类拖拽目标高亮（卡片可归属任意级分类）
    node.addEventListener("dragover", (ev) => {
      if (!this.dragCardId || cat.builtin === "all") return;
      ev.preventDefault();
      node.classList.add("pbx-drop-tab");
    });
    node.addEventListener("dragleave", () => node.classList.remove("pbx-drop-tab"));
    node.addEventListener("drop", (ev) => {
      node.classList.remove("pbx-drop-tab");
      if (!this.dragCardId || cat.builtin === "all") return;
      ev.preventDefault();
      const id = this.dragCardId;
      this.dragCardId = null;
      this.host.store.moveCard(id, cat.id);
      this.render();
    });
    this.bindCategoryDrag(node, cat);
    return node;
  }

  private renderChips(): void {
    const { ui, t } = this.host;
    const tags = this.selectedTags();
    const selected = (ui.badgeFilter ? this.badgeLabel(ui.badgeFilter) : "") || (tags.length > 1 ? t("tag.selectedCount", { count: tags.length }) : tags[0]) || t("tag.all");
    const trigger = el("button", {
      class: "pbx-select pbx-select-tag pbx-tag-trigger",
      attrs: { type: "button", "aria-label": t("tag.filterAria"), "aria-haspopup": "true", "aria-expanded": "false" },
      on: { click: () => this.tagMenu ? this.closeTagMenu() : this.openTagMenu() },
    }, [el("span", { class: "pbx-tag-current", text: selected }), icon("chevronDown")]);
    this.tagMenu = null;
    this.tagSelect.replaceChildren(trigger);
  }

  private closeTagMenu(): void {
    this.tagMenuCleanup?.();
    this.tagMenuCleanup = null;
    this.tagMenuPointerDown = false;
    this.tagMenu?.remove();
    this.tagMenu = null;
    this.tagSelect.querySelector(".pbx-tag-trigger")?.setAttribute("aria-expanded", "false");
  }

  private applyTagFilter(value: string): void {
    if (value.startsWith("b:")) {
      this.setSelectedTags([]);
      this.host.ui.badgeFilter = value.slice(2);
      this.host.saveUI();
      this.closeTagMenu();
      this.render();
      return;
    }
    if (value.startsWith("t:")) {
      // 多标签 AND：点选切换，不关菜单，可连续选
      const tag = value.slice(2);
      this.setSelectedTags(toggleTagSelection(this.selectedTags(), tag));
      this.renderList();
      this.renderFoot();
      this.refreshTagMenuChecks();
      return;
    }
    this.setSelectedTags([]);
    this.host.ui.badgeFilter = "";
    this.host.saveUI();
    this.closeTagMenu();
    this.render();
  }

  private refreshTagMenuChecks(): void {
    if (!this.tagMenu) return;
    const tags = this.selectedTags();
    this.tagMenu.querySelectorAll<HTMLElement>("[data-tag-value]").forEach((node) => {
      const value = node.dataset.tagValue || "";
      const on = value.startsWith("t:") ? tags.includes(value.slice(2)) : value.startsWith("b:") && this.host.ui.badgeFilter === value.slice(2);
      node.classList.toggle("is-selected", on);
      node.setAttribute("aria-pressed", String(on));
      const check = node.querySelector(".pbx-menu-check");
      if (check) check.replaceChildren(...(on ? [icon("check")] : []));
    });
    const trigger = this.tagSelect.querySelector<HTMLElement>(".pbx-tag-current");
    if (trigger) {
      const t = this.host.t;
      trigger.textContent = (this.host.ui.badgeFilter ? this.badgeLabel(this.host.ui.badgeFilter) : "")
        || (tags.length > 1 ? t("tag.selectedCount", { count: tags.length }) : tags[0])
        || t("tag.all");
    }
  }

  private openTagMenu(): void {
    const menu = el("div", { class: "pbx-tag-menu", attrs: { role: "group", "aria-label": this.host.t("tag.filterAria"), "data-promptbox-root": "" } });
    menu.append(el("button", {
      class: "pbx-tag-option", attrs: { type: "button" }, text: this.host.t("tag.all"),
      on: { click: () => this.applyTagFilter("") },
    }));
    menu.append(el("div", { class: "pbx-sub pbx-tag-empty", text: this.host.t("tag.multiHint") }));
    const groups = tagTaxonomy(stateOf(this.host), this.host.locale);
    for (const group of groups) {
      const children = el("div", { class: "pbx-tag-children" });
      children.hidden = true;
      const head = el("button", {
        class: "pbx-tag-group", attrs: { type: "button", "aria-expanded": "false" },
      }, [icon("chevronRight"), el("span", { text: group.label })]);
      head.addEventListener("click", () => {
        children.hidden = !children.hidden;
        head.setAttribute("aria-expanded", String(!children.hidden));
      });
      const option = (value: string, label: string) => el("button", {
        class: "pbx-tag-option", attrs: { type: "button", "aria-pressed": "false" }, dataset: { tagValue: value },
        on: { click: (ev: MouseEvent) => { ev.stopPropagation(); this.applyTagFilter(value); } },
      }, [el("span", { class: "pbx-menu-check" }), el("span", { class: "pbx-menu-label", text: label })]);
      for (const badge of group.badges) children.append(option(`b:${badge}`, this.badgeLabel(badge)));
      for (const tag of group.tags) children.append(option(`t:${tag}`, tag));
      menu.append(el("div", { class: "pbx-tag-section" }, [head, children]));
    }
    if (!groups.length) menu.append(el("div", { class: "pbx-sub pbx-tag-empty", text: this.host.t("tag.empty") }));
    // 多选不关菜单，点「完成」才关；已选数量实时可见
    const doneBtn = el("button", {
      class: "pbx-btn pbx-tag-done", attrs: { type: "button" },
      on: { click: () => this.closeTagMenu() },
    });
    const syncDone = () => {
      const n = this.selectedTags().length;
      doneBtn.textContent = n ? `完成（已选 ${n} 个标签）` : "完成";
    };
    syncDone();
    menu.append(doneBtn);
    menu.addEventListener("click", () => syncDone());
    // 菜单内按下：标记内部按下并阻止按钮抢焦点（click 照常触发），
    // 避免触发器 focusout 在 click 前关菜单（Chromium 焦点移入菜单、Safari 焦点落 body 两种时序都覆盖）；
    // 只拦按钮，菜单滚动条拖动不受影响
    menu.addEventListener("mousedown", (ev) => {
      this.tagMenuPointerDown = true;
      if ((ev.target as HTMLElement).closest("button")) ev.preventDefault();
    });
    menu.addEventListener("mouseup", () => { this.tagMenuPointerDown = false; });
    // 挂顶层容器 + 视口定位翻转：不被面板 overflow 裁剪、不被遮罩盖住（v3.2 修复全部标签下拉无选项）
    mountTopLayer(menu);
    this.tagMenu = menu;
    const trigger = this.tagSelect.querySelector<HTMLElement>(".pbx-tag-trigger");
    const reposition = () => {
      if (menu.isConnected && trigger) {
        placePopover(menu, trigger.getBoundingClientRect(), { gap: 6 });
      }
    };
    reposition();
    const unwatch = watchPopover(menu, reposition);
    const onDoc = (ev: MouseEvent) => {
      const t = ev.target as Node | null;
      if (t && (menu.contains(t) || trigger?.contains(t))) return;
      this.closeTagMenu();
    };
    const onKey = (ev: KeyboardEvent) => { if (ev.key === "Escape") this.closeTagMenu(); };
    document.addEventListener("mousedown", onDoc, true);
    document.addEventListener("keydown", onKey, true);
    this.tagMenuCleanup = () => {
      unwatch();
      document.removeEventListener("mousedown", onDoc, true);
      document.removeEventListener("keydown", onKey, true);
    };
    trigger?.setAttribute("aria-expanded", "true");
    this.refreshTagMenuChecks();
  }

  private sortMode(_categoryId: string): SortMode {
    // 2.8 口径：固定卡保持顶部人工顺序，其余一律按使用频率降序，不再有手动模式覆盖
    return "usage";
  }

  private currentCards(): Card[] {
    const { ui } = this.host;
    if (ui.activeCategoryId === DELETED_VIEW) return [];
    return visibleCards(
      stateOf(this.host),
      { categoryId: ui.activeCategoryId, query: this.query, tag: "", tags: this.selectedTags(), badge: ui.badgeFilter },
      this.sortMode(ui.activeCategoryId),
    );
  }

  /** 当前收藏夹视图的链接（根=全部，文件夹=该层及子文件夹全部链接） */
  private bookmarkLinks(): LinkItem[] {
    const state = stateOf(this.host);
    const links = state.links || [];
    if (this.bookmarkFolderId === undefined) return [];
    if (this.bookmarkFolderId === null) return [...links].sort((a, b) => a.order - b.order);
    const ids = new Set([this.bookmarkFolderId, ...descendantIds(state.categories, this.bookmarkFolderId)]);
    return links.filter((l) => l.folderId && ids.has(l.folderId)).sort((a, b) => a.order - b.order);
  }

  /** 搜索命中的收藏夹链接（与卡片同出结果，带 🔗 标记） */
  private matchedLinks(): LinkItem[] {
    if (!this.query.trim() || this.host.ui.bookmarksHidden) return [];
    return searchLinks(stateOf(this.host).links || [], this.query);
  }

  private linkRow(link: LinkItem): HTMLElement {
    const t = this.host.t;
    const row = el("button", {
      class: "pbx-link-row",
      attrs: { type: "button", title: link.url, "aria-label": link.title },
      on: {
        click: () => {
          // 新窗口打开，面板不关
          window.open(link.url, "_blank", "noopener,noreferrer");
        },
      },
    }, [
      icon("globe"),
      el("span", { class: "pbx-link-main" }, [
        el("span", { class: "pbx-link-title" }, [highlight(link.title, this.query)]),
        el("span", { class: "pbx-link-domain", text: linkDomain(link.url) }),
      ]),
      el("span", { class: "pbx-link-mark", attrs: { "aria-hidden": "true" }, text: "🔗" }),
    ]);
    row.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      openMenu(row, [
        {
          label: t("bookmarks.copyUrl"),
          onSelect: async () => {
            try {
              await navigator.clipboard.writeText(link.url);
              this.host.toast(t("toast.urlCopied"));
            } catch {
              this.host.toast(t("toast.copyFail"));
            }
          },
        },
        {
          label: t("bookmarks.rename"),
          onSelect: async () => {
            const name = await promptDialog(t("bookmarks.rename"), t("edit.field.title"), link.title, t("edit.save"), t("edit.cancel"));
            if (!name) return;
            try {
              this.host.store.renameLink(link.id, name);
              this.render();
            } catch (error) {
              this.host.toast(String((error as Error).message || error));
            }
          },
        },
        { separator: true, label: "", onSelect: () => {} },
        {
          label: t("bookmarks.deleteLink"), danger: true,
          onSelect: () => {
            this.host.store.removeLink(link.id);
            this.render();
          },
        },
      ]);
    });
    return row;
  }

  private renderList(): void {
    const { ui, t } = this.host;
    this.favCache = null;
    this.listEl.replaceChildren();
    if (this.bookmarkFolderId !== undefined && !this.query.trim()) {
      const links = this.bookmarkLinks();
      if (!links.length) {
        this.listEl.append(el("div", { class: "pbx-empty" }, [
          el("div", { class: "pbx-empty-title", text: t("bookmarks.empty") }),
        ]));
        return;
      }
      for (const link of links) this.listEl.append(this.linkRow(link));
      return;
    }
    if (ui.activeCategoryId === DELETED_VIEW && this.bookmarkFolderId === undefined) return this.renderDeleted();
    const cards = this.currentCards();
    const links = this.matchedLinks();
    if (this.activeIndex >= cards.length) this.activeIndex = cards.length - 1;

    // 视图签名变化（切分类 / 搜索 / 标签 / 排序）时重置窗口并回到顶部
    const key = [ui.activeCategoryId, this.query, this.selectedTags().join(","), ui.badgeFilter, String(this.bookmarkFolderId)].join("\u0001");
    if (key !== this.viewKey) {
      this.viewKey = key;
      this.renderedLimit = 0;
      this.listEl.scrollTop = 0;
    }

    if (!cards.length && !links.length) {
      this.listEl.append(el("div", { class: "pbx-empty" }, [
        el("div", { class: "pbx-empty-title", text: this.query || this.selectedTags().length || ui.badgeFilter ? t("card.empty.search") : t("card.empty.title") }),
        el("div", { text: this.query || this.selectedTags().length || ui.badgeFilter ? "" : t("card.empty.desc") }),
        el("div", { class: "pbx-row", attrs: { style: "justify-content:center;margin-top:12px" } }, [
          el("button", { class: "pbx-btn pbx-btn-primary", attrs: { type: "button" }, on: { click: () => this.host.onEdit(null) } }, [icon("plus"), el("span", { text: t("menu.new") })]),
        ]),
      ]));
      return;
    }
    // 小列表全量渲染；超过阈值只渲染窗口内的前缀，其余靠 growWindow 增量追加
    const limit = windowLimit(cards.length, Panel.WINDOW_THRESHOLD, Panel.PAGE, this.renderedLimit);
    this.renderedLimit = limit;
    for (let i = 0; i < limit; i++) this.listEl.append(this.cardRow(cards[i], i));
    // 搜索命中的收藏夹链接与卡片同出（🔗 标记区分）
    for (const link of links) this.listEl.append(this.linkRow(link));
  }

  private isFavorited(card: Card): boolean {
    if (!this.favCache) {
      this.favCache = new Set(
        stateOf(this.host).cards
          .filter((c) => !c.deletedAt && c.sourceCardId && c.categoryId === "cat_quick")
          .map((c) => c.sourceCardId as string),
      );
    }
    return this.favCache.has(card.id);
  }

  private cardRow(card: Card, index: number): HTMLElement {
    const { t } = this.host;
    const raw = String(localizedCardPrompt(card, this.host.locale, stateOf(this.host).cards) || "").trim();
    const title = cardTitle(card, this.host.locale, stateOf(this.host).cards);
    const isLong = raw.length > 120 || raw.split("\n").length > 3 || markdownBlocks(raw).length > 2;
    const selected = this.selection.has(card.id);

    // 正文：折叠两行 → 展开；内容按 Markdown 分段
    const previewWrap = el("div", { class: "pbx-card-preview", attrs: { "data-expanded": "false" } }, [markdownNode(raw || t("card.summary.placeholder"), this.query)]);
    const toggle = isLong ? el("button", {
      class: "pbx-link", attrs: { type: "button", "aria-expanded": "false" }, text: t("card.expand"),
      on: {
        click: (ev: MouseEvent) => {
          ev.stopPropagation();
          ev.preventDefault();
          const btn = ev.currentTarget as HTMLButtonElement;
          const expanded = previewWrap.dataset.expanded === "true";
          previewWrap.dataset.expanded = String(!expanded);
          btn.textContent = expanded ? t("card.expand") : t("card.collapse");
          btn.setAttribute("aria-expanded", String(!expanded));
        },
      },
    }) : null;

    // #2 徽标独立成行：小字号 + 图标 + 文字
    const badges = el("div", { class: "pbx-badges" });
    if (card.presetId) badges.append(this.badge(t("badge.preset")));
    // 徽标显示跟随语言，筛选值仍用原始徽标名（badgeFilter 口径不变）
    const badgeLabels = cardBadges(card, this.host.locale);
    (card.badges || []).slice(0, 4).forEach((badge, i) => {
      badges.append(this.badge(badgeLabels[i] || badge, false, () => this.filterByBadge(cleanTagLabel(badge))));
    });
    const tagLabels = cardTags(card, this.host.locale, stateOf(this.host).categories);
    (card.tags || []).forEach((tag, i) => {
      if ((card.badges || []).includes(tag)) return;
      if (badges.childElementCount >= 9) return;
      badges.append(this.badge(tagLabels[i] || tag, false, () => this.filterByTag(tag)));
    });
    if (!badges.childElementCount) badges.remove();

    const titleRow = el("div", { class: "pbx-card-title" }, [
      el("span", { class: "pbx-card-name" }, [highlight(title, this.query)]),
    ]);
    titleRow.addEventListener("contextmenu", (ev) => { ev.preventDefault(); this.openCardMenu(titleRow, card); });
    previewWrap.addEventListener("contextmenu", (ev) => { ev.preventDefault(); this.openCardMenu(previewWrap, card); });

    const row = el("div", {
      class: `pbx-card${selected ? " is-selected" : ""}${this.isFavorited(card) ? " is-fav" : ""}`,
      attrs: {
        role: "button",
        tabindex: "0",
        "aria-current": String(index === this.activeIndex),
        "data-active": String(index === this.activeIndex),
        "aria-label": t("aria.card", { title }),
        "aria-pressed": String(selected),
        draggable: "false",
      },
      dataset: { cardId: card.id, index: String(index) },
      on: {
        click: (ev: MouseEvent) => this.onCardClick(ev, card, index),
        dblclick: (ev: MouseEvent) => { ev.preventDefault(); this.host.onEdit(card); },
        focus: () => {
          this.select(index, false);
        },
        contextmenu: (ev: MouseEvent) => { ev.preventDefault(); this.openCardMenu(row, card); },
      },
    }, [
      el("div", { class: "pbx-card-main" }, [titleRow, badges, previewWrap, toggle]),
      el("div", { class: "pbx-card-actions" }, [
        el("button", {
          class: "pbx-preview-btn",
          attrs: { type: "button", title: t("preview.button"), "aria-label": t("preview.aria", { title }) },
          on: {
            click: (ev: MouseEvent) => {
              ev.stopPropagation();
              ev.preventDefault();
              this.openPreview(card);
            },
          },
        }, [icon("eye")]),
        iconButton(this.isFavorited(card) ? "starFilled" : "star", t("aria.favorite"), (ev) => {
          ev.stopPropagation();
          this.toggleFavorite(card);
        }),
        // #11 卡片置顶固定小图标（收藏五角星右边）
        iconButton(card.pinned ? "pinFilled" : "pin", card.pinned ? t("pin.unpin") : t("pin.pin"), (ev) => {
          ev.stopPropagation();
          this.togglePinCard(card);
        }),
        iconButton("more", t("aria.menu"), (ev) => {
          ev.stopPropagation();
          this.openCardMenu(ev.currentTarget as HTMLElement, card);
        }),
      ]),
    ]);
    this.bindLongPressDrag(row, card);
    return row;
  }

  private badge(text: string, strong = false, onClick?: () => void): HTMLElement {
    const label = cleanTagLabel(text);
    const node = el("span", {
      class: `pbx-badge${strong ? " pbx-badge-new" : ""}`,
      attrs: onClick ? { role: "button", tabindex: "0", title: this.host.t("menu.filterTag") } : {},
    }, [el("span", { text: label })]);
    // #10 徽标自定义颜色（全局同名标签统一），未自定义则用默认样式
    const custom = this.host.ui.tagColors?.[label];
    if (custom && /^#[0-9a-fA-F]{6}$/.test(custom)) {
      node.style.background = `${custom}22`;
      node.style.borderColor = `${custom}66`;
      node.style.color = custom;
    }
    if (onClick) {
      node.addEventListener("click", (ev) => { ev.stopPropagation(); onClick(); });
      node.addEventListener("keydown", (ev: KeyboardEvent) => {
        if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); onClick(); }
      });
    }
    return node;
  }

  /** 徽标显示名：英文界面把原始徽标名映射到预置英文徽标，筛选值不变 */
  private badgeLabel(badge: string): string {
    if (this.host.locale !== "en") return badge;
    for (const card of stateOf(this.host).cards) {
      const at = (card.badges || []).findIndex((b) => cleanTagLabel(b) === badge);
      if (at >= 0 && card.badgesEn?.[at]) return cleanTagLabel(card.badgesEn[at]);
    }
    return badge;
  }

  private filterByTag(tag: string): void {
    const tags = this.selectedTags();
    this.setSelectedTags(tags.includes(tag) ? tags.filter((x) => x !== tag) : [...tags, tag]);
    this.render();
  }

  private filterByBadge(badge: string): void {
    this.setSelectedTags([]);
    this.host.ui.badgeFilter = badge;
    this.host.saveUI();
    this.render();
  }

  /**
   * 卡片长按拖动（pointer 实现）：旧版长按后才设 draggable=true，HTML5 拖拽
   * 要求 mousedown 时已 draggable，真机拖不动。现长按抬起跟手拖，松手落位：
   * 拖到左侧分类=归类，拖到列表位置=固定卡排序。右键「移动」为替补入口。
   */
  private bindLongPressDrag(row: HTMLElement, card: Card): void {
    row.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0 || this.selection.size) return;
      if ((ev.target as HTMLElement).closest("button, .pbx-badge, .pbx-link")) return;
      const startX = ev.clientX, startY = ev.clientY;
      let dragging = false;
      let ghost: HTMLElement | null = null;
      const timer = window.setTimeout(() => {
        dragging = true;
        this.dragCardId = card.id;
        row.classList.add("is-dragging");
        ghost = row.cloneNode(true) as HTMLElement;
        ghost.className += " pbx-drag-ghost";
        ghost.style.width = `${row.getBoundingClientRect().width}px`;
        document.body.append(ghost);
        moveGhost(startX, startY);
        this.host.toast(this.host.t("drag.hint"));
      }, 320);
      const moveGhost = (x: number, y: number) => {
        if (ghost) { ghost.style.left = `${x + 12}px`; ghost.style.top = `${y + 12}px`; }
      };
      const highlight = (x: number, y: number) => {
        document.querySelectorAll(".pbx-drop-tab").forEach((n) => n.classList.remove("pbx-drop-tab"));
        const rail = document.elementFromPoint(x, y)?.closest<HTMLElement>(".pbx-rail-item[data-cat-id]");
        if (rail) { rail.classList.add("pbx-drop-tab"); this.dropLine.remove(); return; }
        const rows = Array.from(this.listEl.querySelectorAll<HTMLElement>(".pbx-card:not(.is-dragging)"));
        let placed = false;
        for (const r of rows) {
          const rect = r.getBoundingClientRect();
          if (y < rect.top + rect.height / 2) { this.listEl.insertBefore(this.dropLine, r); placed = true; break; }
        }
        if (!placed && rows.length) this.listEl.append(this.dropLine);
      };
      const onMove = (mv: PointerEvent) => {
        if (!dragging) {
          if (Math.hypot(mv.clientX - startX, mv.clientY - startY) > 8) cleanup();
          return;
        }
        mv.preventDefault();
        moveGhost(mv.clientX, mv.clientY);
        highlight(mv.clientX, mv.clientY);
      };
      const onUp = (up: PointerEvent) => {
        const wasDragging = dragging;
        cleanup();
        if (!wasDragging) return;
        this.suppressClickUntil = Date.now() + 400;
        const rail = document.elementFromPoint(up.clientX, up.clientY)
          ?.closest<HTMLElement>(".pbx-rail-item[data-cat-id]");
        const catId = rail?.dataset.catId;
        const targetCat = catId ? stateOf(this.host).categories.find((c) => c.id === catId) : undefined;
        if (targetCat && targetCat.builtin !== "all" && targetCat.kind !== "bookmark-folder") {
          this.host.store.moveCard(card.id, targetCat.id);
          this.render();
          return;
        }
        this.dropCardAtLine(card.id);
      };
      const cleanup = () => {
        window.clearTimeout(timer);
        document.removeEventListener("pointermove", onMove, true);
        document.removeEventListener("pointerup", onUp, true);
        document.removeEventListener("pointercancel", cleanup, true);
        ghost?.remove(); ghost = null;
        row.classList.remove("is-dragging");
        document.querySelectorAll(".pbx-drop-tab").forEach((n) => n.classList.remove("pbx-drop-tab"));
        if (this.dragCardId === card.id) this.dragCardId = null;
      };
      document.addEventListener("pointermove", onMove, true);
      document.addEventListener("pointerup", onUp, true);
      document.addEventListener("pointercancel", cleanup, true);
    });
  }

  /** 按插入线位置落位：固定卡之间重排 order，非固定卡如实提示 */
  private dropCardAtLine(id: string): void {
    const catId = this.host.ui.activeCategoryId;
    if (catId === DELETED_VIEW) { this.dropLine.remove(); return; }
    const cards = this.currentCards().filter((c) => c.id !== id);
    const next = this.dropLine.nextElementSibling as HTMLElement | null;
    let index = cards.length;
    if (next?.dataset.cardId) {
      const at = cards.findIndex((c) => c.id === next.dataset.cardId);
      if (at >= 0) index = at;
    }
    const card = stateOf(this.host).cards.find((c) => c.id === id);
    if (card && card.categoryId !== catId && catId !== ALL_VIEW) this.host.store.moveCard(id, catId);
    if (card?.pinned) {
      const pinnedIds = cards.filter((c) => c.pinned).map((c) => c.id);
      const target = cards[index];
      const at = target?.pinned ? pinnedIds.indexOf(target.id) : pinnedIds.length;
      pinnedIds.splice(at < 0 ? pinnedIds.length : at, 0, id);
      this.host.store.reorderCards(pinnedIds);
    } else if (card && card.categoryId === catId) {
      this.host.toast(this.host.t("sort.dragPinnedOnly"));
    }
    this.dropLine.remove();
    this.render();
  }

  /** 分类长按拖动：只在同级内排序，层级（parentId）永不改变 */
  private bindCategoryDrag(node: HTMLElement, cat: Category): void {
    if (cat.builtin === "all" || cat.builtin === "import") return;
    node.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      if ((ev.target as HTMLElement).closest(".pbx-pin, .pbx-rail-expand")) return;
      const startY = ev.clientY;
      let dragging = false;
      const timer = window.setTimeout(() => {
        dragging = true;
        node.classList.add("is-dragging");
        this.host.toast(this.host.t("drag.hint"));
      }, 320);
      const onMove = (mv: PointerEvent) => {
        if (!dragging) {
          if (Math.abs(mv.clientY - startY) > 8) cleanup();
          return;
        }
        mv.preventDefault();
        document.querySelectorAll(".pbx-drop-tab").forEach((n) => n.classList.remove("pbx-drop-tab"));
        document.elementFromPoint(mv.clientX, mv.clientY)
          ?.closest<HTMLElement>(".pbx-rail-item[data-cat-id]")?.classList.add("pbx-drop-tab");
      };
      const onUp = (up: PointerEvent) => {
        const wasDragging = dragging;
        const targetId = document.elementFromPoint(up.clientX, up.clientY)
          ?.closest<HTMLElement>(".pbx-rail-item[data-cat-id]")?.dataset.catId;
        cleanup();
        if (!wasDragging || !targetId || targetId === cat.id) return;
        this.suppressClickUntil = Date.now() + 400;
        const siblings = childCategories(
          stateOf(this.host).categories.filter((c) => c.kind !== "bookmark-folder" && c.builtin !== "all" && c.builtin !== "import"),
          cat.parentId,
        );
        const ids = siblings.map((c) => c.id).filter((id) => id !== cat.id);
        const at = ids.indexOf(targetId);
        if (at < 0) return; // 不是同级：不跨层级
        ids.splice(at, 0, cat.id);
        ids.forEach((id, i) => {
          const c = stateOf(this.host).categories.find((x) => x.id === id);
          if (c) c.order = (i + 1) * 100;
        });
        this.host.store.save();
        this.render();
      };
      const cleanup = () => {
        window.clearTimeout(timer);
        document.removeEventListener("pointermove", onMove, true);
        document.removeEventListener("pointerup", onUp, true);
        document.removeEventListener("pointercancel", cleanup, true);
        node.classList.remove("is-dragging");
        document.querySelectorAll(".pbx-drop-tab").forEach((n) => n.classList.remove("pbx-drop-tab"));
      };
      document.addEventListener("pointermove", onMove, true);
      document.addEventListener("pointerup", onUp, true);
      document.addEventListener("pointercancel", cleanup, true);
    });
  }

  private onCardClick(ev: MouseEvent, card: Card, index: number): void {
    if (Date.now() < this.suppressClickUntil) return; // 刚拖拽完，忽略误触
    // #3 徽标点击不触发填入（徽标自己有 stopPropagation，这里兜底）
    if ((ev.target as HTMLElement).closest(".pbx-badge")) return;
    if (ev.metaKey || ev.ctrlKey) {
      ev.preventDefault();
      if (this.selection.has(card.id)) this.selection.delete(card.id);
      else this.selection.add(card.id);
      this.lastPicked = index;
      this.renderList();
      this.renderFoot();
      return;
    }
    if (ev.shiftKey && this.lastPicked >= 0) {
      ev.preventDefault();
      const cards = this.currentCards();
      const [a, b] = [this.lastPicked, index].sort((x, y) => x - y);
      for (let i = a; i <= b; i++) if (cards[i]) this.selection.add(cards[i].id);
      this.renderList();
      this.renderFoot();
      return;
    }
    this.selection.clear();
    this.select(index, true);
  }

  private renderDeleted(): void {
    const { t } = this.host;
    const state = stateOf(this.host);
    const items = recentlyDeleted(state);
    this.listEl.append(el("div", { class: "pbx-sub", attrs: { style: "padding:2px 12px 8px" }, text: t("recentDeleted.retention") }));
    if (!items.length) {
      this.listEl.append(el("div", { class: "pbx-empty" }, [el("div", { class: "pbx-empty-title", text: t("recentDeleted.empty") })]));
      return;
    }
    for (const card of items) {
      const cat = state.categories.find((c) => c.id === card.categoryId);
      const origin = cat ? categoryName(cat, this.host.locale) : t("recentDeleted.noOrigin");
      this.listEl.append(el("div", { class: "pbx-card", attrs: { role: "listitem" } }, [
        el("div", { class: "pbx-card-main" }, [
          el("div", { class: "pbx-card-title" }, [el("span", { class: "pbx-card-name", text: cardTitle(card, this.host.locale, state.cards) })]),
          el("div", { class: "pbx-badges" }, [this.badge(origin)]),
          el("div", { class: "pbx-card-preview" }, [
            el("span", { text: t("recentDeleted.deletedAt", { time: formatTime(card.deletedAt || 0, this.host.locale) }) }),
            el("span", { class: "pbx-deleted-remaining", text: ` · ${t("recentDeleted.remaining", { days: remainingDays(card.deletedAt || 0, Date.now()) })}` }),
          ]),
        ]),
        el("div", { class: "pbx-card-actions", attrs: { style: "opacity:1" } }, [
          el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("recentDeleted.restore"), on: { click: () => this.restore(card) } }),
          iconButton("trash", t("recentDeleted.purge"), () => this.purge(card)),
        ]),
      ]));
    }
  }

  private renderFoot(): void {
    const { t } = this.host;
    if (this.selection.size) {
      const ids = [...this.selection];
      this.footEl.replaceChildren(
        el("span", { class: "pbx-sub", text: t("batch.selected", { count: ids.length }) }),
        el("span", { class: "pbx-grow" }),
        el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("batch.move"), on: { click: () => this.batchMove(ids) } }),
        el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("batch.tag"), on: { click: () => void this.batchTag(ids) } }),
        el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("batch.export"), on: { click: () => this.batchExport(ids) } }),
        el("button", {
          class: "pbx-btn", attrs: { type: "button" }, text: t("batch.delete"),
          on: { click: async () => {
            const yes = await confirmDialog(t("batch.delete"), t("batch.deleteConfirm", { count: ids.length }), t("batch.delete"), t("edit.cancel"));
            if (!yes) return;
            this.host.store.batchDelete(ids);
            this.selection.clear();
            this.render();
          } },
        }),
        el("button", { class: "pbx-btn pbx-btn-ghost", attrs: { type: "button" }, text: t("batch.clear"), on: { click: () => { this.selection.clear(); this.renderList(); this.renderFoot(); } } }),
      );
      return;
    }
    const count = this.bookmarkFolderId !== undefined && !this.query.trim()
      ? this.bookmarkLinks().length
      : this.host.ui.activeCategoryId === DELETED_VIEW && this.bookmarkFolderId === undefined
        ? recentlyDeleted(stateOf(this.host)).length
        : this.currentCards().length + this.matchedLinks().length;
    this.footEl.replaceChildren(
      el("span", { class: "pbx-sub", text: t("count.total", { count }) }),
      el("span", { class: "pbx-grow" }),
      el("span", { class: "pbx-sub pbx-hide-compact", attrs: { title: t("sort.title") }, text: t("sort.usageOnly") }),
      // #2 AI Short 提示词社区：点击跳转浏览器
      el("button", {
        class: "pbx-btn",
        attrs: { type: "button", title: "AI Short", "aria-label": "AI Short" },
        on: { click: () => { window.open("https://www.aishort.top", "_blank", "noopener"); } },
      }, [icon("globe"), el("span", { class: "pbx-btn-label", text: t("footer.community") })]),
      el("button", {
        class: "pbx-btn pbx-btn-primary",
        attrs: { type: "button", title: t("menu.new"), "aria-label": t("menu.new") },
        on: { click: () => this.host.onEdit(null) },
      }, [icon("plus"), el("span", { class: "pbx-btn-label", text: t("menu.new") })]),
    );
    if (this.bookmarkFolderId === undefined && this.host.ui.activeCategoryId === DELETED_VIEW && count > 0) {
      this.footEl.append(el("button", {
        class: "pbx-btn",
        attrs: { type: "button" },
        text: t("recentDeleted.clear"),
        on: {
          click: async () => {
            const yes = await confirmDialog(t("recentDeleted.clear"), t("recentDeleted.clearConfirm", { count }), t("recentDeleted.clear"), t("edit.cancel"));
            if (!yes) return;
            this.host.store.clearRecentDeleted();
            this.render();
          },
        },
      }));
    }
  }

  // ---------- 批量 ----------
  private batchMove(ids: string[]): void {
    const t = this.host.t;
    const options = categorySelectOptions(stateOf(this.host), this.host.locale);
    const select = appleSelect({
      label: t("batch.move"),
      options,
      value: options[0]?.value || "",
    });
    const overlay = openOverlay({ label: t("batch.move"), onClose: () => {} });
    overlay.content(el("div", { class: "pbx-dialog", attrs: { "data-promptbox-root": "" } }, [
      dialogHead(t("batch.move"), t("edit.close"), () => overlay.close()),
      el("div", { class: "pbx-dialog-body" }, [select.root]),
      el("div", { class: "pbx-dialog-foot" }, [
        el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("edit.cancel"), on: { click: () => overlay.close() } }),
        el("button", {
          class: "pbx-btn pbx-btn-primary", attrs: { type: "button" }, text: t("edit.save"),
          on: { click: () => { this.host.store.batchMove(ids, select.value); overlay.close(); this.selection.clear(); this.render(); } },
        }),
      ]),
    ]));
  }

  private async batchTag(ids: string[]): Promise<void> {
    const t = this.host.t;
    const value = await promptDialog(t("batch.tag"), t("batch.tagPrompt"), "", t("edit.save"), t("edit.cancel"));
    if (!value) return;
    const tags = value.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
    if (!tags.length) return;
    this.host.store.batchTag(ids, tags);
    this.selection.clear();
    this.render();
  }

  private batchExport(ids: string[]): void {
    const cards = stateOf(this.host).cards.filter((c) => ids.includes(c.id));
    if (this.host.onExportCards) this.host.onExportCards(cards, "md");
    else this.host.toast(this.host.t("toast.exported"));
  }

  // ---------- 交互 ----------
  private select(index: number, insert: boolean): void {
    const cards = this.currentCards();
    if (!cards[index]) return;
    this.activeIndex = index;
    // 键盘/程序化选中超出当前窗口时先追加一页，保证目标行存在
    if (index >= this.renderedLimit) {
      this.renderedLimit = index + Panel.PAGE;
      this.renderList();
    }
    if (insert) {
      this.host.onInsert(cards[index]);
    }
    else {
      const rows = this.listEl.querySelectorAll<HTMLElement>(".pbx-card");
      rows.forEach((row, i) => {
        row.dataset.active = String(i === index);
        row.setAttribute("aria-selected", String(i === index));
      });
    }
  }

  private moveFocus(key: string): boolean {
    const active = document.activeElement as HTMLElement | null;
    if (!active || !this.root.contains(active)) return false;
    if (active === this.root) {
      this.searchInput.focus();
      return true;
    }
    const isTextInput = active.matches("textarea, select") || (active.matches("input") && active !== this.searchInput);
    if (isTextInput || (active === this.searchInput && (key === "ArrowLeft" || key === "ArrowRight"))) return false;
    const origin = active.getBoundingClientRect();
    const ox = origin.left + origin.width / 2;
    const oy = origin.top + origin.height / 2;
    const candidates = Array.from(this.root.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex="0"]',
    )).filter((node) => node !== active && node.getClientRects().length > 0);
    let best: HTMLElement | null = null;
    let bestScore = Number.POSITIVE_INFINITY;
    for (const node of candidates) {
      const rect = node.getBoundingClientRect();
      const dx = rect.left + rect.width / 2 - ox;
      const dy = rect.top + rect.height / 2 - oy;
      const primary = key === "ArrowRight" ? dx : key === "ArrowLeft" ? -dx : key === "ArrowDown" ? dy : -dy;
      if (primary <= 4) continue;
      const cross = key === "ArrowRight" || key === "ArrowLeft" ? Math.abs(dy) : Math.abs(dx);
      const score = primary + cross * 2;
      if (score < bestScore) { best = node; bestScore = score; }
    }
    if (!best) return false;
    best.focus();
    best.scrollIntoView({ block: "nearest", inline: "nearest" });
    return true;
  }

  /** Esc 先退出菜单 / 多选 / 当前焦点；没有活动选项时返回 false，由浮层关闭面板。 */
  handleEscape(): boolean {
    if (document.querySelector(".pbx-menu")) return true;
    if (this.tagMenu) { this.closeTagMenu(); return true; }
    if (this.selection.size) {
      this.selection.clear();
      this.renderList();
      this.renderFoot();
      return true;
    }
    const active = document.activeElement as HTMLElement | null;
    if (this.activeIndex >= 0) {
      this.activeIndex = -1;
      this.renderList();
      this.root.focus();
      return true;
    }
    if (active && active !== this.root && this.root.contains(active)) {
      active.blur();
      this.root.focus();
      return true;
    }
    return false;
  }

  private onKeydown(ev: KeyboardEvent): void {
    const target = ev.target as HTMLElement | null;
    // 搜索框为空时允许 ? 直接打开使用说明，避免“默认焦点在搜索框导致快捷键失效”
    const searchUsable = target === this.searchInput && !this.searchInput.value;
    const typing = !!target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable) && !searchUsable;
    if (ev.key === "?" && !typing) {
      ev.preventDefault();
      openHelpDialog(this.host.t, this.latestTag);
      return;
    }
    if (ev.key.startsWith("Arrow") && this.moveFocus(ev.key)) {
      ev.preventDefault();
      return;
    }
    if (ev.key === "Escape") {
      if (this.handleEscape()) { ev.preventDefault(); ev.stopPropagation(); }
      return;
    }
    if (ev.key === "Enter" || ev.key === " ") {
      const active = document.activeElement as HTMLElement | null;
      const row = active?.closest<HTMLElement>(".pbx-card");
      if (active && row === active && this.root.contains(row)) {
        const index = Number(row.dataset.index ?? this.activeIndex);
        const card = this.currentCards()[index >= 0 ? index : this.activeIndex];
        if (card) { ev.preventDefault(); this.host.onInsert(card); }
      }
    }
  }

  /**
   * 预览浏览界面：标题 + tag 在顶部，正文可编辑；修改后出现保存三选一
   * （本次有效默认高亮 / 覆盖保存 / 另存为新卡），底部取消 / 追加 / 替换。
   * 全程不弹变量填写，追加/替换直接填入含 {{变量}} 占位的原文。
   */
  private openPreview(card: Card): void {
    const t = this.host.t;
    const state = stateOf(this.host);
    const locale = this.host.locale;
    const localized = locale === "en" && hasLocalizedContent(card);
    const title = cardTitle(card, locale, state.cards);
    let initial = localizedCardPrompt(card, locale, state.cards);
    let selectedSave: PreviewSaveMode = "once";
    let busy = false;

    const overlay = openOverlay({ label: t("preview.title", { title }), onClose: () => this.render() });
    const unsavedDot = el("span", {
      class: "pbx-unsaved-dot",
      attrs: { title: t("preview.unsaved"), "aria-label": t("preview.unsaved"), hidden: true },
    });
    const head = el("div", { class: "pbx-dialog-head" }, [
      el("span", { class: "pbx-dialog-title", text: title }),
      unsavedDot,
      el("span", { class: "pbx-grow" }),
      el("button", {
        class: "pbx-dialog-close",
        attrs: { type: "button", "aria-label": t("edit.close"), title: t("edit.close") },
        on: { click: () => overlay.close() },
      }, [icon("close")]),
    ]);
    const tagLabels = [...cardBadges(card, locale), ...cardTags(card, locale, state.categories)]
      .filter((v, i, all) => v && all.indexOf(v) === i);
    const tagsRow = el("div", { class: "pbx-badges pbx-preview-tags" },
      tagLabels.map((label) => this.badge(label)));
    const promptArea = el("textarea", {
      class: "pbx-textarea pbx-preview-text",
      attrs: { rows: "14", "aria-label": t("edit.field.prompt") },
    }) as HTMLTextAreaElement;
    promptArea.value = initial;

    const saveChoices = el("div", { class: "pbx-preview-save", attrs: { role: "group", "aria-label": t("preview.saveMode") } });
    const choiceButtons = new Map<PreviewSaveMode, HTMLButtonElement>();
    const syncSaveChoices = () => {
      const dirty = promptArea.value !== initial;
      saveChoices.hidden = !dirty;
      unsavedDot.hidden = !dirty;
      for (const [mode, btn] of choiceButtons) {
        const active = mode === selectedSave;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-pressed", String(active));
      }
    };
    for (const [mode, label] of [
      ["once", t("preview.once")],
      ["overwrite", t("preview.overwrite")],
      ["saveAs", t("preview.saveAs")],
    ] as Array<[PreviewSaveMode, string]>) {
      const btn = el("button", {
        class: "pbx-segmented-btn",
        attrs: { type: "button", "aria-pressed": "false" },
        text: label,
        on: { click: () => { selectedSave = mode; syncSaveChoices(); } },
      }) as HTMLButtonElement;
      choiceButtons.set(mode, btn);
      saveChoices.append(btn);
    }
    promptArea.addEventListener("input", syncSaveChoices);

    const body = el("div", { class: "pbx-dialog-body" });
    const foot = el("div", { class: "pbx-dialog-foot" });

    const overwrite = (): boolean => {
      // 英文预览覆盖保存写英文正文；中文覆盖保存清英文对应（内容已变，英文不再对应）
      const updated = this.host.store.updateCard(card.id, localized
        ? { promptEn: promptArea.value }
        : { prompt: promptArea.value, titleEn: null, promptEn: null, badgesEn: null, tagsEn: null });
      if (!updated) {
        this.host.toast(t("preview.saveFailed"));
        return false;
      }
      initial = promptArea.value;
      selectedSave = "once";
      syncSaveChoices();
      this.host.toast(t("toast.saved"));
      return true;
    };

    const insert = async (target: Card, text: string, mode: "append" | "replace"): Promise<boolean> => {
      if (!this.host.onInsertText) return false;
      return this.host.onInsertText(target, text, mode);
    };

    const doInsert = async (mode: "append" | "replace") => {
      if (busy) return;
      this.host.ui.lastPreviewInsertMode = mode;
      this.host.saveUI();
      const dirty = promptArea.value !== initial;
      const action = resolvePreviewSaveMode(dirty, selectedSave);
      if (action === "saveAs") {
        renderSaveAs(mode);
        return;
      }
      busy = true;
      try {
        if (action === "overwrite" && !overwrite()) return;
        const ok = await insert(card, promptArea.value, mode);
        if (ok) overlay.close();
      } finally {
        busy = false;
      }
    };

    const renderPreview = () => {
      body.replaceChildren(tagsRow, promptArea, saveChoices);
      const remembered = this.host.ui.lastPreviewInsertMode === "append" ? "append" : "replace";
      foot.replaceChildren(
        el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("draft.cancel"), on: { click: () => overlay.close() } }),
        el("button", {
          class: `pbx-btn${remembered === "append" ? " pbx-btn-primary" : ""}`,
          attrs: { type: "button" }, text: t("draft.append"),
          on: { click: () => void doInsert("append") },
        }),
        el("button", {
          class: `pbx-btn${remembered === "replace" ? " pbx-btn-primary" : ""}`,
          attrs: { type: "button" }, text: t("draft.replace"),
          on: { click: () => void doInsert("replace") },
        }),
      );
      syncSaveChoices();
      setTimeout(() => promptArea.focus(), 0);
    };

    const renderSaveAs = (mode: "append" | "replace") => {
      const categories = railCategories(stateOf(this.host)).filter((c) => c.builtin !== "all");
      const titleInput = el("input", { class: "pbx-input", attrs: { type: "text", value: title, "aria-label": t("edit.field.title") } }) as HTMLInputElement;
      const categorySelect = appleSelect({
        label: t("edit.field.category"),
        options: categorySelectOptions(stateOf(this.host), locale),
        value: categories.some((c) => c.id === card.categoryId) ? card.categoryId : (categories[0]?.id || "cat_import"),
      });
      const tagInput = el("input", {
        class: "pbx-input",
        attrs: { type: "text", value: cardTags(card, locale, state.categories).join(", "), "aria-label": t("edit.field.tags") },
      }) as HTMLInputElement;
      const manualInitial = card.manualVars ?? extractVariables(promptArea.value).length > 0;
      const manualSelect = appleSelect({
        label: t("edit.manualVars"),
        options: [
          { value: "yes", label: t("edit.manualVarsYes") },
          { value: "no", label: t("edit.manualVarsNo") },
        ],
        value: manualInitial ? "yes" : "no",
      });
      const error = el("div", { class: "pbx-error" });
      body.replaceChildren(
        el("p", { class: "pbx-sub", text: t("preview.saveAsHint") }),
        el("div", { class: "pbx-field" }, [el("label", { class: "pbx-label", text: t("edit.field.title") }), titleInput]),
        el("div", { class: "pbx-row" }, [
          el("div", { class: "pbx-field", attrs: { style: "flex:1" } }, [el("label", { class: "pbx-label", text: t("edit.field.category") }), categorySelect.root]),
          el("div", { class: "pbx-field", attrs: { style: "flex:1" } }, [el("label", { class: "pbx-label", text: t("edit.field.tags") }), tagInput]),
        ]),
        el("div", { class: "pbx-field", attrs: { style: "flex:0 1 240px" } }, [
          el("div", { class: "pbx-label-row" }, [
            el("label", { class: "pbx-label", text: t("edit.manualVars") }),
            variableHelpButton(t),
          ]),
          manualSelect.root,
        ]),
        error,
      );
      foot.replaceChildren(
        el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("preview.back"), on: { click: renderPreview } }),
        el("button", {
          class: "pbx-btn pbx-btn-primary",
          attrs: { type: "button" },
          text: t(mode === "append" ? "preview.saveAsAppend" : "preview.saveAsReplace"),
          on: {
            click: async () => {
              if (busy) return;
              const title = titleInput.value.trim();
              if (!title) {
                error.textContent = t("edit.title.required");
                titleInput.focus();
                return;
              }
              busy = true;
              try {
                const saved = this.host.store.addCard({
                  title,
                  prompt: promptArea.value,
                  categoryId: categorySelect.value,
                  tags: tagInput.value.split(/[,，]/).map((v) => v.trim()).filter(Boolean),
                  // 另存为自定义卡：徽标用当前语言文本，不再带预置英文对应
                  badges: cardBadges(card, locale),
                  manualVars: manualSelect.value === "yes",
                  locale,
                });
                this.host.toast(t("toast.saved"));
                initial = promptArea.value;
                selectedSave = "once";
                const ok = await insert(saved, promptArea.value, mode);
                if (ok) overlay.close();
                else renderPreview();
              } catch (err) {
                error.textContent = String((err as Error).message || err);
              } finally {
                busy = false;
              }
            },
          },
        }),
      );
      setTimeout(() => { titleInput.focus(); titleInput.select(); }, 0);
    };

    const dialog = el("div", {
      class: "pbx-dialog pbx-preview-dialog",
      attrs: { "data-promptbox-root": "" },
      on: {
        keydown: (ev: KeyboardEvent) => {
          if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "s") {
            ev.preventDefault();
            ev.stopPropagation();
            if (promptArea.value !== initial) overwrite();
          }
        },
      },
    }, [head, body, foot]);
    overlay.content(dialog);
    renderPreview();
  }

  private toggleFavorite(card: Card): void {
    try {
      if (this.isFavorited(card)) this.host.store.unfavoriteCard(card.id);
      else this.host.store.favoriteCard(card.id);
      this.host.toast(this.host.t("toast.saved"));
      this.render();
    } catch (error) {
      this.host.toast(String((error as Error).message || error));
    }
  }

  // #11 置顶固定：卡片钉列表顶部，分类钉导航顶部；取消后恢复参与排序
  private togglePinCard(card: Card): void {
    card.pinned = !card.pinned;
    this.host.store.save();
    this.render();
  }

  private togglePinCategory(cat: Category): void {
    const target = stateOf(this.host).categories.find((c) => c.id === cat.id);
    if (!target) return;
    target.pinned = !target.pinned;
    this.host.store.save();
    this.render();
  }

  private openCardMenu(anchor: HTMLElement, card: Card): void {
    const t = this.host.t;
    openMenu(anchor, [
      { label: t("menu.new"), onSelect: () => this.host.onEdit(null) },
      { separator: true, label: "", onSelect: () => {} },
      { label: t("preview.button"), onSelect: () => this.openPreview(card) },
      { label: t("menu.edit"), onSelect: () => this.host.onEdit(card) },
      { label: t("menu.duplicate"), onSelect: () => { this.host.store.duplicateCard(card.id, t("card.copyTitle")); this.render(); } },
      { label: t("menu.copy"), onSelect: () => { void this.copyPrompt(card); } },
      { label: this.isFavorited(card) ? t("menu.unfavorite") : t("menu.favorite"), onSelect: () => this.toggleFavorite(card) },
      { label: t("menu.move"), onSelect: () => this.moveCard(card) },
      { separator: true, label: "", onSelect: () => {} },
      {
        label: t("menu.delete"), danger: true,
        onSelect: async () => {
          const yes = await confirmDialog(t("menu.delete"), t("card.delete.confirm", { title: cardTitle(card, this.host.locale, stateOf(this.host).cards) }), t("menu.delete"), t("edit.cancel"));
          if (!yes) return;
          this.host.store.removeCard(card.id);
          this.host.toast(t("toast.deleted"), { actionLabel: t("toast.undo"), onAction: () => { this.host.store.restoreCard(card.id); this.render(); } });
          this.render();
        },
      },
    ]);
  }

  private async copyPrompt(card: Card): Promise<void> {
    try {
      await navigator.clipboard.writeText(localizedCardPrompt(card, this.host.locale, stateOf(this.host).cards) || "");
      this.host.toast(this.host.t("toast.copied"));
    } catch {
      this.host.toast(this.host.t("toast.copyFail"));
    }
  }

  private moveCard(card: Card): void {
    const t = this.host.t;
    const options = categorySelectOptions(stateOf(this.host), this.host.locale, {
      excludeIds: new Set([card.categoryId]),
    });
    const select = appleSelect({
      label: t("menu.move"),
      options,
      value: options[0]?.value || "",
    });
    const overlay = openOverlay({ label: t("menu.move"), onClose: () => {} });
    overlay.content(el("div", { class: "pbx-dialog", attrs: { "data-promptbox-root": "" } }, [
      dialogHead(`${t("menu.move")} · ${cardTitle(card, this.host.locale, stateOf(this.host).cards)}`, t("edit.close"), () => overlay.close()),
      el("div", { class: "pbx-dialog-body" }, [select.root]),
      el("div", { class: "pbx-dialog-foot" }, [
        el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("edit.cancel"), on: { click: () => overlay.close() } }),
        el("button", {
          class: "pbx-btn pbx-btn-primary", attrs: { type: "button" }, text: t("edit.save"),
          on: { click: () => { this.host.store.moveCard(card.id, select.value); overlay.close(); this.render(); } },
        }),
      ]),
    ]));
  }

  /** 父分类下拉选项：无（顶级）+ 深度 <5 的普通分类（层级缩进），排除自身及子孙 */
  private parentOptions(excludeId?: string): Array<{ value: string; label: string }> {
    const t = this.host.t;
    const state = stateOf(this.host);
    const excluded = new Set<string>();
    if (excludeId) {
      excluded.add(excludeId);
      for (const id of descendantIds(state.categories, excludeId)) excluded.add(id);
    }
    const options = categorySelectOptions(state, this.host.locale, { excludeIds: excluded })
      .filter((o) => {
        const cat = state.categories.find((c) => c.id === o.value);
        if (!cat || (cat.builtin && cat.builtin !== "primary")) return false;
        return categoryDepth(state.categories, cat.id) < MAX_CATEGORY_DEPTH;
      })
      .map((o) => ({ value: o.value, label: o.label }));
    return [{ value: "", label: t("cat.field.parentNone") }, ...options];
  }

  private categoryErrorText(error: unknown): string {
    const t = this.host.t;
    const msg = String((error as Error).message || error);
    if (msg === "DUP_NAME") return t("toast.dupName");
    if (msg === "EMPTY_NAME") return t("toast.emptyName");
    if (msg === "INVALID_URL") return t("cat.urlInvalid");
    if (msg === "MAX_DEPTH") return t("cat.maxDepth");
    if (msg === "CYCLE") return t("cat.cycle");
    return msg;
  }

  /** 新建分类（可指定父级）：名称 + 可选链接 + 父分类 */
  private async addCategory(parentId?: string): Promise<void> {
    const t = this.host.t;
    const overlay = openOverlay({ label: t("cat.add.title"), onClose: () => {} });
    const nameInput = el("input", { class: "pbx-input", attrs: { type: "text", "aria-label": t("cat.field.name") } }) as HTMLInputElement;
    const urlInput = el("input", {
      class: "pbx-input",
      attrs: { type: "url", placeholder: "https://", "aria-label": t("cat.field.url") },
    }) as HTMLInputElement;
    const parentSelect = appleSelect({
      label: t("cat.field.parent"),
      options: this.parentOptions(),
      value: parentId || "",
    });
    const error = el("div", { class: "pbx-error" });
    const save = () => {
      try {
        const cat = this.host.store.addCategory(nameInput.value, undefined, {
          parentId: parentSelect.value || undefined,
          url: urlInput.value.trim() || undefined,
        });
        overlay.close();
        if (cat.url) this.render();
        else this.applyCategory(cat.id);
      } catch (err) {
        error.textContent = this.categoryErrorText(err);
      }
    };
    nameInput.addEventListener("keydown", (ev) => { if (ev.key === "Enter") save(); });
    overlay.content(el("div", { class: "pbx-dialog", attrs: { "data-promptbox-root": "" } }, [
      dialogHead(t("cat.add.title"), t("edit.close"), () => overlay.close()),
      el("div", { class: "pbx-dialog-body" }, [
        el("div", { class: "pbx-field" }, [el("label", { class: "pbx-label", text: t("cat.field.name") }), nameInput]),
        el("div", { class: "pbx-field" }, [el("label", { class: "pbx-label", text: t("cat.field.parent") }), parentSelect.root]),
        el("div", { class: "pbx-field" }, [
          el("label", { class: "pbx-label", text: t("cat.field.url") }),
          urlInput,
          el("div", { class: "pbx-sub", text: t("cat.field.urlHint") }),
        ]),
        error,
      ]),
      el("div", { class: "pbx-dialog-foot" }, [
        el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("edit.cancel"), on: { click: () => overlay.close() } }),
        el("button", { class: "pbx-btn pbx-btn-primary", attrs: { type: "button" }, text: t("edit.save"), on: { click: save } }),
      ]),
    ]));
    setTimeout(() => nameInput.focus(), 0);
  }

  /** 编辑分类：名称 + 链接（可清除）+ 父分类（预置分类不可移动，只改名/链接） */
  private async editCategory(cat: Category): Promise<void> {
    const t = this.host.t;
    const overlay = openOverlay({ label: t("cat.edit"), onClose: () => {} });
    const nameInput = el("input", {
      class: "pbx-input",
      attrs: { type: "text", value: categoryName(cat, this.host.locale), "aria-label": t("cat.field.name") },
    }) as HTMLInputElement;
    const urlInput = el("input", {
      class: "pbx-input",
      attrs: { type: "url", placeholder: "https://", value: cat.url || "", "aria-label": t("cat.field.url") },
    }) as HTMLInputElement;
    const parentSelect = appleSelect({
      label: t("cat.field.parent"),
      options: this.parentOptions(cat.id),
      value: cat.parentId || "",
    });
    if (cat.builtin) parentSelect.setDisabled(true);
    const error = el("div", { class: "pbx-error" });
    const save = () => {
      try {
        // 英文界面编辑带英文名的分类只改英文名，不把英文名写进中文 name
        const localizedName = this.host.locale === "en" && Boolean(cat.nameEn);
        if (localizedName) this.host.store.renameCategory(cat.id, nameInput.value, "nameEn");
        this.host.store.updateCategory(cat.id, {
          ...(localizedName ? {} : { name: nameInput.value }),
          url: urlInput.value.trim() || null,
          ...(cat.builtin ? {} : { parentId: parentSelect.value || null }),
        });
        overlay.close();
        this.render();
      } catch (err) {
        error.textContent = this.categoryErrorText(err);
      }
    };
    overlay.content(el("div", { class: "pbx-dialog", attrs: { "data-promptbox-root": "" } }, [
      dialogHead(t("cat.edit"), t("edit.close"), () => overlay.close()),
      el("div", { class: "pbx-dialog-body" }, [
        el("div", { class: "pbx-field" }, [el("label", { class: "pbx-label", text: t("cat.field.name") }), nameInput]),
        el("div", { class: "pbx-field" }, [el("label", { class: "pbx-label", text: t("cat.field.parent") }), parentSelect.root]),
        el("div", { class: "pbx-field" }, [
          el("label", { class: "pbx-label", text: t("cat.field.url") }),
          urlInput,
          el("div", { class: "pbx-sub", text: t("cat.field.urlHint") }),
        ]),
        error,
      ]),
      el("div", { class: "pbx-dialog-foot" }, [
        el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("edit.cancel"), on: { click: () => overlay.close() } }),
        el("button", { class: "pbx-btn pbx-btn-primary", attrs: { type: "button" }, text: t("edit.save"), on: { click: save } }),
      ]),
    ]));
    setTimeout(() => { nameInput.focus(); nameInput.select(); }, 0);
  }

  private shiftCategory(cat: Category, delta: number): void {
    // 只在同级内上移/下移
    const siblings = childCategories(
      stateOf(this.host).categories.filter((c) => c.kind !== "bookmark-folder" && c.builtin !== "all" && c.builtin !== "import"),
      cat.parentId,
    );
    const index = siblings.findIndex((c) => c.id === cat.id);
    const target = siblings[index + delta];
    if (!target) return;
    const a = stateOf(this.host).categories.find((c) => c.id === cat.id);
    const b = stateOf(this.host).categories.find((c) => c.id === target.id);
    if (!a || !b) return;
    const tmp = a.order;
    a.order = b.order;
    b.order = tmp;
    if (a.order === b.order) a.order += delta;
    this.host.store.save();
    this.render();
  }

  private async deleteCategory(cat: Category): Promise<void> {
    const t = this.host.t;
    const state = stateOf(this.host);
    const hasChildren = state.categories.some((c) => c.parentId === cat.id);
    const ownCount = state.cards.filter((c) => c.categoryId === cat.id && !c.deletedAt).length;
    const body = hasChildren
      ? t("cat.deleteParentConfirm", { name: categoryName(cat, this.host.locale), count: ownCount })
      : t("cat.delete.confirm", { name: categoryName(cat, this.host.locale), count: ownCount });
    const yes = await confirmDialog(t("cat.delete"), body, t("cat.delete"), t("edit.cancel"));
    if (!yes) return;
    try {
      // 预置分类走 removePresetCategory（升级不复活）；用户自建分类走 removeCategory
      if (cat.builtin === "primary") this.host.store.removePresetCategory(cat.id);
      else this.host.store.removeCategory(cat.id);
      this.bookmarkFolderId = undefined;
      this.host.ui.activeCategoryId = ALL_VIEW;
      this.host.saveUI();
      this.render();
    } catch (error) {
      this.host.toast(this.categoryErrorText(error));
    }
  }

  private restore(card: Card): void {
    const t = this.host.t;
    const state = stateOf(this.host);
    const existed = state.categories.some((c) => c.id === card.categoryId);
    let recreated = false;
    // #21：原分类不存在 → 重建同名分类（名称取自卡片 tags 兜底）后恢复
    if (!existed && card.categoryId !== "cat_import") {
      const guessed = (card.tags || []).find((tag) => tag && tag.length <= 12);
      try {
        const cat = this.host.store.addCategory(guessed || t("recentDeleted.rebuilt"));
        card.categoryId = cat.id;
        recreated = true;
      } catch {
        card.categoryId = "cat_import";
      }
    }
    this.host.store.restoreCard(card.id);
    const restoredCat = state.categories.find((c) => c.id === card.categoryId);
    const catName = restoredCat ? categoryName(restoredCat, this.host.locale) : t("recentDeleted.rebuilt");
    this.host.toast(recreated ? t("toast.restoredRebuilt") : t("toast.restored", { name: catName }));
    this.render();
  }

  private purge(card: Card): void {
    this.host.store.purgeCard(card.id);
    this.render();
  }

  /**
   * 设置页（苹果分组列表，v3.5.1 与扩展对齐）：同步卡置顶 + 通用/数据/关于，
   * 邮件并入数据组一行，说明收副标题。原右上角入口全部收进这里，全可达。
   */
  private openSettings(): void {
    const t = this.host.t;
    const overlay = openOverlay({ label: t("settings.title"), onClose: () => this.render() });
    const row = (label: string, opts: { value?: string; checked?: boolean; subtitle?: string; onSelect: () => void }) =>
      el("button", {
        class: "pbx-settings-row",
        attrs: {
          type: "button",
          ...(opts.checked !== undefined ? { role: "radio", "aria-checked": String(opts.checked) } : {}),
        },
        on: { click: opts.onSelect },
      }, [
        el("span", { class: "pbx-settings-row-main" }, [
          el("span", { class: "pbx-settings-row-label", text: label }),
          opts.subtitle ? el("span", { class: "pbx-settings-row-sub", text: opts.subtitle }) : null,
        ]),
        el("span", { class: "pbx-grow" }),
        opts.value ? el("span", { class: "pbx-settings-row-value", text: opts.value }) : null,
        opts.checked ? icon("check") : null,
        opts.checked === undefined && !opts.value ? icon("chevronRight") : null,
      ]);
    const group = (title: string, rows: HTMLElement[]) => el("div", { class: "pbx-settings-group" }, [
      el("div", { class: "pbx-settings-group-title", text: title }),
      el("div", { class: "pbx-settings-card" }, rows),
    ]);
    // 子页叠在设置之上打开：关闭/Esc/取消逐级退回设置，不直接退面板
    const closeThen = (action: () => void) => () => { action(); };
    const pickLocale = (locale: "zh" | "en") => () => {
      if (this.host.locale === locale && this.host.ui.locale === locale) return;
      this.host.ui.locale = locale;
      this.host.ui.localeUpdatedAt = Date.now();
      this.host.saveUI();
      overlay.close();
      this.host.onReload();
    };
    const newer = !!this.latestTag && compareVersions(this.latestTag, PLUGIN_VERSION_STRING) > 0;
    const searchInput = el("input", {
      class: "pbx-input pbx-settings-search",
      attrs: { type: "search", placeholder: t("settings.search"), "aria-label": t("settings.search") },
    }) as HTMLInputElement;
    const body = el("div", { class: "pbx-dialog-body pbx-settings-body" }, [
        searchInput,
        ...(this.host.onSyncSettings ? [group(t("settings.sync"), [
          row(t("settings.syncCards"), {
            value: ({ green: "🟢", yellow: "🟡", red: "🔴", gray: "⚪" } as const)[this.host.syncStatusColor?.() || "gray"],
            subtitle: this.host.syncStatusText?.(),
            onSelect: closeThen(() => this.host.onSyncSettings?.()),
          }),
        ])] : []),
        group(t("settings.general"), [
          row(t("settings.languageZh"), { checked: this.host.locale === "zh", onSelect: pickLocale("zh") }),
          row(t("settings.languageEn"), { checked: this.host.locale === "en", onSelect: pickLocale("en") }),
          row(t("bookmarks.hide"), {
            checked: Boolean(this.host.ui.bookmarksHidden),
            onSelect: () => {
              this.host.ui.bookmarksHidden = !this.host.ui.bookmarksHidden;
              if (this.host.ui.bookmarksHidden) this.bookmarkFolderId = undefined;
              this.host.saveUI();
              overlay.close();
              this.render();
            },
          }),
        ]),
        group(t("settings.data"), [
          row(t("header.import"), { onSelect: closeThen(() => this.host.onImport()) }),
          row(t("bookmarks.import"), { onSelect: closeThen(() => this.host.onImportBookmarks()) }),
          row(t("header.export") + " · " + t("header.exportMd"), { onSelect: closeThen(() => this.host.onExport("md")) }),
          row(t("header.export") + " · " + t("header.exportJson"), { onSelect: closeThen(() => this.host.onExport("json")) }),
          row(t("header.backup"), { onSelect: closeThen(() => this.host.onBackupView()) }),
          row(t("update.entry"), { onSelect: closeThen(() => this.host.onSafeUpdate()) }),
          // 邮件备份并入数据组一行（与扩展设置对齐，不单独成组）
          row(t("settings.mail"), {
            subtitle: t("header.exportMail"),
            onSelect: closeThen(() => this.host.onExport("mail")),
          }),
        ]),
        group(t("settings.about"), [
          row(t("settings.version"), {
            value: `v${PLUGIN_VERSION_STRING}` + (newer ? ` · ${t("update.available", { version: this.latestTag as string })}` : ""),
            onSelect: () => { if (newer) window.open(UPDATE_PAGE, "_blank", "noopener"); },
          }),
          row(t("header.help"), { onSelect: closeThen(() => openHelpDialog(t, this.latestTag)) }),
        ]),
      ]);
    searchInput.addEventListener("input", () => {
      const kw = searchInput.value.trim().toLowerCase();
      body.querySelectorAll<HTMLElement>(".pbx-settings-group").forEach((g) => {
        let visible = 0;
        g.querySelectorAll<HTMLElement>(".pbx-settings-row").forEach((r) => {
          const hit = !kw || (r.textContent || "").toLowerCase().includes(kw);
          r.style.display = hit ? "" : "none";
          if (hit) visible += 1;
        });
        g.style.display = visible ? "" : "none";
      });
    });
    overlay.content(el("div", { class: "pbx-dialog", attrs: { "data-promptbox-root": "" } }, [
      dialogHead(t("settings.title"), t("edit.close"), () => overlay.close()),
      body,
    ]));
  }
}

// ---------- #12 输入区快捷卡片条（与主面板共用同一份数据/卡片结构，仅 compact） ----------
export function compactCard(host: PanelHost, card: Card, onInsert: (card: Card) => void): HTMLElement {
  const title = cardTitle(card, host.locale, stateOf(host).cards);
  const labels = [...cardBadges(card, host.locale), ...cardTags(card, host.locale, stateOf(host).categories)]
    .map((v) => cleanTagLabel(v))
    .filter((v, i, all) => v && all.indexOf(v) === i)
    .slice(0, 2);
  const node = el("button", {
    class: "pbx-compact-card",
    attrs: { type: "button", title, "aria-label": host.t("aria.card", { title }) },
    on: { click: (ev: MouseEvent) => { ev.preventDefault(); onInsert(card); } },
  }, [
    el("span", { class: "pbx-compact-title", text: title }),
    el("span", { class: "pbx-compact-badges" }, labels.map((label) => {
      const badge = el("span", { class: "pbx-compact-badge", text: label });
      const color = host.ui.tagColors?.[label];
      if (color && /^#[0-9a-fA-F]{6}$/.test(color)) {
        badge.style.color = color;
        badge.style.borderColor = `${color}66`;
        badge.style.background = `${color}22`;
      }
      return badge;
    })),
  ]);
  node.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    openMenu(node, [
      { label: host.t("menu.edit"), onSelect: () => host.onEdit(card) },
      { label: host.t("menu.copy"), onSelect: () => { void navigator.clipboard?.writeText(localizedCardPrompt(card, host.locale, stateOf(host).cards) || ""); } },
    ]);
  });
  return node;
}

export function quickStrip(host: PanelHost, onInsert: (card: Card) => void): HTMLElement {
  const state = stateOf(host);
  const cards = quickCards(state).slice(0, 24);
  const strip = el("div", { class: "pbx-quickstrip", attrs: { "data-promptbox-root": "" } });
  const viewport = el("div", { class: "pbx-quick-viewport", attrs: { role: "list" } });
  if (cards.length) {
    for (const card of cards) viewport.append(compactCard(host, card, onInsert));
  } else {
    // 空状态：说明卡片从哪来，点一下直接进面板收藏
    viewport.append(el("button", {
      class: "pbx-quick-empty",
      attrs: { type: "button", title: host.t("quick.emptyHint") },
      on: { click: () => host.onOpenPanel?.() },
    }, [el("span", { text: host.t("quick.empty") })]));
  }
  const scroll = (direction: number) => viewport.scrollBy({ left: direction * Math.max(160, viewport.clientWidth * 0.7), behavior: "smooth" });
  const previous = el("button", {
    class: "pbx-icon-btn pbx-quick-arrow", attrs: { type: "button", title: host.t("quick.previous"), "aria-label": host.t("quick.previous") },
    on: { click: () => scroll(-1) },
  }, [icon("chevronRight")]);
  const next = el("button", {
    class: "pbx-icon-btn pbx-quick-arrow", attrs: { type: "button", title: host.t("quick.next"), "aria-label": host.t("quick.next") },
    on: { click: () => scroll(1) },
  }, [icon("chevronRight")]);
  const create = el("button", {
    class: "pbx-icon-btn pbx-quick-create",
    attrs: { type: "button", title: host.t("quick.create"), "aria-label": host.t("quick.create") },
    on: { click: () => host.onEdit(null) },
  }, [icon("plus")]);
  viewport.addEventListener("wheel", (ev) => {
    if (!ev.deltaY) return;
    ev.preventDefault();
    viewport.scrollLeft += ev.deltaY;
  }, { passive: false });
  strip.addEventListener("keydown", (ev) => {
    if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") return;
    const options = Array.from(strip.querySelectorAll<HTMLElement>(".pbx-compact-card, .pbx-quick-create"));
    const current = options.indexOf(document.activeElement as HTMLElement);
    if (current < 0 || !options.length) return;
    ev.preventDefault();
    const nextIndex = (current + (ev.key === "ArrowRight" ? 1 : -1) + options.length) % options.length;
    options[nextIndex].focus();
    options[nextIndex].scrollIntoView({ block: "nearest", inline: "nearest" });
  });
  strip.append(previous, viewport, next, create);
  if (!cards.length) {
    previous.style.display = "none";
    next.style.display = "none";
  }
  return strip;
}

// ---------- 编辑 / 新建 / 另存为弹窗 ----------
export interface EditorOptions {
  card: Card | null;
  presetText?: string;
  titleKey: "edit.title.add" | "edit.title.edit" | "saveAs.title";
}

export interface EditorHost {
  t: Translate;
  store: Store;
  locale: Locale;
  ui: UIPrefs;
  saveUI(): void;
  categories(): Category[];
  polish(text: string): Promise<{ text: string; via: string } | null>;
  toast(msg: string, opts?: ToastOptions): void;
  onSaved(card: Card): void;
  onClosed(): void;
}

export function openEditorDialog(host: EditorHost, options: EditorOptions, onDone: () => void): void {
  const t = host.t;
  // 关闭请求（X / Esc / 遮罩 / 取消）统一走脏检查，requestClose 在下方定义
  let requestClose: () => void = () => undefined;
  const overlay = openOverlay({
    label: t(options.titleKey),
    onClose: onDone,
    onCloseRequest: () => requestClose(),
  });
  // 英文界面编辑预置卡时编辑英文对应字段；中文界面编辑基础字段并在保存时清英文对应
  const localizedEdit = host.locale === "en" && !!options.card && hasLocalizedContent(options.card);
  const titleInput = el("input", { class: "pbx-input", attrs: { type: "text", value: options.card ? cardTitle(options.card, host.locale) : "" } });
  const categorySelect = appleSelect({
    label: t("edit.field.category"),
    options: categorySelectOptions(
      { categories: host.categories(), cards: [] } as unknown as State, host.locale),
    value: options.card?.categoryId ?? host.categories()[0]?.id ?? "",
  });
  const tagInput = el("input", { class: "pbx-input", attrs: { type: "text", value: (options.card ? cardTags(options.card, host.locale, host.categories()) : []).join(", ") } });
  const promptArea = el("textarea", { class: "pbx-textarea", attrs: { rows: "8" } });
  promptArea.value = options.card ? localizedCardPrompt(options.card, host.locale) : options.presetText ?? "";
  // 变量手动填写：默认显示自动判定（已设 manualVars 用设定值，否则看正文有无 {{变量}}）
  const manualVarsInitial =
    (options.card as (Card & { manualVars?: boolean }) | null)?.manualVars ??
    extractVariables(promptArea.value).length > 0;
  const manualVarsSelect = appleSelect({
    label: t("edit.manualVars"),
    options: [
      { value: "yes", label: t("edit.manualVarsYes") },
      { value: "no", label: t("edit.manualVarsNo") },
    ],
    value: manualVarsInitial ? "yes" : "no",
  });
  // 正文区字数 / Token 估算（实时，文案标明估算口径）
  const tokenEstimate = el("div", { class: "pbx-token-estimate", attrs: { "aria-live": "polite" } });
  const updateTokenEstimate = () => {
    tokenEstimate.textContent = t("edit.tokenEstimate", {
      chars: [...promptArea.value].length,
      tokens: estimateTokens(promptArea.value),
    });
  };
  promptArea.addEventListener("input", updateTokenEstimate);
  updateTokenEstimate();
  const errorLine = el("div", { class: "pbx-error" });
  const polishLabel = el("span", { text: t("polish.button") });
  const polishBtn = el("button", { class: "pbx-btn", attrs: { type: "button", title: t("polish.button.title") } }, [icon("sparkle"), polishLabel]);

  polishBtn.addEventListener("click", async () => {
    polishBtn.disabled = true;
    polishLabel.textContent = t("polish.running");
    try {
      const result = await host.polish(promptArea.value);
      if (result) {
        promptArea.value = result.text;
        updateTokenEstimate();
        host.toast(result.via === "template" ? t("toast.polishTemplate") : result.via === "local" ? t("toast.polishLocal") : t("toast.polishDone"));
      } else {
        host.toast(t("toast.polishFail"));
      }
    } catch {
      host.toast(t("toast.polishFail"));
    } finally {
      polishBtn.disabled = false;
      polishLabel.textContent = t("polish.button");
    }
  });

  const colorRows = el("div", { class: "pbx-tag-colors" });
  const colorPanel = el("div", { class: "pbx-color-panel" });
  colorPanel.hidden = true;
  let colorTag = "";
  let colorOriginal: string | undefined;

  const saveTagColor = (tag: string, color?: string) => {
    const colors = host.ui.tagColors || (host.ui.tagColors = {});
    if (color) colors[tag] = color;
    else delete colors[tag];
    host.saveUI();
    renderColorRows();
    onDone();
  };
  const closeColorPanel = (restore: boolean) => {
    if (restore && colorTag) saveTagColor(colorTag, colorOriginal);
    colorTag = "";
    colorOriginal = undefined;
    colorPanel.hidden = true;
    colorPanel.replaceChildren();
  };
  const renderColorRows = () => {
    const editedTags = tagInput.value.split(/[,，]/).map((s) => cleanTagLabel(s)).filter(Boolean);
    const tags = [...(options.card ? cardBadges(options.card, host.locale) : []), ...editedTags]
      .map((v) => cleanTagLabel(v))
      .filter((v, i, all) => v && all.indexOf(v) === i);
    colorRows.replaceChildren();
    if (!tags.length) {
      colorRows.append(el("span", { class: "pbx-sub", text: t("color.hint") }));
      return;
    }
    for (const tag of tags) {
      const custom = host.ui.tagColors?.[tag];
      const swatch = el("span", { class: "pbx-color-swatch" });
      if (custom) swatch.style.background = custom;
      colorRows.append(el("button", {
        class: "pbx-tag-color-chip", attrs: { type: "button", title: t("color.edit", { tag }) },
        on: { click: () => showColorPanel(tag) },
      }, [swatch, el("span", { text: tag })]));
    }
  };
  const showColorPanel = (tag: string) => {
    colorTag = tag;
    colorOriginal = host.ui.tagColors?.[tag];
    const colorInput = el("input", { class: "pbx-color-native", attrs: { type: "color", value: colorOriginal || "#0071E3", "aria-label": t("color.picker") } }) as HTMLInputElement;
    const hexInput = el("input", { class: "pbx-input pbx-color-hex", attrs: { type: "text", placeholder: "#0071E3", "aria-label": t("color.hex") } }) as HTMLInputElement;
    hexInput.value = colorOriginal || "";
    const error = el("div", { class: "pbx-error" });
    const apply = (value?: string) => {
      if (value && !/^#[0-9a-fA-F]{6}$/.test(value)) { error.textContent = t("color.invalid"); return; }
      error.textContent = "";
      saveTagColor(tag, value);
      if (value) { colorInput.value = value; hexInput.value = value; }
    };
    colorInput.addEventListener("input", () => apply(colorInput.value.toUpperCase()));
    hexInput.addEventListener("change", () => apply(hexInput.value.trim().toUpperCase()));
    hexInput.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") { ev.preventDefault(); apply(hexInput.value.trim().toUpperCase()); }
    });
    const presets = el("div", { class: "pbx-color-presets" }, ["#0071E3", "#5E5CE6", "#AF52DE", "#FF375F", "#FF9F0A", "#28C76F", "#64D2FF", "#8E8E93"].map((color) =>
      el("button", {
        class: "pbx-color-preset", attrs: { type: "button", title: color, "aria-label": color, style: `background:${color}` },
        on: { click: () => apply(color) },
      })));
    colorPanel.replaceChildren(
      el("div", { class: "pbx-row" }, [el("strong", { text: tag }), el("span", { class: "pbx-grow" }), colorInput, hexInput]),
      presets,
      error,
      el("div", { class: "pbx-row" }, [
        el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("color.default"), on: { click: () => { apply(); closeColorPanel(false); } } }),
        el("span", { class: "pbx-grow" }),
        el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("edit.cancel"), on: { click: () => closeColorPanel(true) } }),
        el("button", { class: "pbx-btn pbx-btn-primary", attrs: { type: "button" }, text: t("color.done"), on: { click: () => closeColorPanel(false) } }),
      ]),
    );
    colorPanel.hidden = false;
  };
  tagInput.addEventListener("input", () => { closeColorPanel(false); renderColorRows(); });
  renderColorRows();

  const initial = {
    title: titleInput.value,
    categoryId: categorySelect.value,
    tags: tagInput.value,
    prompt: promptArea.value,
    manualVars: manualVarsSelect.value,
  };
  const current = () => ({
    title: titleInput.value,
    categoryId: categorySelect.value,
    tags: tagInput.value,
    prompt: promptArea.value,
    manualVars: manualVarsSelect.value,
  });

  const doSave = (): boolean => {
    const title = titleInput.value.trim();
    if (!title) {
      errorLine.textContent = t("edit.title.required");
      titleInput.focus();
      return false;
    }
    const tags = tagInput.value.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
    const categoryId = categorySelect.value;
    const manualVars = manualVarsSelect.value === "yes";
    try {
      if (options.card) {
        const updated = host.store.updateCard(options.card.id, localizedEdit
          ? { titleEn: title, promptEn: promptArea.value, tagsEn: tags, categoryId, manualVars }
          : { title, prompt: promptArea.value, tags, categoryId, manualVars, titleEn: null, promptEn: null, badgesEn: null, tagsEn: null });
        if (!updated) { errorLine.textContent = t("edit.title.required"); return false; }
        host.onSaved(updated);
      } else {
        host.onSaved(host.store.addCard({ title, prompt: promptArea.value, tags, categoryId, manualVars, locale: host.locale }));
      }
      return true;
    } catch (error) {
      errorLine.textContent = String((error as Error).message || error);
      return false;
    }
  };

  /** 三选一小弹窗：返回所选动作 key，Esc/遮罩返回 null */
  const choose = (title: string, bodyText: string, actions: { key: string; label: string; primary?: boolean; danger?: boolean }[]) =>
    new Promise<string | null>((resolve) => {
      let settled = false;
      const box = openOverlay({
        label: title,
        onClose: () => { if (!settled) resolve(null); },
      });
      const finish = (key: string | null) => { settled = true; resolve(key); box.close(); };
      box.content(el("div", { class: "pbx-dialog", attrs: { "data-promptbox-root": "" } }, [
        dialogHead(title, t("edit.close"), () => finish(null)),
        el("div", { class: "pbx-dialog-body" }, [el("p", { class: "pbx-sub", text: bodyText })]),
        el("div", { class: "pbx-dialog-foot" }, actions.map((a) => el("button", {
          class: `pbx-btn${a.primary ? " pbx-btn-primary" : ""}`,
          attrs: { type: "button", ...(a.danger ? { style: "color:var(--pbx-danger)" } : {}) },
          text: a.label,
          on: { click: () => finish(a.key) },
        }))),
      ]));
    });

  const saveBtn = el("button", { class: "pbx-btn pbx-btn-primary", attrs: { type: "button" }, text: t("edit.save") });
  saveBtn.addEventListener("click", () => {
    if (doSave()) overlay.close();
  });

  requestClose = async () => {
    if (!isDirty(initial, current())) {
      overlay.close();
      return;
    }
    const pick = await choose(t("edit.dirtyTitle"), t("edit.dirtyBody"), [
      { key: "keep", label: t("edit.keepEditing") },
      { key: "discard", label: t("edit.discard"), danger: true },
      { key: "save", label: t("edit.save"), primary: true },
    ]);
    if (pick === "discard") overlay.close();
    else if (pick === "save" && doSave()) overlay.close();
  };

  const body = el("div", { class: "pbx-dialog-body" }, [
    el("div", { class: "pbx-field" }, [el("label", { class: "pbx-label", text: t("edit.field.title") }), titleInput]),
    el("div", { class: "pbx-row" }, [
      el("div", { class: "pbx-field", attrs: { style: "flex:1" } }, [el("label", { class: "pbx-label", text: t("edit.field.category") }), categorySelect.root]),
      el("div", { class: "pbx-field", attrs: { style: "flex:1" } }, [el("label", { class: "pbx-label", text: t("edit.field.tags") }), tagInput]),
    ]),
    el("div", { class: "pbx-field" }, [colorRows, colorPanel]),
    el("div", { class: "pbx-row" }, [
      el("div", { class: "pbx-field", attrs: { style: "flex:0 1 240px" } }, [
        el("div", { class: "pbx-label-row" }, [
          el("label", { class: "pbx-label", text: t("edit.manualVars") }),
          variableHelpButton(t),
        ]),
        manualVarsSelect.root,
      ]),
    ]),
    el("div", { class: "pbx-field" }, [
      el("div", { class: "pbx-row" }, [el("label", { class: "pbx-label", text: t("edit.field.prompt") }), el("span", { class: "pbx-grow" }), polishBtn]),
      promptArea,
      tokenEstimate,
    ]),
    errorLine,
  ]);

  overlay.content(el("div", { class: "pbx-dialog", attrs: { "data-promptbox-root": "" } }, [
    dialogHead(t(options.titleKey), t("edit.close"), () => requestClose()),
    body,
    el("div", { class: "pbx-dialog-foot" }, [
      el("button", { class: "pbx-btn", attrs: { type: "button" }, text: t("edit.cancel"), on: { click: () => requestClose() } }),
      saveBtn,
    ]),
  ]));
  setTimeout(() => titleInput.focus(), 0);
}

export function notify(host: PanelHost, key: string): void {
  toast(host.t(key));
}

/** 使用说明：项目地址 + 反馈邮箱 + 快捷键 + 手动更新入口 */
export function openHelpDialog(t: Translate, latest?: string | null): void {
  const overlay = openOverlay({ label: t("help.title"), onClose: () => undefined });
  const rows: [string, string][] = [
    ["↑ ↓", t("help.move")],
    ["Enter / Space", t("help.insert")],
    [t("help.ctrlClick"), t("help.multi")],
    ["Shift + 点击", t("help.range")],
    ["← →", t("help.strip")],
    ["?", t("help.open")],
    ["Esc", t("help.escape")],
  ];
  const newer = !!latest && compareVersions(latest, PLUGIN_VERSION_STRING) > 0;
  const versionTag = newer ? latest! : PLUGIN_VERSION_STRING;
  const command = `dsh plugin --profile <profile> add dsh-promptbox@github:Mougic/dsh-promptbox#v${versionTag}`;

  const metaRow = (label: string, node: HTMLElement) =>
    el("div", { class: "pbx-help-row" }, [el("span", { class: "pbx-help-key", text: label }), node]);

  const link = (href: string, text: string, external = true) => el("a", {
    class: "pbx-link",
    text,
    attrs: external ? { href, target: "_blank", rel: "noreferrer noopener" } : { href },
  });

  // 手动更新：先展开详情，再给 Releases 链接与可复制命令，不自动执行任何脚本
  const updateBody = el("div", { class: "pbx-help-meta", attrs: { hidden: "" } }, [
    el("div", { class: "pbx-sub", text: t("help.updateHint") }),
    el("code", { class: "pbx-code", text: command }),
    el("div", { class: "pbx-row" }, [
      link(UPDATE_PAGE, t("help.openReleases")),
      el("button", {
        class: "pbx-btn",
        attrs: { type: "button" },
        text: t("help.copyCommand"),
        on: {
          click: async () => {
            try {
              await navigator.clipboard.writeText(command);
              toast(t("help.copied"));
            } catch {
              toast(t("help.copied"));
            }
          },
        },
      }),
    ]),
  ]);
  const versionLine = el("div", { class: "pbx-sub", text: newer
    ? `${t("help.currentVersion", { version: PLUGIN_VERSION_STRING })} · ${t("help.latestVersion", { version: versionTag })}`
    : t("help.currentVersion", { version: PLUGIN_VERSION_STRING }) });
  const updateBtn = el("button", {
    class: "pbx-btn",
    attrs: { type: "button", "aria-expanded": "false" },
    text: t("help.manualUpdate"),
    on: {
      click: () => {
        const open = updateBody.hidden;
        updateBody.hidden = !open;
        updateBtn.setAttribute("aria-expanded", String(open));
      },
    },
  });

  overlay.content(el("div", { class: "pbx-dialog", attrs: { "data-promptbox-root": "" } }, [
    dialogHead(t("help.title"), t("edit.close"), () => overlay.close()),
    el("div", { class: "pbx-dialog-body" }, [
      metaRow(t("help.project"), link("https://github.com/Mougic/dsh-promptbox", "github.com/Mougic/dsh-promptbox")),
      metaRow(t("help.feedback"), link("mailto:542712687@qq.com?subject=PromptBox%20%E5%8F%8D%E9%A6%88", "542712687@qq.com", false)),
      el("div", { class: "pbx-menu-sep" }),
      versionLine,
      updateBtn,
      updateBody,
      el("div", { class: "pbx-menu-sep" }),
      ...rows.map(([key, desc]) => el("div", { class: "pbx-help-row" }, [
        el("kbd", { class: "pbx-kbd", text: key }),
        el("span", { text: desc }),
      ])),
    ]),
    el("div", { class: "pbx-dialog-foot" }, [
      el("button", { class: "pbx-btn pbx-btn-primary", attrs: { type: "button" }, text: t("help.close"), on: { click: () => overlay.close() } }),
    ]),
  ]));
}

// ---------- 备份查看：状态行 + 快照列表 + 立即备份（备份并更新在设置里） ----------
export interface BackupDialogHost {
  t: Translate;
  locale: Locale;
  list(): Snapshot[];
  onBackupNow(): void;
  onExportSnapshot(id: string, kind: "md" | "json"): void;
  onDeleteSnapshot(id: string): void;
  onClosed(): void;
}

export function openBackupDialog(host: BackupDialogHost): void {
  const t = host.t;
  const overlay = openOverlay({ label: t("backup.title"), onClose: host.onClosed });
  const statusEl = el("p", { class: "pbx-sub pbx-backup-status", attrs: { role: "status" } });
  const listEl = el("div", { class: "pbx-backup-list" });

  const render = () => {
    const items = host.list();
    statusEl.textContent = items.length
      ? t("backup.status", { time: formatTime(items[0].at, host.locale), count: items.length })
      : t("backup.statusNone", { count: 0 });
    listEl.replaceChildren();
    if (!items.length) {
      listEl.append(el("div", { class: "pbx-empty" }, [
        el("div", { class: "pbx-empty-title", text: t("backup.snapshots.empty") }),
      ]));
      return;
    }
    for (const snap of items) {
      const exportBtn = el("button", {
        class: "pbx-btn",
        attrs: { type: "button", "aria-haspopup": "menu" },
        text: t("backup.export"),
        on: {
          click: (ev: MouseEvent) => {
            openMenu(ev.currentTarget as HTMLElement, [
              { label: t("backup.exportMd"), onSelect: () => host.onExportSnapshot(snap.id, "md") },
              { label: t("backup.exportJson"), onSelect: () => host.onExportSnapshot(snap.id, "json") },
            ]);
          },
        },
      });
      listEl.append(el("div", { class: "pbx-backup-item" }, [
        el("span", { class: "pbx-backup-date", text: formatTime(snap.at, host.locale) }),
        el("span", { class: "pbx-grow" }),
        exportBtn,
        iconButton("trash", t("backup.deleteSnapshot"), () => { host.onDeleteSnapshot(snap.id); render(); }),
      ]));
    }
  };
  render();

  overlay.content(el("div", { class: "pbx-dialog", attrs: { "data-promptbox-root": "" } }, [
    dialogHead(t("backup.title"), t("edit.close"), () => overlay.close()),
    el("div", { class: "pbx-dialog-body" }, [statusEl, listEl]),
    el("div", { class: "pbx-dialog-foot" }, [
      el("button", { class: "pbx-btn pbx-btn-primary", attrs: { type: "button" }, text: t("backup.now"), on: { click: () => { host.onBackupNow(); render(); } } }),
    ]),
  ]));
}

export type { SortMode };
