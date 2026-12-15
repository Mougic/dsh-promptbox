// presets-i18n.test.ts — 预置翻译完整性（presets.en.json 与 presets.ts 一致）
import { test } from "node:test";
import assert from "node:assert/strict";
import presetsEn from "../i18n/presets.en.json" with { type: "json" };
import { PRESET_TABS, PRESET_CARDS } from "../core/presets.ts";

const CJK = /[\u4e00-\u9fff]/;

test("每个预置分类都有英文名，tabs/glossary 与 presets.ts 一致", () => {
  assert.equal(Object.keys(presetsEn.tabs).length, 10);
  assert.equal(Object.keys(presetsEn.glossary).length, 10);
  // glossary 键用中文分类名原文（含 emoji 前缀）
  assert.deepEqual(Object.keys(presetsEn.glossary).sort(), PRESET_TABS.map((t) => t.name).sort());
  for (const t of PRESET_TABS) {
    assert.ok(t.nameEn, "缺 nameEn: " + t.id);
    assert.equal(presetsEn.tabs[t.id], t.nameEn, "tabs 与 nameEn 不一致: " + t.id);
    assert.equal(presetsEn.glossary[t.name], t.nameEn, "glossary 与 nameEn 不一致: " + t.name);
  }
});

test("每张预置卡英文标题/正文/badges 完整且与 presets.ts 一致", () => {
  assert.equal(Object.keys(presetsEn.cards).length, 35);
  assert.deepEqual(
    Object.keys(presetsEn.cards).sort(),
    PRESET_CARDS.map((c) => c.presetId).sort(),
    "presets.en.json cards 与 PRESET_CARDS 一一对应",
  );
  for (const c of PRESET_CARDS) {
    const en = presetsEn.cards[c.presetId];
    assert.ok(en, "缺英文条目: " + c.presetId);
    assert.ok(c.titleEn && c.promptEn, "英文标题/正文非空: " + c.presetId);
    assert.equal(en.title, c.titleEn, "标题不一致: " + c.presetId);
    assert.equal(en.prompt, c.promptEn, "正文不一致: " + c.presetId);
    assert.deepEqual(en.badges, c.badgesEn, "badges 不一致: " + c.presetId);
    assert.equal(c.badgesEn.length, c.badges.length, "badgesEn 与 badges 一一对应: " + c.presetId);
    // 英文版不应残留中文（变量名已译为英文）
    assert.ok(!CJK.test(c.titleEn), "titleEn 残留中文: " + c.presetId);
    assert.ok(!CJK.test(c.promptEn), "promptEn 残留中文: " + c.presetId);
    for (const b of c.badgesEn) assert.ok(b.trim() && !CJK.test(b), "badgesEn 残留中文: " + c.presetId);
  }
});
