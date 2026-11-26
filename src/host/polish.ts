// polish.ts — AI 提示词润色（编辑弹窗 / 另存为弹窗共用）
// 优先调用 DSH 当前正在使用的 AI 模型（宿主 AI 通道）；
// 宿主通道不可用时降级为「本地规则润色」，两者都不可用返回 null（UI 隐藏润色按钮）。
// 宿主差异统一经 host-adapter 收敛（规格 1.2），本模块不直接触碰 DOM。

import { probeCapabilities } from "./host-adapter.ts";

/**
 * 探测润色能力是否可用（决定 UI 是否显示「AI 润色」按钮）。
 * ctx 为 DSH 注入的宿主上下文。
 */
export function polishAvailable(ctx) {
  return Boolean(
    ctx &&
    (typeof ctx.askAI === "function" ||           // 一级：宿主 AI 通道
     typeof ctx.complete === "function" ||         // 一级备选：宿主补全通道
     typeof ctx.fetch === "function"),             // 二级：宿主中转 fetch（模型网关）
  );
}

/**
 * AI 润色：把用户手写的提示词交给当前使用的模型改写为结构化提示词。
 * 返回 { text, via } 或 null（不可用/失败）。
 *
 * 润色目标（写进指令，保证输出仍是提示词而非回答）：
 *   - 明确任务、角色、约束、输出格式
 *   - 保留原意与【】占位符，不增删业务要求
 *   - 输出仅含润色后的提示词正文
 */
export async function polishPrompt(ctx, text, opts: any = {}) {
  const input = String(text ?? "").trim();
  if (!input) return null;
  if (!polishAvailable(ctx)) return null;

  const instruction = [
    "你是提示词优化助手。把下面用户提供的手写提示词改写为结构清晰的高质量提示词。",
    "要求：",
    "1. 保留原意与全部业务要求，不新增、不删减需求；",
    "2. 保留【】占位符原样；",
    "3. 明确任务目标、角色设定、约束条件与期望输出格式；",
    "4. 只输出润色后的提示词正文，不要解释、不要前后缀。",
    "待润色提示词：",
    input,
  ].join("\n");

  try {
    // 一级：宿主 AI 通道（DSH 当前使用的模型）
    if (typeof ctx.askAI === "function") {
      const r = await ctx.askAI(instruction, { maxTokens: opts.maxTokens ?? 1024 });
      const out = extractText(r);
      return out ? { text: out, via: "askAI" } : null;
    }
    // 一级备选：宿主补全通道
    if (typeof ctx.complete === "function") {
      const r = await ctx.complete(instruction);
      const out = extractText(r);
      return out ? { text: out, via: "complete" } : null;
    }
    // 二级：宿主中转 fetch（走 DSH 模型网关，避免插件直连外部 API）
    if (typeof ctx.fetch === "function") {
      const r = await ctx.fetch("/internal/ai/complete", {
        method: "POST",
        body: { prompt: instruction, maxTokens: opts.maxTokens ?? 1024 },
      });
      const out = extractText(r);
      return out ? { text: out, via: "fetch" } : null;
    }
  } catch {
    return null; // 失败不阻塞保存，UI Toast「润色失败，请重试或手写」
  }
  return null;
}

// 从宿主各种返回形态中取正文：字符串 / {text} / {content} / {choices[0].message}
function extractText(r) {
  if (r == null) return null;
  if (typeof r === "string") return r.trim() || null;
  if (typeof r === "object") {
    const t = r.text || r.content || (r.choices && r.choices[0] && r.choices[0].message && r.choices[0].message.content);
    return typeof t === "string" && t.trim() ? t.trim() : null;
  }
  return null;
}

/**
 * 本地规则润色（三级降级）：宿主 AI 全部不可用时，做确定性整理——
 * 修剪空白、统一标点、补【输出格式】占位。不经网络，永远可用。
 */
export function polishLocally(text) {
  const input = String(text ?? "").trim();
  if (!input) return null;
  let out = input
    .replace(/[ \t]+/g, " ")           // 压缩空白
    .replace(/\n{3,}/g, "\n\n")        // 压缩空行
    .replace(/([，。！？；：])\s*\n/g, "$1\n"); // 标点后换行规整
  if (!/输出格式|【/.test(out)) {
    out += "\n\n【输出格式】"; // 无输出约束时补占位，提示用户补全
  }
  return { text: out, via: "local" };
}
