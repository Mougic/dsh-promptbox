// entry-position.ts — 扩展入口拖动/靠边吸附/面板跟随定位的纯函数（可单测）。
// 口径：入口全局一致位置（不按站点区分），存 chrome.storage.local；
// 松手按入口中心吸附左/右边缘，上下钳制在可视区内；窗口尺寸变化时重新钳制。

export interface EntrySize {
  width: number;
  height: number;
}

export interface Viewport {
  width: number;
  height: number;
}

export interface EntryPosition {
  /** 入口左上角坐标（视口坐标系，position:fixed） */
  left: number;
  top: number;
  /** 吸附侧：面板展开方向据此决定 */
  side: "left" | "right";
}

export const ENTRY_MARGIN = 12;
export const DRAG_THRESHOLD_PX = 6;
export const ENTRY_POSITION_KEY = "dsh.promptbox.ext.entryPosition.v1";

function finite(n: unknown, fallback: number): number {
  return typeof n === "number" && Number.isFinite(n) ? n : fallback;
}

/** 拖动判定：位移超过阈值才算拖动，阈值内算点击（打开/关闭面板） */
export function isDragMovement(dx: number, dy: number, threshold: number = DRAG_THRESHOLD_PX): boolean {
  return Math.hypot(finite(dx, 0), finite(dy, 0)) > threshold;
}

/** 把位置钳制在可视区内（四边留 margin；入口比视口还大时贴左上 margin） */
export function clampEntryPosition(
  pos: { left: number; top: number },
  size: EntrySize,
  viewport: Viewport,
  margin: number = ENTRY_MARGIN,
): { left: number; top: number } {
  const maxLeft = Math.max(margin, viewport.width - size.width - margin);
  const maxTop = Math.max(margin, viewport.height - size.height - margin);
  return {
    left: Math.min(Math.max(finite(pos.left, margin), margin), maxLeft),
    top: Math.min(Math.max(finite(pos.top, margin), margin), maxTop),
  };
}

/** 松手吸附：按入口中心落在左/右半区吸附对应边缘，上下钳制不越界 */
export function snapEntryPosition(
  pos: { left: number; top: number },
  size: EntrySize,
  viewport: Viewport,
  margin: number = ENTRY_MARGIN,
): EntryPosition {
  const clamped = clampEntryPosition(pos, size, viewport, margin);
  const centerX = clamped.left + size.width / 2;
  const side: "left" | "right" = centerX <= viewport.width / 2 ? "left" : "right";
  const left = side === "left" ? margin : Math.max(margin, viewport.width - size.width - margin);
  return { left, top: clamped.top, side };
}

/** 默认位置：右下角（与旧浮层口径一致） */
export function defaultEntryPosition(size: EntrySize, viewport: Viewport, margin: number = ENTRY_MARGIN): EntryPosition {
  return snapEntryPosition(
    { left: viewport.width - size.width - margin, top: viewport.height - size.height - margin },
    size,
    viewport,
    margin,
  );
}

/** 解析持久化位置；非法/损坏返回 null（上层用默认位置，不抛错） */
export function parseEntryPosition(raw: string | null | undefined): EntryPosition | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object") return null;
    const left = finite(data.left, NaN);
    const top = finite(data.top, NaN);
    if (!Number.isFinite(left) || !Number.isFinite(top)) return null;
    const side = data.side === "left" || data.side === "right" ? data.side : left <= 0 ? "left" : "right";
    return { left, top, side };
  } catch {
    return null;
  }
}

export function serializeEntryPosition(pos: EntryPosition): string {
  return JSON.stringify({ left: Math.round(pos.left), top: Math.round(pos.top), side: pos.side });
}

/**
 * 面板跟随定位：入口靠左吸附时面板在入口右侧展开，靠右时向左展开；
 * 横向空间不足时钳制进可视区（小屏面板近全宽时贴边），纵向与入口对齐后钳制。
 */
export function panelPlacement(
  entry: EntryPosition & EntrySize,
  panel: EntrySize,
  viewport: Viewport,
  margin: number = ENTRY_MARGIN,
  gap: number = 8,
): { left: number; top: number } {
  const preferredLeft =
    entry.side === "left" ? entry.left + entry.width + gap : entry.left - panel.width - gap;
  const maxLeft = Math.max(margin, viewport.width - panel.width - margin);
  const left = Math.min(Math.max(preferredLeft, margin), maxLeft);
  // 纵向：优先与入口顶对齐；入口靠下时面板底与入口底对齐，避免溢出底部
  const preferredTop =
    entry.top + panel.height <= viewport.height - margin
      ? entry.top
      : entry.top + entry.height - panel.height;
  const maxTop = Math.max(margin, viewport.height - panel.height - margin);
  const top = Math.min(Math.max(preferredTop, margin), maxTop);
  return { left, top };
}
