// hostAdapter.ts — 宿主能力隔离（规格 1.2）：官方 API → DOM 回退 → 不可用
// M0 Spike 探测逻辑：能力矩阵 { locale, draftApi, trailingSlot, userSlot }
// 说明：本文件在沙箱中无法连真实 DSH 宿主，按规格实现三级回退框架，
// 真实宿主行为需在 DSH 环境跑 M0 Spike 验证（见 docs/OPEN-QUESTIONS.md）。

export const ANCHOR_MARK = "data-promptbox-anchor";
export const SAVE_MARK = "data-promptbox-save";

export function probeCapabilities(ctx, dom = (typeof document !== "undefined" ? document : null)) {
  const caps = { locale: false, draftApi: false, trailingSlot: false, userSlot: false };
  if (!dom) return caps;

  // locale：ctx.locale → documentElement.lang → 不可用
  try {
    caps.locale = Boolean(ctx && ctx.locale) || Boolean(dom.documentElement && dom.documentElement.lang);
  } catch { /* 不可用 */ }

  // draftApi：宿主草稿 API → setRangeText 回退
  try {
    const input = dom.querySelector("textarea");
    caps.draftApi = Boolean(ctx && typeof ctx.getDraft === "function" && typeof ctx.insertDraft === "function")
      || Boolean(input && typeof input.setRangeText === "function");
  } catch { /* 不可用 */ }

  // trailingSlot：官方 trailing slot → 「AI 控制电脑」按钮 nextSibling → 浮层
  try {
    caps.trailingSlot = Boolean(ctx && ctx.registerTrailingSlot)
      || Boolean(findTrailingButton(dom));
  } catch { /* 不可用 */ }

  // userSlot：conversation.chat.node user 座位替换渲染器 → MutationObserver 回退
  try {
    caps.userSlot = Boolean(ctx && ctx.chat && ctx.chat.node)
      || Boolean(dom.querySelector("[data-message-id]"));
  } catch { /* 不可用 */ }

  return caps;
}

export function findTrailingButton(dom) {
  // 回退定位：「AI 控制电脑」按钮
  return (
    dom.querySelector('[data-testid="ai-control-computer"]') ||
    [...dom.querySelectorAll("button")].find((b) => b.textContent && b.textContent.includes("AI 控制电脑")) ||
    null
  );
}

export function getLocale(ctx, dom) {
  try { if (ctx && ctx.locale) return ctx.locale; } catch {}
  try { const l = dom && dom.documentElement.lang; if (l) return l.startsWith("zh") ? "zh" : "en"; } catch {}
  return null;
}

// 草稿读写：官方 API → setRangeText + dispatchEvent 回退
export function insertDraft(input, text, mode, ctx) {
  if (ctx && typeof ctx.insertDraft === "function") {
    return { via: "api", ok: try_(() => ctx.insertDraft(text, mode)) };
  }
  if (input && typeof input.setRangeText === "function") {
    if (mode === "replace") input.value = "";
    const start = mode === "replace" ? 0 : input.selectionEnd ?? input.value.length;
    input.setRangeText(text, start, start, "end");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    return { via: "setRangeText", ok: true };
  }
  return { via: "none", ok: false };
}

function try_(fn) {
  try { return Boolean(fn()); } catch { return false; }
}