# M0 · 宿主能力矩阵（Spike 结论）

> 状态：框架已实现，真实宿主验证待做。
> 探测代码见 `src/hostAdapter.ts`（三级回退：官方 API → DOM 回退 → 不可用）。

| 能力 | 官方 API（一级） | DOM 回退（二级） | 不可用（三级） | 真实宿主验证状态 |
|---|---|---|---|---|
| `locale` | ctx.locale | documentElement.lang | 跟随 DSH 界面语言 | ⬜ 待真实宿主验证 |
| `draftApi` | ctx.getDraft / insertDraft（保留原生 Ctrl+Z） | textarea.setRangeText + dispatchEvent | 入口置灰 | ⬜ 待真实宿主验证 |
| `trailingSlot` | ctx.registerTrailingSlot | 「AI 控制电脑」按钮 nextSibling | 输入框卡片右上角浮层 | ⬜ 待真实宿主验证 |
| `userSlot` | conversation.chat.node user 座位替换渲染器 | MutationObserver（仅聊天区容器、≥200ms 节流、messageId 幂等） | 另存为按钮不显示 | ⬜ 待真实宿主验证 |

## M0 Spike 验证步骤（需在 DSH 环境执行）

1. 安装本插件，打开 DSH Web 窗口。
2. 打开控制台查看 `window.__promptboxCaps`（仅开发模式）。
3. 逐项确认四个能力位：官方 API 命中即 true；未命中走回退并打 `data-promptbox-anchor="sibling|float"` 标记。
4. 草稿写入后按 Ctrl+Z，验证原生撤销是否保留。
5. 把结果填回本表，M0 通过后 M1 验收才生效。

## 已按「最小惊讶原则」预定的决策

- 回退插入统一打 `data-promptbox-anchor` 标记（slot / sibling / float 三值）。
- 入口按钮默认胶囊形、SVG 旗帜内五角星、currentColor。
- 面板 z-index 使用统一 token，面板打开时快捷条置底。
