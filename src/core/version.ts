// version.ts — 插件版本的单一事实来源（预置升级判定 + UI 展示）。
// 不从 package.json 导入：浏览器 bundle 里无法解析 JSON 模块，且 import 会跨出 src 边界。
// src/tests/version.test.ts 会校验主版本号与 package.json 一致；发版时两处一起改。
export const PLUGIN_VERSION = 2;
/** 完整语义化版本：面板展示、升级提示统一用这一个值 */
export const PLUGIN_VERSION_STRING = "2.3.0";
