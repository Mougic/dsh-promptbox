// version.ts — 插件版本（预置升级判定用）的单一事实来源。
// 不从 package.json 导入：浏览器 bundle 里无法解析 JSON 模块，且 import 会跨出 src 边界。
// src/tests/version.test.ts 会校验本常量与 package.json 的主版本号一致。
export const PLUGIN_VERSION = 2;
