## 改了什么

<!-- 一句话说明；关联 Issue 用 #编号 -->

## 影响范围

- [ ] DSH 插件（src/）
- [ ] 浏览器扩展（browser-extension/，独立仓为镜像、勿直接改独立仓）
- [ ] promptbox-skill
- [ ] 文档

## 自查

- [ ] `npm run typecheck && npm test && npm run build && npm run verify` 全过（扩展另跑其 typecheck/test/build:ext/validate）
- [ ] `lib/` 与 `browser-extension/dist*/` 产物已随源码提交，未手改产物
- [ ] README 功能描述与实现一致；同步口径为「卡片 + 语言 + 分类顺序」
- [ ] 未粘贴/提交任何 Token、配对码、邮箱授权码、个人卡片或备份文件
- [ ] 新行为有单测或不变量条目（docs/invariants.md）
