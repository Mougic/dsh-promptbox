# 待确认问题清单

> 历史开发问题已全部修复（见 CHANGELOG）。当前仅剩以下待办。

## 1. 预置卡正文文案（唯一阻塞项）

规格 3.8 要求「完整沿用用户提供的预置 JSON（35 张卡）」，但该 JSON 尚未提供。
当前 35 张卡的 title / presetId / 分类严格按规格映射，**prompt 正文为结构校验用占位文案**。
→ 提供原始 JSON 后替换 `src/core/presets.ts` 的 `PRESET_CARDS`（仅动这一个文件），
`src/tests/presets.test.ts` 会自动校验 35 卡、无重复标题、presetId 映射齐全。

## 2. 真实 DSH 宿主验证（M0 收尾）

能力矩阵（`docs/capability-matrix.md`）四项能力的真实宿主验证状态均为待验证。
→ 在 DSH 环境运行后查看 `window.__promptboxCaps` 回填。

## 3. DSH Client 插件接入方式

`activate(ctx, dom)` 的签名按宿主上下文假设编写；`package.json` 的 `dsh.bundles.client`
路径按 DSH 插件清单约定编写。确切 manifest 字段与挂载 API 需官方模板确认。
→ 提供官方模板仓库地址后对齐 `src/client/index.ts`。

## 4. AI 润色的宿主通道名

`src/host/polish.ts` 按「askAI → complete → 宿主 fetch 网关」三级探测当前模型通道，
均为约定名称。DSH 宿主实际的 AI 调用 API 名需在真实环境核实后调整（改动集中在
`polishPrompt` 一个函数）。

## 已完成（供复核）

启动装配 `bootstrapState()`、迁移同名预置分类合并、预置注入写回、AI 润色
（含本地降级）、i18n 103 key 双语对齐、类型检查入 CI——详见 CHANGELOG。
