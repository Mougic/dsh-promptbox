# PromptBox（提示词盒子）· [dsh-promptbox](https://github.com/Mougic/dsh-promptbox)

[![CI](https://github.com/Mougic/dsh-promptbox/actions/workflows/ci.yml/badge.svg)](https://github.com/Mougic/dsh-promptbox/actions/workflows/ci.yml)
![License](https://img.shields.io/badge/license-MIT-blue)
![Node](https://img.shields.io/badge/node-%E2%89%A522-green)

面向 [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) Web 客户端的提示词库插件。

在对话输入框旁一键调出提示词库：按分类浏览、搜索、收藏到快捷区、单击填入输入框；支持把任意一条 AI 回复「另存为提示词」，以及 Markdown / JSON 导入导出与本地备份。

> 状态：M1 数据层与预置数据已完成并通过 41 项单测；UI 组装与真实宿主联调待完成。详见 [已知限制](#已知限制)。

## 特性

- **10 个分类**：快捷区、全部，以及学习理解、内容创作、分析判断、构思设计、工程执行、拆解复刻、教学表达、新导入
- **35 张预置提示词**，按 `presetId` 固定映射，插件升级时自动同步（用户改过的不会被覆盖）
- **统一数据层**：所有面板、快捷条、另存为、导入操作走同一套 store，不存在分叉写入
- **安全导入**：原型污染过滤、HTML 转义、Markdown 元数据注释编码
- **本地优先**：全部数据存于浏览器 localStorage，不上传任何服务器
- **AI 润色**：新增/另存提示词时一键调用当前 DSH 模型把手写内容改写为结构化提示词，覆盖填入输入框；AI 不可用时自动降级本地整理
- **中英双语**：预置内容双语跟随，用户自定义内容不翻译

## 安装

```bash
# 通过 DSH CLI 安装（web profile）
dsh plugin --profile web add git+https://github.com/Mougic/dsh-promptbox.git

# 或在 DSH 插件管理界面中选择「从 Git 仓库安装」
```

安装后，插件入口出现在对话输入框「AI 控制电脑」按钮右侧；若该位置不可用，插件会自动降级到输入框卡片右上角悬浮入口。

## 目录结构

```
src/
  core/                 # 环境无关的核心逻辑（可独立单测）
    bootstrap.ts        # 启动装配：加载 → 迁移 → 预置注入 → 写回
    types.ts            # 数据模型：State / Category / Card
    store.ts            # 数据层唯一入口：迁移、CRUD、搜索、order、容量、并发
    prefs.ts            # UI 偏好与备份记录
    transfer.ts         # 导入导出：Markdown / JSON 回环、安全过滤
    presets.ts          # 35 张预置卡与升级策略
  host/
    host-adapter.ts     # 宿主能力探测与三级回退（官方 API → DOM → 不可用）
    polish.ts           # AI 提示词润色（当前模型 → 本地降级）
  i18n/                 # zh.json / en.json
  tests/                # 78 项单测（含三级降级 Spike 验证） + 性能基准
docs/
  capability-matrix.md  # 宿主能力矩阵
  open-questions.md     # 待确认问题
```

## 本地开发

无需 `npm install`——测试基于 Node 内置 `node:test` 与 TypeScript 类型剥离。

```bash
npm test
# node --experimental-strip-types --test src/tests/*.test.ts
```

## 数据键（localStorage）

| 键 | 内容 |
|---|---|
| `dsh.prompt-Box.state.v1` | 分类与卡片主数据（含 `revision` 用于多标签并发检测、`dismissedPresetCats` 已删除预置分类） |
| `dsh.prompt-Box.state.v0.backup` | 迁移前的原始数据备份（迁移时整份写入） |
| `dsh.prompt-Box.ui.v1` | 界面偏好：当前分类、标签筛选、语言、搜索历史（≤10）、草稿冲突策略（5 分钟复用） |
| `dsh.prompt-Box.backup.v1` | 备份记录：上次导出时间、各格式导出时间、最近 12 条导出记录 |

## 导入导出格式

### Markdown

整库单文件，按分类分节，元数据以注释形式随卡保存，保证导出再导入不丢字段：

```markdown
# PromptBox Export
{/* promptbox:meta {"version":1,"exportedAt":"...","locale":"zh"} */}

## 分类：学习理解
### 总结摘要
{/* promptbox:card {"id":"pp_learn-summary","presetId":"learn-summary","tags":[],"badges":[],"order":100} */}
**输入**：【粘贴内容】
```

导入时若缺少元数据注释，会按 `## 分类：` / `### 标题` / `**输入**：【…】` 宽松兜底解析。

### JSON

```json
{
  "version": 1,
  "exportedAt": "2026-01-01T00:00:00.000Z",
  "categories": [],
  "cards": [],
  "deletedCards": []
}
```

导入提供**合并**（按 id / presetId 去重）与**覆盖**两种模式，覆盖需二次确认。

## 扩展开发

- 想加自己的预置卡：在 `src/core/presets.ts` 增加条目，并为其分配固定的 `presetId`（不要用标题生成 id）。
- 想改文案：编辑 `src/i18n/zh.json` 与 `src/i18n/en.json`，两侧 key 必须一致（`src/tests/i18n.test.ts` 会校验）。
- 宿主能力差异：只在 `src/host/host-adapter.ts` 中处理，业务层不直接调用宿主 API。

## 已知限制

1. 预置卡正文为占位文案，正式文案待补（见 `docs/open-questions.md`）。
2. 主面板、快捷条、编辑弹窗等 UI 组件尚未完成视觉实现。
3. 宿主能力矩阵中四项能力尚未在真实 DSH 环境验证。
4. 触屏适配、axe-core 回归、Safari 导出兜底、IndexedDB 降级未实现。

## License

[MIT](LICENSE)
