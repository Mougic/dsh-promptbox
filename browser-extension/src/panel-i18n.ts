// panel-i18n.ts — 扩展面板 UI 文案加载器（C4 i18n 合一）。
// 字典单一数据源在 src/i18n/panel.json（中/英同文件、键对齐由单测守卫），
// 与 DSH 共用的文案（help.cursor 等）在 src/i18n/shared.json，改一处两边生效。
// 预置标题/正文/分类名本地化走 client/logic，自定义内容不翻译。
import panelStrings from "../../src/i18n/panel.json" with { type: "json" };
import sharedStrings from "../../src/i18n/shared.json" with { type: "json" };

export type PanelLocale = "zh" | "en";

const zh = panelStrings.zh;
const en: typeof zh = panelStrings.en;

export type PanelKey = keyof typeof zh;
export type PanelT = (key: PanelKey, params?: Record<string, string | number>) => string;

// shared.json 共用键 → 面板键映射（同一文案只维护一份）
const SHARED_MAP: Partial<Record<PanelKey, string>> = {
  varRequiredNamed: "var.requiredNamed",
  duplicateWarn: "edit.duplicateWarn",
};

export function panelT(locale: PanelLocale): PanelT {
  const dict = locale === "en" ? en : zh;
  const shared = (locale === "en" ? sharedStrings.en : sharedStrings.zh) as Record<string, string>;
  return (key, params) => {
    const sharedKey = SHARED_MAP[key];
    let text: string = (sharedKey && shared[sharedKey]) || dict[key] || zh[key] || key;
    if (params) {
      for (const [k, v] of Object.entries(params)) text = text.split(`{${k}}`).join(String(v));
    }
    return text;
  };
}

/** core 分类/链接错误码 → 本地化提示（未知码原样带出便于排查） */
export function categoryErrorText(code: string, locale: PanelLocale): string {
  const t = panelT(locale);
  const key = `err${code}` as PanelKey;
  if (key in zh) return t(key);
  return t("errGeneric", { code });
}
