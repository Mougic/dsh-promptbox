// ui.ts — 无框架的 DOM 小工具：元素构造、图标、浮层（含焦点陷阱）、菜单、Toast
// 约定：用户内容一律走 textContent / textNode，只有内置静态 SVG 图标使用 innerHTML。
import { clampPopover } from "./logic.ts";

export const ROOT_MARK = "data-promptbox-root";

/**
 * z-index 层级表（v3.2 统一，禁止各浮层自定小 z-index 被面板遮罩盖住）：
 *   面板/弹窗遮罩 .pbx-overlay      2147483000
 *   下拉/菜单/标签菜单/说明浮层      2147483600（挂顶层容器，见 mountTopLayer）
 *   Toast                            2147483700
 * 「全部标签」下拉曾因 z-index:30 被遮罩盖住点击无选项，即此表要防的回归。
 */
export const Z_INDEX = { overlay: 2147483000, dropdown: 2147483600, toast: 2147483700 } as const;

let topLayer: HTMLElement | null = null;

/**
 * 把浮层挂到 body 末尾的顶层容器：脱离面板 overflow 裁剪与层叠上下文，
 * 每次挂载都把容器移到 body 最后，保证在最新打开的遮罩之上。
 */
export function mountTopLayer(node: HTMLElement): void {
  if (!topLayer || !topLayer.isConnected) {
    topLayer = el("div", { class: "pbx-top-layer", attrs: { [ROOT_MARK]: "" } });
  }
  document.body.append(topLayer);
  topLayer.append(node);
}

export interface ElProps {
  class?: string;
  text?: string;
  title?: string;
  attrs?: Record<string, string | number | boolean | null | undefined>;
  dataset?: Record<string, string>;
  on?: Partial<Record<keyof HTMLElementEventMap, (ev: any) => void>>;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: ElProps = {},
  children: (Node | string | null | undefined)[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.class) node.className = props.class;
  if (props.text !== undefined) node.textContent = props.text;
  if (props.title) node.title = props.title;
  if (props.attrs) {
    for (const [k, v] of Object.entries(props.attrs)) {
      if (v === undefined || v === null || v === false) continue;
      node.setAttribute(k, v === true ? "" : String(v));
    }
  }
  if (props.dataset) for (const [k, v] of Object.entries(props.dataset)) node.dataset[k] = v;
  if (props.on) for (const [k, fn] of Object.entries(props.on)) node.addEventListener(k, fn as EventListener);
  for (const child of children) {
    if (child === null || child === undefined) continue;
    node.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

const ICONS = {
  star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8L3.6 9.7l5.8-.8z"/></svg>',
  starFilled: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8L3.6 9.7l5.8-.8z"/></svg>',
  // 极简线稿书签：竖直绶带 + 底部 V 形尖角 + 中心空心圆角五角星
  bookmark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M7 4.2h10a1.6 1.6 0 0 1 1.6 1.6v14.6L12 16.1l-6.6 4.3V5.8A1.6 1.6 0 0 1 7 4.2z"/><path d="M12 8.1l1.1 2.2 2.4.4-1.8 1.7.4 2.4-2.1-1.1-2.1 1.1.4-2.4-1.8-1.7 2.4-.4z"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="6.4"/><path d="M16 16l4 4"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v10m0 0l-3.4-3.4M12 14l3.4-3.4M5 18h14"/></svg>',
  upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V6m0 0L8.6 9.4M12 6l3.4 3.4M5 18h14"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4.8h6V7M6.5 7l.8 12.2h9.4L17.5 7"/></svg>',
  sparkle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M12 3.5l1.8 4.7 4.7 1.8-4.7 1.8L12 16.5l-1.8-4.7L5.5 10l4.7-1.8z"/><path d="M18.5 15.5l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 1.8"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><path d="M4.5 19.5l.9-3.7L15.9 5.3a1.7 1.7 0 0 1 2.4 0l.4.4a1.7 1.7 0 0 1 0 2.4L8.2 18.6z"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="9" y="9" width="10.5" height="10.5" rx="2"/><path d="M14.5 6.5V6a1.8 1.8 0 0 0-1.8-1.8H6A1.8 1.8 0 0 0 4.2 6v6.7A1.8 1.8 0 0 0 6 14.5h.5"/></svg>',
  folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M3.8 8.2V6.6a1.6 1.6 0 0 1 1.6-1.6h3.9l1.9 2h7.4a1.6 1.6 0 0 1 1.6 1.6v8.8a1.6 1.6 0 0 1-1.6 1.6H5.4a1.6 1.6 0 0 1-1.6-1.6z"/></svg>',
  chevronDown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10l5 5 5-5"/></svg>',
  chevronRight: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 7l5 5-5 5"/></svg>',
  arrowUp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V6m0 0l-5 5m5-5l5 5"/></svg>',
  arrowDown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v13m0 0l5-5m-5 5l-5-5"/></svg>',
  tag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M4.6 12.4l7-7.4h7.8v7.8l-7.4 7a1.6 1.6 0 0 1-2.3 0l-5.1-5.1a1.6 1.6 0 0 1 0-2.3z"/><circle cx="15.4" cy="8.6" r="1.2"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  sort: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M5 7h9M5 12h6M5 17h3"/></svg>',
  grip: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="7" r="1.4"/><circle cx="15" cy="7" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="9" cy="17" r="1.4"/><circle cx="15" cy="17" r="1.4"/></svg>',
  globe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><path d="M4.2 12h15.6M12 4c2.2 2.2 3.3 5 3.3 8s-1.1 5.8-3.3 8c-2.2-2.2-3.3-5-3.3-8S9.8 6.2 12 4z"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4h6l-1 5 3 3v1H7v-1l3-3zM12 13v7"/></svg>',
  pinFilled: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4h6l-1 5 3 3v1H7v-1l3-3z"/><path d="M12 13v7" fill="none"/></svg>',
  help: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><path d="M9.7 9.5a2.4 2.4 0 1 1 3.6 2.2c-.8.5-1.3 1-1.3 1.9"/><circle cx="12" cy="16.7" r="1" fill="currentColor" stroke="none"/></svg>',
  // 标准齿轮（线性，苹果风）：外圈齿 + 中心圆，不再像太阳放射线
  settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.38a2 2 0 0 0-.73-2.73l-.15-.1a2 2 0 0 1-1-1.72v-.51a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>',
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z"/><circle cx="12" cy="12" r="3"/></svg>',
  external: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4L11 13M19 13.5V19a1.5 1.5 0 0 1-1.5 1.5h-12A1.5 1.5 0 0 1 4 19V7a1.5 1.5 0 0 1 1.5-1.5H11"/></svg>',
  image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="M4 17.5l4.5-4.5 3 3L16 11.5l4 4"/></svg>',
} as const;

export type IconName = keyof typeof ICONS;

export function icon(name: IconName): HTMLElement {
  const span = document.createElement("span");
  span.setAttribute("aria-hidden", "true");
  span.style.display = "inline-flex";
  span.innerHTML = ICONS[name]; // 静态常量，不含用户内容
  return span;
}

export function iconButton(name: IconName, label: string, onClick: (ev: MouseEvent) => void): HTMLButtonElement {
  const btn = el("button", {
    class: "pbx-icon-btn",
    attrs: { type: "button", "aria-label": label, title: label },
    on: { click: onClick },
  }, [icon(name)]);
  return btn;
}

// ---------- 浮层（面板 / 弹窗共用）：Esc 关闭、焦点陷阱、点击遮罩关闭、还原焦点 ----------
export interface OverlayOptions {
  label: string;
  onClose: () => void;
  closeOnBackdrop?: boolean;
  trapFocus?: boolean;
  /** 返回 true 表示本次 Esc 已处理（例如先退出当前选项），不关闭浮层 */
  onEscape?: () => boolean;
  /** Esc / 点遮罩时的关闭请求拦截（如编辑弹窗脏检查）；不提供则直接关闭 */
  onCloseRequest?: () => void;
}

export interface Overlay {
  root: HTMLElement;
  content: (node: HTMLElement) => void;
  close: () => void;
}

export function openOverlay(opts: OverlayOptions): Overlay {
  const previouslyFocused = document.activeElement as HTMLElement | null;
  const overlay = el("div", {
    class: "pbx-overlay",
    attrs: { [ROOT_MARK]: "", role: "presentation" },
  });
  const host = el("div", { attrs: { role: "dialog", "aria-modal": "true", "aria-label": opts.label } });
  overlay.append(host);

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener("keydown", onKeydown, true);
    overlay.remove();
    try {
      previouslyFocused?.focus?.();
    } catch {
      /* 焦点目标可能已销毁 */
    }
    opts.onClose();
  };

  const focusables = () =>
    Array.from(host.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])',
    )).filter((n) => n.offsetParent !== null || n === document.activeElement);

  const onKeydown = (ev: KeyboardEvent) => {
    // 只处理最上层浮层：嵌套弹窗（确认框、编辑框）里的 Esc 不该把下面的面板一起关掉
    const overlays = document.querySelectorAll(".pbx-overlay");
    if (overlays[overlays.length - 1] !== overlay) return;
    if (ev.key === "Escape") {
      ev.stopPropagation();
      ev.preventDefault();
      if (opts.onEscape?.()) return;
      if (opts.onCloseRequest) opts.onCloseRequest();
      else close();
      return;
    }
    if (ev.key !== "Tab" || opts.trapFocus === false) return;
    const list = focusables();
    if (!list.length) return;
    const first = list[0];
    const last = list[list.length - 1];
    const active = document.activeElement as HTMLElement;
    if (!ev.shiftKey && active === last) {
      ev.preventDefault();
      first.focus();
    } else if (ev.shiftKey && active === first) {
      ev.preventDefault();
      last.focus();
    }
  };

  overlay.addEventListener("mousedown", (ev) => {
    if (ev.target !== overlay || opts.closeOnBackdrop === false) return;
    const overlays = document.querySelectorAll(".pbx-overlay");
    if (overlays[overlays.length - 1] !== overlay) return;
    if (opts.onCloseRequest) opts.onCloseRequest();
    else close();
  });
  document.addEventListener("keydown", onKeydown, true);
  document.body.append(overlay);

  return {
    root: overlay,
    content: (node) => {
      host.append(node);
      setTimeout(() => {
        const list = focusables();
        (list[0] || host).focus?.();
      }, 0);
    },
    close,
  };
}

// ---------- 浮层定位：统一解决“弹出后超出视口/边框、点不到” ----------
// 所有菜单、下拉都走它：以锚点矩形为参照，优先放下方，越界就翻转，
// 四边留 8px 安全区，超高时限制高度并内部滚动；resize/scroll 时重定位。
export function placePopover(el: HTMLElement, rect: DOMRect, opts: { gap?: number; bounds?: DOMRect } = {}): void {
  const gap = opts.gap ?? 4;
  const w = el.offsetWidth || el.getBoundingClientRect().width;
  const h = el.offsetHeight || el.getBoundingClientRect().height;
  const b = opts.bounds;
  const pos = clampPopover(
    { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
    { w, h },
    { w: document.documentElement.clientWidth, h: document.documentElement.clientHeight },
    { gap, margin: 8, bounds: b ? { left: b.left, top: b.top, right: b.right, bottom: b.bottom } : undefined },
  );
  el.style.left = `${Math.round(pos.left)}px`;
  el.style.top = `${Math.round(pos.top)}px`;
  // 超高时限制高度并允许内部滚动，避免被底边裁掉导致末尾项点不到
  if (pos.maxHeight) {
    el.style.maxHeight = `${Math.round(pos.maxHeight)}px`;
    el.style.overflowY = "auto";
  }
}

/** 视口尺寸变化或页面滚动时重定位浮层，返回清理函数 */
export function watchPopover(el: HTMLElement, reposition: () => void): () => void {
  const onMove = () => { if (el.isConnected) reposition(); };
  window.addEventListener("resize", onMove);
  window.addEventListener("scroll", onMove, true);
  return () => {
    window.removeEventListener("resize", onMove);
    window.removeEventListener("scroll", onMove, true);
  };
}

// ---------- 右键式菜单 ----------
export interface MenuItem {
  label: string;
  onSelect: () => void;
  danger?: boolean;
  separator?: boolean;
  /** 选中项：左侧蓝色对勾（苹果菜单） */
  checked?: boolean;
}

export function openMenu(anchor: HTMLElement, items: MenuItem[]): () => void {
  document.querySelectorAll(".pbx-menu").forEach((n) => n.remove());
  const menu = el("div", { class: "pbx-menu", attrs: { [ROOT_MARK]: "", role: "menu" } });
  for (const item of items) {
    if (item.separator) {
      menu.append(el("div", { class: "pbx-menu-sep" }));
      continue;
    }
    menu.append(el("button", {
      class: `pbx-menu-item${item.danger ? " is-danger" : ""}`,
      attrs: { type: "button", role: "menuitem" },
      on: { click: () => { cleanup(); item.onSelect(); } },
    }, [
      el("span", { class: "pbx-menu-check" }, [item.checked ? icon("check") : null]),
      el("span", { class: "pbx-menu-label", text: item.label }),
    ]));
  }
  mountTopLayer(menu);
  // 菜单项按下不抢焦点（click 照常触发）：同类下拉（分类/语言/频率/变量单选）
  // 在弹窗内打开时，避免焦点离开触发器/输入框触发外部关闭或脏检查时序问题
  menu.addEventListener("mousedown", (ev) => {
    if ((ev.target as HTMLElement).closest("button")) ev.preventDefault();
  });
  // 顶层容器 + 视口边界定位：空间不足自动向上翻转，不被面板裁剪/遮挡
  const reposition = () => {
    if (!menu.isConnected) return;
    placePopover(menu, anchor.getBoundingClientRect(), { gap: 6 });
  };
  reposition();
  const unwatch = watchPopover(menu, reposition);

  const onDocClick = (ev: MouseEvent) => {
    if (!menu.contains(ev.target as Node)) cleanup();
  };
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key === "Escape") { ev.preventDefault(); cleanup(); return; }
    if (ev.key !== "ArrowDown" && ev.key !== "ArrowUp") return;
    ev.preventDefault();
    const list = Array.from(menu.querySelectorAll<HTMLElement>(".pbx-menu-item"));
    if (!list.length) return;
    const current = list.indexOf(document.activeElement as HTMLElement);
    const next = ev.key === "ArrowDown"
      ? (current + 1) % list.length
      : (current - 1 + list.length) % list.length;
    list[next]?.focus();
  };
  function cleanup() {
    unwatch();
    document.removeEventListener("mousedown", onDocClick, true);
    document.removeEventListener("keydown", onKey, true);
    menu.remove();
  }
  setTimeout(() => {
    document.addEventListener("mousedown", onDocClick, true);
    document.addEventListener("keydown", onKey, true);
    menu.querySelector<HTMLElement>(".pbx-menu-item")?.focus();
  }, 0);
  return cleanup;
}

// ---------- 文本输入框（替换 window.prompt：宿主 webview 常禁用原生 prompt） ----------
export function promptDialog(
  title: string,
  label: string,
  initial: string,
  okLabel: string,
  cancelLabel: string,
): Promise<string | null> {
  return new Promise((resolve) => {
    let settled = false;
    const overlay = openOverlay({ label: title, onClose: () => { if (!settled) resolve(null); } });
    const input = el("input", { class: "pbx-input", attrs: { type: "text", value: initial, "aria-label": label } });
    const finish = (value: string | null) => {
      settled = true;
      resolve(value);
      overlay.close();
    };
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") { ev.preventDefault(); finish(input.value.trim() || null); }
    });
    const dialog = el("div", { class: "pbx-dialog", attrs: { [ROOT_MARK]: "" } }, [
      el("div", { class: "pbx-dialog-head", text: title }),
      el("div", { class: "pbx-dialog-body" }, [
        el("label", { class: "pbx-label", text: label }),
        input,
      ]),
      el("div", { class: "pbx-dialog-foot" }, [
        el("button", { class: "pbx-btn", attrs: { type: "button" }, text: cancelLabel, on: { click: () => finish(null) } }),
        el("button", {
          class: "pbx-btn pbx-btn-primary",
          attrs: { type: "button" },
          text: okLabel,
          on: { click: () => finish(input.value.trim() || null) },
        }),
      ]),
    ]);
    overlay.content(dialog);
    setTimeout(() => { input.focus(); input.select(); }, 0);
  });
}

// ---------- Toast ----------
let toastHost: HTMLElement | null = null;

export interface ToastOptions {
  actionLabel?: string;
  onAction?: () => void;
  duration?: number;
}

export function toast(message: string, opts: ToastOptions = {}): void {
  if (!toastHost || !toastHost.isConnected) {
    toastHost = el("div", { class: "pbx-toasts", attrs: { [ROOT_MARK]: "", role: "status", "aria-live": "polite" } });
    mountTopLayer(toastHost);
  }
  const node = el("div", { class: "pbx-toast" }, [el("span", { text: message })]);
  if (opts.actionLabel && opts.onAction) {
    node.append(el("button", { attrs: { type: "button" }, text: opts.actionLabel, on: { click: () => { node.remove(); opts.onAction!(); } } }));
  }
  toastHost.append(node);
  setTimeout(() => node.remove(), opts.duration ?? 3200);
}

// ---------- 确认框（替换 window.confirm，支持 Esc / 焦点陷阱） ----------
export function confirmDialog(title: string, body: string, confirmLabel: string, cancelLabel: string): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const overlay = openOverlay({ label: title, onClose: () => { if (!settled) resolve(false); } });
    const dialog = el("div", { class: "pbx-dialog", attrs: { [ROOT_MARK]: "" } }, [
      el("div", { class: "pbx-dialog-head", text: title }),
      el("div", { class: "pbx-dialog-body" }, [el("p", { class: "pbx-sub", text: body })]),
      el("div", { class: "pbx-dialog-foot" }, [
        el("button", { class: "pbx-btn", attrs: { type: "button" }, text: cancelLabel, on: { click: () => overlay.close() } }),
        el("button", {
          class: "pbx-btn pbx-btn-primary",
          attrs: { type: "button" },
          text: confirmLabel,
          on: { click: () => { settled = true; resolve(true); overlay.close(); } },
        }),
      ]),
    ]);
    overlay.content(dialog);
  });
}

// ---------- 苹果式下拉（禁止原生 select）：白卡浮层、选中蓝勾、方向键可选 ----------
export interface AppleSelectOption { value: string; label: string }
export interface AppleSelect {
  root: HTMLElement;
  readonly value: string;
  setValue(value: string): void;
  setDisabled(disabled: boolean): void;
}

export function appleSelect(opts: {
  label: string;
  options: AppleSelectOption[];
  value: string;
  onChange?: (value: string) => void;
}): AppleSelect {
  let current = opts.options.some((o) => o.value === opts.value) ? opts.value : (opts.options[0]?.value ?? "");
  const text = el("span", { class: "pbx-select-text" });
  const trigger = el("button", {
    class: "pbx-select pbx-apple-select",
    attrs: { type: "button", "aria-label": opts.label, "aria-haspopup": "menu", "aria-expanded": "false" },
  }, [text, icon("chevronDown")]) as HTMLButtonElement;
  const sync = () => {
    text.textContent = opts.options.find((o) => o.value === current)?.label ?? current;
  };
  sync();
  trigger.addEventListener("click", () => {
    trigger.setAttribute("aria-expanded", "true");
    openMenu(trigger, opts.options.map((o) => ({
      label: o.label,
      checked: o.value === current,
      onSelect: () => {
        trigger.setAttribute("aria-expanded", "false");
        if (o.value === current) return;
        current = o.value;
        sync();
        opts.onChange?.(current);
      },
    })));
  });
  return {
    root: trigger,
    get value() { return current; },
    setValue(value: string) {
      if (!opts.options.some((o) => o.value === value)) return;
      current = value;
      sync();
    },
    setDisabled(disabled: boolean) { trigger.disabled = disabled; },
  };
}

// ---------- 苹果式开关（toggle）：绿开灰关，弹性滑动 ----------
export interface AppleToggle {
  root: HTMLElement;
  readonly checked: boolean;
  setChecked(checked: boolean): void;
}

export function appleToggle(opts: {
  label: string;
  checked: boolean;
  onChange?: (checked: boolean) => void;
}): AppleToggle {
  let state = opts.checked;
  const knob = el("span", { class: "pbx-toggle-knob" });
  const track = el("span", { class: "pbx-toggle-track" }, [knob]);
  // 状态词与开关同行：一眼分清开/关，不写「开（点击关闭）」绕口令
  const stateWord = el("span", { class: "pbx-toggle-state" });
  const root = el("button", {
    class: "pbx-toggle-row",
    attrs: { type: "button", role: "switch", "aria-checked": String(state), "aria-label": opts.label },
  }, [el("span", { class: "pbx-toggle-label", text: opts.label }),
      el("span", { class: "pbx-grow" }), stateWord, track]) as HTMLButtonElement;
  const sync = () => {
    root.setAttribute("aria-checked", String(state));
    root.classList.toggle("is-on", state);
    stateWord.textContent = state ? "开" : "关";
  };
  sync();
  root.addEventListener("click", () => {
    state = !state;
    sync();
    opts.onChange?.(state);
  });
  return {
    root,
    get checked() { return state; },
    setChecked(checked: boolean) { state = checked; sync(); },
  };
}

/** 弹窗标题栏：标题 + 右上角圆形关闭钮（苹果风） */
export function dialogHead(title: string, closeLabel: string, onClose: () => void): HTMLElement {
  const closeBtn = el("button", {
    class: "pbx-dialog-close",
    attrs: { type: "button", "aria-label": closeLabel, title: closeLabel },
    on: { click: onClose },
  }, [icon("close")]);
  return el("div", { class: "pbx-dialog-head" }, [
    el("span", { class: "pbx-dialog-title", text: title }),
    el("span", { class: "pbx-grow" }),
    closeBtn,
  ]);
}

// ---------- 变量说明「？」按钮：苹果风圆形钮 + 说明浮层（2.9） ----------
export type TranslateFn = (key: string, params?: Record<string, string | number>) => string;

let closeVarHelp: (() => void) | null = null;

/** 把 **加粗** 轻量标记渲染成 <strong>，其余走文本节点（文案是内置 i18n，不拼 HTML） */
function boldText(text: string): DocumentFragment {
  const frag = document.createDocumentFragment();
  for (const part of String(text).split(/(\*\*[^*]+\*\*)/g)) {
    if (!part) continue;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      frag.append(el("strong", { text: part.slice(2, -2) }));
    } else {
      frag.append(document.createTextNode(part));
    }
  }
  return frag;
}

/**
 * 「？」圆形按钮：点开变量格式说明浮层，复用 placePopover 定位（不越界），
 * Esc / 点浮层外 / 再点按钮关闭；同时只开一个。
 */
export function variableHelpButton(t: TranslateFn): HTMLElement {
  const btn = el("button", {
    class: "pbx-var-help-btn",
    attrs: {
      type: "button",
      "aria-label": t("var.helpTitle"),
      title: t("var.helpTitle"),
      "aria-haspopup": "dialog",
      "aria-expanded": "false",
    },
    text: "?",
  }) as HTMLButtonElement;

  let pop: HTMLElement | null = null;
  let unwatch: (() => void) | null = null;

  const close = () => {
    if (!pop) return;
    unwatch?.();
    unwatch = null;
    document.removeEventListener("mousedown", onDocClick, true);
    document.removeEventListener("keydown", onKey, true);
    pop.remove();
    pop = null;
    btn.setAttribute("aria-expanded", "false");
    if (closeVarHelp === close) closeVarHelp = null;
  };
  const onDocClick = (ev: MouseEvent) => {
    if (pop && !pop.contains(ev.target as Node) && !btn.contains(ev.target as Node)) close();
  };
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key !== "Escape") return;
    // 先关说明浮层，不让 Esc 冒泡到编辑弹窗触发脏检查
    ev.preventDefault();
    ev.stopPropagation();
    close();
    btn.focus();
  };

  btn.addEventListener("click", () => {
    if (pop) { close(); return; }
    closeVarHelp?.();
    const example = el("div", { class: "pbx-var-help-example" });
    t("var.helpExample").split("\n").forEach((line, i) => {
      if (i > 0) example.append(document.createElement("br"));
      example.append(boldText(line));
    });
    pop = el("div", {
      class: "pbx-var-help-pop",
      attrs: { [ROOT_MARK]: "", role: "dialog", "aria-label": t("var.helpTitle") },
    }, [
      el("div", { class: "pbx-var-help-title", text: t("var.helpTitle") }),
      el("p", { class: "pbx-var-help-body" }, [boldText(t("var.helpBody"))]),
      example,
    ]);
    mountTopLayer(pop);
    btn.setAttribute("aria-expanded", "true");
    closeVarHelp = close;
    const reposition = () => {
      if (!pop?.isConnected) return;
      placePopover(pop, btn.getBoundingClientRect(), { gap: 6 });
    };
    reposition();
    unwatch = watchPopover(pop, reposition);
    setTimeout(() => {
      document.addEventListener("mousedown", onDocClick, true);
      document.addEventListener("keydown", onKey, true);
    }, 0);
  });
  return btn;
}
