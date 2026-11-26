// client/index.ts — DSH Client bundle 入口
// 启动装配、UI 挂载、AI 润色按钮的接入层。
// 宿主差异统一经 src/host 收敛，业务层不直接触碰宿主 API。

export { Store, BUILTIN_IDS, KEYS, LIMITS, emptyState, searchCards, buildTagIndex } from "../core/store.ts";
export * from "../core/prefs.ts";
import { bootstrapState, bootstrapUI, PLUGIN_VERSION } from "../core/bootstrap.ts";
export { bootstrapState, bootstrapUI, PLUGIN_VERSION };
export { exportMarkdown, exportJson, parseMarkdown, parseJson, encodeMeta, decodeMeta } from "../core/transfer.ts";
export { PRESET_TABS, PRESET_CARDS, mergePresets, cardsWithPresetUpdate } from "../core/presets.ts";
import { probeCapabilities, getLocale, insertDraft } from "../host/host-adapter.ts";
import { polishAvailable, polishPrompt, polishLocally } from "../host/polish.ts";
export { probeCapabilities, getLocale, insertDraft };
export { polishAvailable, polishPrompt, polishLocally };

/**
 * 插件客户端入口。
 * DSH 生命周期挂载 activate(ctx, dom)：
 *   ctx 为宿主注入的上下文（含 AI 通道、locale、slot 注册等）。
 */
export function activate(ctx, dom = (typeof document !== "undefined" ? document : null)) {
  // 1. 能力探测（决定入口按钮形态与降级路径）
  const caps = probeCapabilities(ctx, dom);

  // 2. 启动装配：加载/迁移/预置注入/写回 + UI 偏好
  const storage = (typeof localStorage !== "undefined" ? localStorage : undefined);
  if (!storage) return { caps, store: null, ui: null, polish: { available: false } };
  const store = bootstrapState(storage, { pluginVersion: PLUGIN_VERSION });
  const ui = bootstrapUI(storage);

  // 3. AI 润色可用性（编辑弹窗 / 另存为弹窗的「AI 润色」按钮显隐）
  const polish = { available: polishAvailable(ctx) };

  return { caps, store, ui, polish };
}
/**
 * 编辑弹窗 / 另存为弹窗共用的润色按钮处理：
 * 点击「AI 润色」→ 调用宿主当前模型改写 → 覆盖填回输入框。
 * 失败时 Toast「润色失败」，不覆盖用户原文。
 */
// 润色请求序号：只接受最后一次请求的结果，防止先发后至覆盖新结果（缺陷 6）
let polishSeq = 0;

/**
 * 编辑弹窗 / 另存为弹窗共用的「AI 润色」点击处理。
 * 覆盖填回使用 setRangeText（保留原生 Ctrl+Z，规格 1.2），不直接赋 value。
 * 第 8 项定调：AI 不可用时按钮置灰（polishAvailable=false），本函数不会被调用；
 * 若调用方仍触发（通道中途失效），返回 { via:"unavailable" }，不改用户原文。
 */
export async function onPolishClick(ctx, textarea, currentText, i18nT) {
  const seq = ++polishSeq;
  const r = await polishPrompt(ctx, currentText);
  if (seq !== polishSeq) return null; // 已有更新的请求，丢弃本次旧结果
  if (!r) {
    // 第 8 项定调：AI 失效时不改用户原文，返回不可用状态由 UI 置灰
    return { via: "unavailable", note: i18nT?.("toast.polishUnavailable") };
  }
  fillTextarea(textarea, r.text); // setRangeText 覆盖填入，保留撤销栈
  return { via: r.via, note: i18nT?.("toast.polishDone") };
}

// 覆盖填入 textarea：setRangeText 全文替换（进入原生撤销栈，Ctrl+Z 可还原原文）
function fillTextarea(textarea, text) {
  if (textarea && typeof textarea.setRangeText === "function") {
    textarea.focus();
    textarea.setRangeText(text, 0, textarea.value.length, "end");
  } else if (textarea) {
    textarea.value = text; // 非 DOM 环境兜底（测试桩）
  }
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
}
