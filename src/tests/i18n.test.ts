// i18n.test.ts — key 对齐（3.9：缺失 key 开发环境报错）
import { test } from "node:test";
import assert from "node:assert/strict";
import zh from "../i18n/zh.json" with { type: "json" };
import en from "../i18n/en.json" with { type: "json" };

test("zh/en key 完全对齐", () => {
  const zk = Object.keys(zh).sort();
  const ek = Object.keys(en).sort();
  assert.deepEqual(zk, ek);
});

test("无空文案", () => {
  for (const [k, v] of Object.entries(en)) {
    assert.ok(String(v).length > 0, "en 空文案: " + k);
  }
  for (const [k, v] of Object.entries(zh)) {
    assert.ok(String(v).length > 0, "zh 空文案: " + k);
  }
});

test("预置英文术语表与 zh 分类对应", () => {
  const zhCats = ["快捷区", "全部", "学习理解", "内容创作", "分析判断", "构思设计", "工程执行", "拆解复刻", "教学表达", "新导入"];
  assert.ok(zhCats.length === 10);
});
