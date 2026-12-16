// polish.ts — 提示词润色的可复用部分（两半共用，纯函数，无宿主假设）
// 真正的模型调用发生在 host 半体的本地路由里（src/host/polish-route.ts），
// 浏览器半体只负责发请求与降级，不直接猜宿主服务名。

export const POLISH_MAX_INPUT = 8000;

/** host 半体注册、浏览器半体请求的润色路由（两半共用同一个常量，避免路径漂移） */
export const POLISH_PATH = "/promptbox/api/polish";

/** 标准提示词模板的固定骨架（与产品定义一致，客户端与 host 共用同一份顺序）。
 * v2.9 起骨架字段统一用 {{变量}} 占位，与卡片变量填充同一套语法；
 * 子项（字数/语气风格/禁止事项）是「约束要求」的分项，不单独占位。 */
export const PROMPT_TEMPLATE_LINES = [
  "{{角色}}：",
  "{{背景/上下文}}：",
  "{{任务目标}}：",
  "{{输入内容}}：",
  "{{约束要求}}：",
  "  - 字数：",
  "  - 语气风格：",
  "  - 禁止事项：",
  "{{输出格式}}：",
  "{{验收标准}}：",
  "{{参考示例}}（可选）",
];

/**
 * 把任意文本套进标准提示词模板：原文放进 {{输入内容}} 一行之后，其余字段留空待补。
 * 纯本地、确定性强，AI 不可用时也能得到同一份结构。
 */
export const PROMPT_TEMPLATE_LINES_EN = [
  "{{Role}}:",
  "{{Background / context}}:",
  "{{Task goal}}:",
  "{{Input}}:",
  "{{Constraints}}:",
  "  - Length:",
  "  - Tone / style:",
  "  - Must avoid:",
  "{{Output format}}:",
  "{{Acceptance criteria}}:",
  "{{Reference example}} (optional)",
];

export type PolishLocale = "zh" | "en";

export function promptTemplate(text: string, locale: PolishLocale = "zh"): string {
  const body = String(text ?? "").trim();
  const template = locale === "en" ? PROMPT_TEMPLATE_LINES_EN : PROMPT_TEMPLATE_LINES;
  const inputLine = locale === "en" ? "{{Input}}:" : "{{输入内容}}：";
  const lines: string[] = [];
  for (const line of template) {
    lines.push(line);
    if (line === inputLine && body) lines.push(body);
  }
  return lines.join("\n");
}

/**
 * 格式化指令。目标：把用户手写内容整理成标准提示词模板，而不是回答问题。
 * 约束写进指令而不是后处理，避免二次改写引入语义漂移。
 */
export function buildPolishInstruction(input: string, locale: PolishLocale = "zh"): string {
  if (locale === "en") {
    return [
      "You are a prompt formatting assistant. Rewrite the user's text into the standard prompt template below; do not answer the question itself.",
      "Output exactly these fields in this order, keeping the field names unchanged:",
      ...PROMPT_TEMPLATE_LINES_EN,
      "Rules:",
      "1. Preserve the original meaning and every requirement; do not add or drop requirements;",
      "2. Keep {{}} placeholders as they are; rewrite placeholders written with 【】 into {{}} form; leave unknown fields blank, never invent;",
      "3. Put the user's original text under {{Input}}; summarize {{Task goal}} in one sentence;",
      "4. Output only the rewritten prompt, with no explanation or preamble.",
      "Text to rewrite:",
      input,
    ].join("\n");
  }
  return [
    "你是提示词格式化助手。把下面用户提供的内容整理成标准提示词模板，不要回答问题。",
    "必须严格按以下字段与顺序输出，字段名原样保留：",
    ...PROMPT_TEMPLATE_LINES,
    "要求：",
    "1. 保留原意与全部业务要求，不新增、不删减需求；",
    "2. 保留 {{}} 占位符原样；原文里用【】写的占位符统一改写为 {{}} 形式；无法判断的字段留空，不要编造；",
    "3. {{输入内容}} 填入用户原文；{{任务目标}} 用一句话概括；",
    "4. 只输出润色后的提示词正文，不要解释、不要前后缀。",
    "待整理内容：",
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
 * 本地降级（宿主 AI 不可用时）：直接套用标准模板，原文进 {{输入内容}}。
 * 不经网络，永远可用，且与 AI 版本输出同一份骨架。
 */
export function polishLocally(text: string, locale: PolishLocale = "zh"): { text: string; via: "local" } {
  const input = String(text ?? "").trim();
  // 正文为空不是失败：直接给标准模板骨架，让用户在编辑框里逐项填写。
  return { text: promptTemplate(input, locale), via: "local" };
}
