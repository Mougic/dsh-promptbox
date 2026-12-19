// PromptBox 数据模型（规格 2.2）
export type BuiltinTab = "quick" | "all" | "import" | "primary";

export interface Category {
  id: string; // builtin 固定 id 或 cat_xxx
  name: string;
  nameEn?: string;
  builtin?: BuiltinTab;
  order: number;
  /** 置顶固定：钉在导航栏顶部，不参与排序 */
  pinned?: boolean;
  /** 父分类 id（v3.2 多级分类，扁平存储）；缺省 = 顶级，最多 5 级 */
  parentId?: string;
  /** 可选链接（v3.2）：仅 http/https；点击该分类新窗口跳转，无链接保持筛选行为 */
  url?: string;
  /** "bookmark-folder" = 浏览器收藏夹导入的文件夹节点（分类栏底部收藏夹区渲染，不进卡片分类选择） */
  kind?: "bookmark-folder";
  /** 分类内容/顺序/置顶最近修改时间（同步 LWW）；旧数据缺省=0，靠快照 exportedAt 兜底裁决 */
  updatedAt?: number;
  /** 分类墓碑删除时间；墓碑存 State.deletedCategories，不进导航渲染 */
  deletedAt?: number;
}

/** 已清理墓碑的紧凑账本条目：墓碑本体超期清理后仍防旧设备复活 */
export interface TombstoneLedgerEntry {
  id: string;
  kind: "card" | "category";
  deletedAt: number;
}

/** 链接项（v3.2 收藏夹书签）：独立存储，不占卡片；folderId 指向 kind=bookmark-folder 的分类，null = 收藏夹根层 */
export interface LinkItem {
  id: string; // lnk_xxx
  title: string;
  url: string; // 仅 http/https（入库已校验规范化）
  folderId: string | null;
  order: number;
  createdAt: number;
  source?: "bookmark";
}

export interface Card {
  id: string; // pp_xxx
  presetId?: string;
  presetVersion?: number;
  /** 预置卡内容的指纹：与当前预置比对，判断「预置本身是否变过」 */
  presetHash?: string;
  userModified?: boolean;
  title: string;
  titleEn?: string;
  prompt: string;
  promptEn?: string;
  categoryId: string;
  tags: string[];
  badges: string[];
  /** 预置标签的英文对应项（与 badges 一一对应；用户卡可缺省） */
  badgesEn?: string[];
  /** 标签英文对应项（导入/导出保留；界面筛选仍以 tags 为准） */
  tagsEn?: string[];
  order: number;
  createdAt: number;
  updatedAt: number;
  usageCount: number;
  lastUsedAt?: number;
  deletedAt?: number;
  sourceCardId?: string;
  /** 置顶固定：钉在列表顶部，不参与使用频率排序 */
  pinned?: boolean;
  /**
   * 填入时是否手动填充 {{变量}}（v2.9 三态）：
   * true=弹窗填充变量；false=原样填入、不弹窗；
   * undefined=自动判定（正文含 {{变量}} 才弹窗）。旧数据无此字段即自动。
   */
  manualVars?: boolean;
  /** 同步冲突另存版标记：指向原卡 id，UI 显示橙点（不弹窗） */
  conflictOf?: string;
  conflictAt?: number;
  /** 上次同步达成一致时本卡内容哈希（共同祖先），双端同改检测用；不进导出 */
  baseHash?: string;
}

export interface State {
  version: 1;
  revision: number;
  categories: Category[];
  cards: Card[];
  /** 收藏夹链接项（v3.2）；旧数据无此字段 = 空 */
  links?: LinkItem[];
  /** 用户删除过的预置卡 presetId，升级时不复活（规格 3.8），上限 200 LRU */
  dismissedPresetIds?: string[];
  /** 用户删除过的预置分类 id，升级时分类与其下预置卡均不复活，上限 200 LRU */
  dismissedPresetCats?: string[];
  /** 分类墓碑（同步防复活）；旧数据无此字段 = 空 */
  deletedCategories?: Category[];
  /** 超期墓碑清理后的紧凑账本（防旧设备复活）；旧数据无此字段 = 空 */
  tombstoneLedger?: TombstoneLedgerEntry[];
}

/** 邮件自动备份频率：关闭 / 每天 / 每周 / 每月 */
export type MailAutoFrequency = "off" | "daily" | "weekly" | "monthly";

/** 备份记录（localStorage dsh.prompt-Box.backup.v1） */
export interface BackupRecord {
  lastBackupAt: number;
  lastExportAt: number;
  lastMdExportAt: number;
  lastJsonExportAt: number;
  lastReminderAt: number;
  exports: Array<{ type: string; at: number }>;
  /** 邮件自动备份频率，默认 "off" */
  mailAutoFrequency: MailAutoFrequency;
  /** 上次邮件备份发送时间戳，0=从未发送 */
  lastMailBackupAt: number;
  /** 自动邮件备份最近一次失败时间戳，0=无失败（退避判定用） */
  mailAutoFailAt?: number;
  /** 自动邮件备份最近一次失败原因（固定 kind/code，不含邮箱与授权码） */
  mailAutoFailReason?: string;
}

export interface UIPrefs {
  activeCategoryId: string;
  tagFilter: string;
  /** 多标签 AND 筛选（与 tagFilter 同步：tagFilter 保留首个标签兼容旧逻辑） */
  tagFilters?: string[];
  /** 预置小类（badge）筛选，与 tagFilter 互斥展示 */
  badgeFilter?: string;
  locale: "auto" | "zh" | "en";
  /** 语言改动时间（同步通用设置谁新听谁） */
  localeUpdatedAt?: number;
  searchHistory: string[];
  lastCategoryId: string;
  draftConflictPolicy?: "ask" | "append" | "replace";
  draftConflictUntil?: number;
  /** 每个分类的排序策略：manual=拖拽顺序，usage=使用频率降序（默认） */
  sortByCategory?: Record<string, "manual" | "usage">;
  /** 布局模式记忆：标准 / 窄紧凑 */
  layoutMode?: "standard" | "compact";
  /** 徽标颜色自定义：tag/badge 名 → hex 色值（全局同名标签统一） */
  tagColors?: Record<string, string>;
  /** 预览浏览界面上次使用的填入方式（追加 / 替换），下次高亮默认 */
  lastPreviewInsertMode?: "append" | "replace";
  /** 侧栏收起的多级分类 / 收藏夹文件夹 id（v3.2） */
  collapsedCategoryIds?: string[];
  /** 收藏夹根节点是否收起（v3.2） */
  bookmarksCollapsed?: boolean;
  /** 设置里隐藏收藏夹区（v3.2） */
  bookmarksHidden?: boolean;
  /** 全局 Profile 前缀（C7）：开关开时每次填入自动带前缀，默认关不打扰 */
  profileEnabled?: boolean;
  profilePrefix?: string;
  /** 重复卡检测（C7）：保存时提示疑似重复，默认关 */
  duplicateCheck?: boolean;
}
