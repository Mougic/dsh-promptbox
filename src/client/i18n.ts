// i18n.ts — 运行时文案（语言包在构建期内联进 client bundle）
// C4：与扩展共用的文案在 i18n/shared.json（改一处两边生效），DSH 专属在 zh/en.json，
// 扩展面板专属在 i18n/panel.json，预置英文由 scripts/gen-i18n.mjs 从 presets.ts 生成。
import zh from "../i18n/zh.json";
import en from "../i18n/en.json";
import shared from "../i18n/shared.json";

export type Locale = "zh" | "en";

const DICTS: Record<Locale, Record<string, string>> = {
  zh: { ...zh, ...shared.zh },
  en: { ...en, ...shared.en },
};

export type Translate = (key: string, params?: Record<string, string | number>) => string;

export function createI18n(locale: Locale): Translate {
  const dict = DICTS[locale] || DICTS.zh;
  return (key, params) => {
    const raw = dict[key] ?? DICTS.zh[key] ?? key;
    return params
      ? raw.replace(/\{(\w+)\}/g, (_, name: string) => (params[name] === undefined ? `{${name}}` : String(params[name])))
      : raw;
  };
}
