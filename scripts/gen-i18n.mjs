// scripts/gen-i18n.mjs — C4 i18n 单一数据源生成器。
// presets.en.json 不再手写维护：由 src/core/presets.ts 的 nameEn/titleEn/
// promptEn/badgesEn 生成。改预置英文只改 presets.ts，然后跑：
//   node --experimental-strip-types scripts/gen-i18n.mjs
// 单测 presets-i18n 守卫生成结果与仓库文件一致，漂移即红。
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { PRESET_TABS, PRESET_CARDS } from "../src/core/presets.ts";

export function buildPresetsEn() {
  const tabs = {};
  const glossary = {};
  for (const tab of PRESET_TABS) {
    tabs[tab.id] = tab.nameEn;
    glossary[tab.name] = tab.nameEn;
  }
  const cards = {};
  for (const card of PRESET_CARDS) {
    cards[card.presetId] = {
      title: card.titleEn,
      prompt: card.promptEn,
      badges: card.badgesEn,
    };
  }
  return { tabs, glossary, cards };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const out = path.join(root, "src/i18n/presets.en.json");
  await writeFile(out, JSON.stringify(buildPresetsEn(), null, 2) + "\n", "utf8");
  console.log("generated src/i18n/presets.en.json from src/core/presets.ts");
}
