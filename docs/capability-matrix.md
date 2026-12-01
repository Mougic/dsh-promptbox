# 宿主对接矩阵（2.0 版）

> 结论先行：**不使用任何未经证实的宿主 UI API**。界面挂载全部走「DOM 定位 + 多级候选 + 幂等标记」，
> 模型调用只在 host 半体经 `ctx.llm` 发生。任何一级失败都只是降级，不会中断页面。
> 探测代码集中在 `src/client/dom.ts` 与 `src/host/polish-route.ts`。

| 能力 | 一级（首选） | 二级（回退） | 三级（不可用） | 代码位置 |
|---|---|---|---|---|
| 输入框定位 | 可见且最靠下的 `textarea` | 可见的 `contenteditable` / `.ProseMirror` | 无：提示「先打开一个对话」 | `findComposer` |
| 写入输入框 | `setRangeText`（保留原生撤销） | `execCommand("insertText")`（contenteditable） | 直接赋值 + 派发 `input` | `insertIntoComposer` |
| 入口锚点 | `[data-testid="ai-control-computer"]` | 文本匹配「AI 控制电脑 / Control computer」的按钮 | 输入框容器右上角浮层 | `App.ensureEntry` |
| 另存为锚点 | 含「复制 / Copy」的按钮 + `[data-message-id]` 容器 | `[data-testid*="message"]` 容器 | 不注入（保持页面原样） | `App.injectSaveAs` |
| 语言 | UI 偏好显式选择 | `documentElement.lang` | `navigator.language` → 默认 zh | `resolveLocale` |
| AI 润色 | `ctx.llm.complete` | `ctx.llm.stream` / `ctx.llm.chat` | 本地规则整理（`polishLocally`） | `completeWithHost` |

## 为什么不用 `ctx.slots.inject`

槽位 API 的注册名与 props 形状随 DSH 版本变动，且一旦注册失败，插件会静默不显示。
本插件只需要「一个按钮 + 一个浮层」，用 DOM 注入即可覆盖，代价是布局大改时需要调整选择器 ——
这部分被限制在 `src/client/dom.ts` 一个文件里，并且所有注入点都带 `data-promptbox-*` 标记，重复注入会被跳过。

## 润色路由的安全边界

`POST /promptbox/api/polish`（`src/host/polish-route.ts`）：

- 只接受 `POST`，且 `socket.remoteAddress` 必须是 loopback（含 `::ffff:127.0.0.1`）；
- `Host` 头与 `Origin`（若有）必须是 localhost / 127.0.0.1，挡 DNS rebinding 与跨站调用；
- body ≤ 64KB，输入截断到 8000 字符；
- 错误只返回固定 code（`FORBIDDEN` / `BODY_TOO_LARGE` / `LLM_UNAVAILABLE` …），不泄漏内部异常；
- 响应 `Cache-Control: no-store`；
- 注册返回 disposer，由 `ctx.effect` 持有，插件卸载即释放。

## 仍需真机确认的点

见 `docs/open-questions.md`。
