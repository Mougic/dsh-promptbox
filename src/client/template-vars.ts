// template-vars.ts — 模板变量解析/填充/系统宏（C3 从 logic.ts 抽出，纯函数）。
// logic.ts re-export 保持既有导入路径不变。

// ---------- 模板变量 {{变量}} ----------
// 语法（旧 {{变量}} 完全兼容）：
//   {{变量}}                    普通变量，弹窗填写
//   {{变量=默认值}}             带默认值，弹窗预填（默认值可含 = 与 |）
//   {{变量=[选项1|选项2]}}      单选，弹窗下拉（默认选第一项）
//   {{$date}} / {{$time}}      系统宏，自动填当前日期/时间，永不弹窗
//   {{$selection}}             选区宏，填入时自动带页面选中文本（无选区为空串），永不弹窗
//   {{变量!}} / {{变量!=默认}}  必填变量，弹窗提交为空拦截（B9，两边一致）
//   {cursor}                   光标落点宏（prompt-features.extractCursor，填入后定位）
const VARIABLE_RE = /\{\{([^{}]*)\}\}/g;

export interface VariableSpec {
  name: string;
  kind: "text" | "choice" | "macro";
  /** text 变量的默认值（{{变量=默认}}） */
  defaultValue?: string;
  /** choice 变量的选项（{{变量=[a|b]}}），至少一项 */
  options?: string[];
  /** macro 变量的宏名 */
  macro?: "date" | "time" | "selection";
  /** 必填变量 {{变量!}}：提交为空时拦截（有默认值/单选兜底不拦，见 prompt-features） */
  required?: boolean;
}

/** 解析单个占位符内部文本；空名返回 null */
function parseVariableRaw(raw: string): VariableSpec | null {
  const text = String(raw || "").trim();
  if (!text) return null;
  if (text === "$date" || text === "$time" || text === "$selection") {
    return { name: text, kind: "macro", macro: text.slice(1) as "date" | "time" | "selection" };
  }
  const eq = text.indexOf("=");
  if (eq > 0) {
    let name = text.slice(0, eq).trim();
    const rest = text.slice(eq + 1).trim();
    const required = name.endsWith("!") || name.endsWith("！");
    if (required) name = name.slice(0, -1).trim();
    if (!name) return null;
    if (rest.startsWith("[") && rest.endsWith("]")) {
      const options = rest.slice(1, -1).split("|").map((s) => s.trim()).filter(Boolean);
      if (options.length) return { name, kind: "choice", options, required };
      // 选项为空：退回普通变量，避免生成无选项下拉
      return { name, kind: "text", required };
    }
    return { name, kind: "text", defaultValue: rest, required };
  }
  const required = text.endsWith("!") || text.endsWith("！");
  const name = required ? text.slice(0, -1).trim() : text;
  if (!name) return null;
  return { name, kind: "text", required };
}

/**
 * 解析正文全部变量（含系统宏）：按变量名去重保序。
 * 同名多次出现时合并：任一处带默认值/选项则采用（首个非空定义优先），
 * 保证 {{变量}} 与 {{变量=默认}} 混写时弹窗仍有预填。
 */
export function parseVariables(prompt: string): VariableSpec[] {
  const out: VariableSpec[] = [];
  const byName = new Map<string, VariableSpec>();
  for (const m of String(prompt || "").matchAll(VARIABLE_RE)) {
    const spec = parseVariableRaw(m[1]);
    if (!spec) continue;
    const prev = byName.get(spec.name);
    if (!prev) {
      byName.set(spec.name, spec);
      out.push(spec);
      continue;
    }
    if (spec.required) prev.required = true;
    if (prev.kind === "text" && !prev.defaultValue && spec.defaultValue) prev.defaultValue = spec.defaultValue;
    if (prev.kind === "text" && spec.kind === "choice") {
      prev.kind = "choice";
      prev.options = spec.options;
      delete prev.defaultValue;
    }
  }
  return out;
}

/** 需要用户填写的变量（不含系统宏） */
export function promptableVariables(prompt: string): VariableSpec[] {
  return parseVariables(prompt).filter((v) => v.kind !== "macro");
}

/** 提取需填写的变量名：trim、去重保序、空名与系统宏忽略，支持中文变量名 */
export function extractVariables(prompt: string): string[] {
  return promptableVariables(prompt).map((v) => v.name);
}

/** 系统宏取值：$date=YYYY-MM-DD，$time=HH:mm（本地时间，24 小时制） */
export function macroValue(macro: "date" | "time" | "selection", now: Date = new Date(), selection = ""): string {
  if (macro === "selection") return String(selection ?? "");
  const p = (n: number) => String(n).padStart(2, "0");
  return macro === "date"
    ? `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`
    : `${p(now.getHours())}:${p(now.getMinutes())}`;
}

/** 只替换系统宏，其余占位符原样保留（手动填写关闭时也生效） */
export function applySystemMacros(prompt: string, now: Date = new Date(), selection = ""): string {
  return String(prompt || "").replace(VARIABLE_RE, (whole, raw: string) => {
    const spec = parseVariableRaw(raw);
    return spec?.kind === "macro" && spec.macro ? macroValue(spec.macro, now, selection) : whole;
  });
}

/**
 * 替换所有变量（含 {{ 变量 }} 空格写法）：
 * 系统宏自动填；已提供值用提供值（空串照常替换）；
 * 未提供时带默认值用默认值、单选用第一项；普通变量未提供保留原样。
 */
export function fillVariables(
  prompt: string,
  values: Record<string, string>,
  now: Date = new Date(),
  selection = "",
): string {
  const specs = new Map(parseVariables(prompt).map((v) => [v.name, v]));
  return String(prompt || "").replace(VARIABLE_RE, (whole, raw: string) => {
    const spec = parseVariableRaw(raw);
    if (!spec) return whole;
    if (spec.kind === "macro" && spec.macro) return macroValue(spec.macro, now, selection);
    if (Object.prototype.hasOwnProperty.call(values, spec.name)) {
      return String(values[spec.name] ?? "");
    }
    const merged = specs.get(spec.name) || spec;
    if (merged.kind === "choice" && merged.options?.length) return merged.options[0];
    if (merged.defaultValue !== undefined) return merged.defaultValue;
    return whole;
  });
}

