// presets-i18n.test.ts — 预置翻译完整性（规格 3.9）
import { test } from "node:test";
import assert from "node:assert/strict";
import presetsEn from "../i18n/presets.en.json" with { type: "json" };
import { PRESET_TABS, PRESET_CARDS } from "../core/presets.ts";

test("每个预置分类都有英文名且与术语表一致", () => {
  for (const t of PRESET_TABS) {
    assert.ok(presetsEn.tabs[t.id], "缺英文名: " + t.id);
    if (t.nameEn) assert.equal(presetsEn.tabs[t.id], t.nameEn, "与术语表不一致: " + t.id);
  }
});

test("每个预置卡都有英文标题且与 presets.ts 一致", () => {
  for (const c of PRESET_CARDS) {
    const en = presetsEn.cards[c.presetId];
    assert.ok(en, "缺英文标题: " + c.presetId);
    if (c.titleEn) assert.equal(en.title, c.titleEn, "标题不一致: " + c.presetId);
  }
  assert.equal(Object.keys(presetsEn.cards).length, 35);
});

test("术语表覆盖全部 10 个分类", () => {
  assert.equal(Object.keys(presetsEn.glossary).length, 10);
});
