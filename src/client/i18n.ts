// i18n.ts — 运行时文案（两个语言包在构建期内联进 client bundle）
import zh from "../i18n/zh.json";
import en from "../i18n/en.json";

export type Locale = "zh" | "en";

const DICTS: Record<Locale, Record<string, string>> = { zh, en };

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
