// version.ts — 插件版本的单一事实来源（首装预置版本标记 + UI 展示）。
// 不从 package.json 导入：浏览器 bundle 里无法解析 JSON 模块，且 import 会跨出 src 边界。
// src/tests/version.test.ts 会校验主版本号与 package.json 一致；发版时两处一起改。
export const PLUGIN_VERSION = 3;
/** 完整语义化版本：面板展示、升级提示统一用这一个值 */
export const PLUGIN_VERSION_STRING = "3.2.2";

/** 比较语义化版本：a 比 b 新返回 1，相同返回 0，更旧返回 -1（忽略 v 前缀与预发布后缀） */
export function compareVersions(a: string, b: string): number {
  const parts = (value: string) => value.replace(/^v/i, "").split("-")[0].split(".").map((n) => Number.parseInt(n, 10) || 0);
  const left = parts(a);
  const right = parts(b);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const x = left[i] ?? 0;
    const y = right[i] ?? 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}
