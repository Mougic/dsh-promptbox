// views-quickstrip.ts — 输入区快捷卡片条（C3 从 views.ts 抽出）。
// views.ts re-export 保持既有导入路径不变。
import type { Card } from "../core/types.ts";
import {
  cardBadges, cardTags, cardTitle, cleanTagLabel, localizedCardPrompt, quickCards,
} from "./logic.ts";
import { el, icon, openMenu } from "./ui.ts";
import type { PanelHost } from "./views.ts";

function stateOf(host: PanelHost) {
  return host.store.state;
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

