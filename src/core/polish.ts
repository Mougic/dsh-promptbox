// polish.ts — 提示词润色的可复用部分（两半共用，纯函数，无宿主假设）
// 真正的模型调用发生在 host 半体的本地路由里（src/host/polish-route.ts），
// 浏览器半体只负责发请求与降级，不直接猜宿主服务名。

export const POLISH_MAX_INPUT = 8000;

/** host 半体注册、浏览器半体请求的润色路由（两半共用同一个常量，避免路径漂移） */
export const POLISH_PATH = "/promptbox/api/polish";

/**
 * 润色指令。目标：把用户手写内容改写成结构化提示词，而不是回答问题。
 * 约束写进指令而不是后处理，避免二次改写引入语义漂移。
 */
export function buildPolishInstruction(input: string): string {
  return [
    "你是提示词优化助手。把下面用户提供的手写提示词改写为结构清晰的高质量提示词。",
    "要求：",
    "1. 保留原意与全部业务要求，不新增、不删减需求；",
    "2. 保留【】占位符原样；",
    "3. 明确任务目标、角色设定、约束条件与期望输出格式；",
    "4. 只输出润色后的提示词正文，不要解释、不要前后缀。",
    "待润色提示词：",
    input,
  ].join("\n");
}

// 从宿主各种返回形态中取正文：字符串 / {text} / {content} / {choices[0].message}
export function extractText(r: unknown): string | null {
  if (r == null) return null;
  if (typeof r === "string") return r.trim() || null;
  if (typeof r === "object") {
    const o = r as any;
    const t = o.text || o.content || (o.choices && o.choices[0] && o.choices[0].message && o.choices[0].message.content);
    return typeof t === "string" && t.trim() ? t.trim() : null;
  }
  return null;
}

/**
 * 本地规则润色（降级路径）：宿主 AI 不可用时做确定性整理——
 * 修剪空白、压缩空行、无输出约束时补【输出格式】占位。不经网络，永远可用。
 */
export function polishLocally(text: string): { text: string; via: "local" } | null {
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
