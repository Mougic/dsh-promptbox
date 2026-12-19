// panel-gestures.ts — 面板手势/标签展示/sheet 栈/拖动排序纯判定（C3 从 panel-view.ts 抽出）。
// panel-view.ts re-export 保持既有导入路径不变。

// ---------- 手势纯判定（panel.ts 事件层调用，可单测） ----------

/** 卡片滑动露出宽度：右滑收藏 84px、左滑编辑+删除 144px */
export const SWIPE_FAV_WIDTH = 84;
export const SWIPE_EDIT_DELETE_WIDTH = 144;

/**
 * 滑动松手判定（苹果式）：轻滑停在露出态等点按；滑过最大行程一半
 * （右滑行程上限 120、左滑 180）松手执行主要操作（右滑=收藏、左滑=删除）；
 * 滑回原位附近取消。
 */
export function swipeOutcome(dx: number): "favorite" | "delete" | "reveal-left" | "reveal-right" | "cancel" {
  if (dx > 60) return "favorite";
  if (dx < -90) return "delete";
  if (dx > 24) return "reveal-left";
  if (dx < -24) return "reveal-right";
  return "cancel";
}

/** sheet 顶部拖动下滑关闭阈值（px） */
export const SHEET_CLOSE_DY = 80;
export function sheetDragShouldClose(dy: number): boolean {
  return dy > SHEET_CLOSE_DY;
}

/** 列表顶部下拉刷新阈值（px） */
export const PULL_REFRESH_DY = 64;
export function pullRefreshShouldTrigger(dy: number): boolean {
  return dy > PULL_REFRESH_DY;
}

// ---------- v3.5：标签展示 / sheet 逐级退 / 长按拖动纯判定（panel.ts 事件层调用） ----------

/**
 * 标签 chips 展示集：全部标签截断 limit 个，但已选标签必须都在场——
 * 否则选满截断外的标签后无处点按取消（只能全清）。已选缺席的补在末尾。
 */
export function tagChipsForDisplay(
  allTags: string[],
  selected: Iterable<string>,
  limit = 24,
): string[] {
  const shown = [...new Set(allTags)].slice(0, Math.max(0, limit));
  for (const tag of selected) if (tag && !shown.includes(tag)) shown.push(tag);
  return shown;
}

/**
 * sheet 导航栈：从子界面打开新子界面时把当前页压栈（如设置→子页），
 * 返回/Esc/下滑只退一级（子页→设置→列表/面板），不直接关面板。
 * 从列表打开、或打开同页（重复点设置齿轮）不压栈。
 */
export function pushSheetStack<T extends { kind: string }>(
  stack: T[],
  from: T,
  to: T,
  keyOf: (sheet: T) => string,
): T[] {
  if (from.kind === "list" || to.kind === "list") return stack;
  if (keyOf(from) === keyOf(to)) return stack;
  return [...stack, from];
}

/** 退一级：返回上一页与新栈；栈空时 target=null（调用方回列表） */
export function popSheetStack<T>(stack: T[]): { stack: T[]; target: T | null } {
  if (!stack.length) return { stack, target: null };
  return { stack: stack.slice(0, -1), target: stack[stack.length - 1] };
}

/** 把 draggedId 移到 targetId 之前/之后，返回新顺序；任一 id 不在场或相同则原样返回 */
export function reorderIds(
  ids: string[],
  draggedId: string,
  targetId: string,
  before: boolean,
): string[] {
  if (draggedId === targetId || !ids.includes(draggedId) || !ids.includes(targetId)) {
    return [...ids];
  }
  const rest = ids.filter((id) => id !== draggedId);
  const at = rest.indexOf(targetId) + (before ? 0 : 1);
  rest.splice(at, 0, draggedId);
  return rest;
}

/** 与相邻项交换（右键菜单上移/下移替补入口）；越界原样返回 */
export function stepReorderIds(ids: string[], id: string, delta: -1 | 1): string[] {
  const at = ids.indexOf(id);
  const swap = at + delta;
  if (at < 0 || swap < 0 || swap >= ids.length) return [...ids];
  const next = [...ids];
  [next[at], next[swap]] = [next[swap], next[at]];
  return next;
}

/** 卡片可否拖入该分类：与 store.moveCard 口径一致（全部/收藏夹文件夹不可） */
export function canDropCardOnCategory(cat: any): boolean {
  return Boolean(cat) && cat.kind !== "bookmark-folder" && cat.builtin !== "all";
}

/**
 * 分类可否长按拖动排序：内置快捷/全部/新导入位置固定不可拖，
 * 收藏夹文件夹不走卡片分类排序；预置与自定义可拖（只同级，见 categorySiblingIds）。
 */
export function canReorderCategory(cat: any): boolean {
  return (
    Boolean(cat) &&
    cat.kind !== "bookmark-folder" &&
    cat.builtin !== "quick" &&
    cat.builtin !== "all" &&
    cat.builtin !== "import"
  );
}

/** 同级可排序分类 id（同 parentId、按 order/name 排序）：拖动不跨级、不破坏层级 */
export function categorySiblingIds(categories: any[], catId: string): string[] {
  const cat = (categories || []).find((c: any) => c.id === catId);
  if (!cat || !canReorderCategory(cat)) return [];
  const parentId = cat.parentId || undefined;
  return (categories || [])
    .filter((c: any) => canReorderCategory(c) && (c.parentId || undefined) === parentId)
    .sort((a: any, b: any) => (a.order ?? 0) - (b.order ?? 0) || String(a.name).localeCompare(String(b.name)))
    .map((c: any) => c.id);
}
