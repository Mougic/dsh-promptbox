# 待确认问题清单（2.0）

> 已解决：安装失败的清单结构、缺失的 client 半体、虚构的宿主 API、7 项数据层缺陷（见 CHANGELOG 2.0.0）。
> 以下是必须在真实 DSH 环境里确认、离线无法验证的点。

## 1. 入口按钮的落点（影响观感，不影响功能）

`src/client/dom.ts` 按 `[data-testid="ai-control-computer"]` → 文本匹配的顺序找锚点。
如果你的 DSH 版本里该按钮不存在或改了文案，会自动降级为输入框右上角浮层。
→ 确认后把真实选择器补进 `findEntryAnchor`（只改这一个函数）。

## 2. 「另存为」按钮的注入位置

目前要求消息操作行里存在「复制 / Copy」按钮且能向上找到 `[data-message-id]` 容器，否则不注入。
→ 若你的版本消息容器没有 `data-message-id`，把实际属性名补进 `App.injectSaveAs`。

## 3. `ctx.llm` 的调用形态

`completeWithHost` 依次尝试 `complete → stream → chat`，参数先对象后字符串。
→ 如果控制台里润色一直降级为「本地整理」，说明三者都不匹配：确认 `ctx.llm` 的真实方法与参数后，
只改 `src/host/polish-route.ts` 里的 `completeWithHost` 一个函数。

## 4. 预置卡正文文案

35 张卡的 title / presetId / 分类已固定，正文仍是结构校验用占位文案。
→ 提供正式文案后替换 `src/core/presets.ts` 的 `PRESET_CARDS`。
注意：内容指纹（`presetHash`）会在升级时自动把未修改的卡同步成新文案；
用户改过的卡会显示「有更新」但不会被覆盖。

## 5. 触屏与无障碍回归

面板已实现 Esc、焦点陷阱、`aria-*`、`prefers-reduced-motion`，但未做触屏手势与 axe-core 自动回归。
→ 需要时补 e2e（当前不在 CI 范围内，CI 只跑 typecheck / test / build / verify / pack）。

## 6. 加密备份（2.8 暂缓）

借鉴同类工具的本地加密导出（密码保护的 JSON 备份）本轮未做：需要先定密钥派生与找回策略，
且与现有 Markdown/JSON 明文备份、邮件备份的兼容方式要一起设计。→ 需要时单独立项。

## 7. 全局快捷键唤醒（2.8 暂缓）

类似 Raycast 的快捷键呼出迷你搜索框本轮未做：可能与 DSH 宿主快捷键冲突，
需先在真实宿主里确认可用键位。→ 确认键位后再做，面板内方向键/Enter 已可用。

## 8. 提示词链式组合 / 跨工具格式导出 / 相似推荐（2.9 暂缓）

借鉴同类工具的链式组合（多提示词串联）、Raycast/Bob 等格式导出、相似提示词推荐本轮未做：
价值需真实使用场景验证，且与变量填充、频率排序的交互要一起设计。→ 需要时单独立项。
