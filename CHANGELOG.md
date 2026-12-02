# Changelog

本文件记录 PromptBox 的重要变更，格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循[语义化版本](https://semver.org/lang/zh-CN/)。

## [2.3.0] - 2026-12-02

**面板重构：22 项交互与视觉问题集中修复（macOS HIG · 磨砂毛玻璃 · 可用性）。**

### Added

- **输入区快捷卡片条**：中央输入框聚焦时在其下方显示精简卡片（标题 + 单行摘要），失焦隐藏；与主面板共用同一份数据与卡片组件，点击填入后输入框保持聚焦。
- **三级标签筛选**：下拉按「分类 → 预置小类（badge）→ 用户标签」分组展示，全局去重。
- **悬浮预览**：正文悬浮 350ms 显示完整 Markdown 预览浮层，移开或 Esc 立即消失。
- **长按拖拽**：长按 320ms 进入拖拽，支持排序（插入线）、跨分类移动（目标 Tab 高亮），顺序持久化；拖拽后该分类自动切换为手动排序。
- **多选批量**：Ctrl/Cmd 多选、Shift 范围选择；批量移动 / 打标签 / 导出 / 删除，Esc 退出。
- **最近删除增强**：显示删除时间、标题、原分类；恢复时原分类不存在则重建并 Toast 说明；30 天过期自动清理。
- **排序切换**：默认按使用频率降序，可在「按使用频率 / 手动顺序」间切换并记忆。
- **版本展示**：面板标题旁统一显示语义化版本 `v2.3.0`。

### Changed

- **「全部」导航**：只显示一个「全部」+ 活跃卡片总数；启动时归一化分类数据，自动清理空名与重复分类。
- **卡片结构**：徽标移到标题下方独立成行（11px、自动附带图标、底色与卡片区分）；正文按 Markdown 分段并保留折叠/展开。
- **导出合并**一个「导出」下拉；「备份查看」固定在关闭按钮左侧。
- **视觉基准**：SF 字体栈、SF Mono 代码字体、Medium 线稿 SVG 图标；圆角 12/8/6；0.5px 半透明 hairline；强调色 `#0071E3`；最小点击热区 36px。
- **磨砂玻璃材质**：面板/弹窗/菜单/悬浮预览统一 `backdrop-filter` 毛玻璃 + 极淡羽化阴影，跟随宿主明暗主题。
- **窄紧凑模式**：面板横向拖拽缩放到临界宽度自动切换，弹簧缓动过渡；紧凑模式下隐藏摘要/徽标/按钮文字、收紧间距，但保留全部功能与 ≥36px 热区。
- **搜索**：120ms 防抖，标题与正文命中词高亮（大小写不敏感、包含匹配）。
- **收藏高亮**：收藏卡片左侧色条 + 淡强调底色。

### Fixed

- **左侧导航点击无响应**：导航项改为事件委托，重渲染不再丢点击。
- **「+新增分类」无反应**：`window.prompt` 在宿主 webview 中被禁用，改用自建输入弹窗。
- **卡片正文格式**：按 Markdown 分段渲染，填入输入框时保留原始 Markdown 换行。
- **键盘可达性**：卡片 `role=button` / `tabIndex=0` / Enter·Space 填入；菜单方向键 + Enter + Esc；面板焦点陷阱与关闭回焦。

## [2.2.0] - 2026-12-01

**界面与交互修复：九项体验问题集中处理。**

### Changed

- **图标全局更换**：入口与「另存为」按钮统一为极简线稿书签/绶带图标（底部 V 形尖角、中心空心圆角五角星、单层圆润轮廓、无底色无阴影）；`icon.svg` 同步更新。
- **导出合并**：右上角原来的 Markdown / JSON 两个按钮合并为一个「导出」下拉菜单。
- **AI 润色 → AI 提示词格式**：按钮改为把内容整理成标准提示词模板（角色 / 背景 / 目标 / 输入 / 约束 / 输出格式 / 验收标准 / 参考示例）；宿主无模型通道时直接套用本地模板，输出一致的骨架。
- **标签筛选改为下拉**：搜索框旁的徽标条换成「全部标签」下拉选择，标签多时不再挤压布局。
- **卡片徽标配色**：徽标底色/描边与卡片底图拉开对比，「有更新」使用品牌色高亮。

### Fixed

- **左侧导航点击无响应**：导航项每次渲染都会重建，改为在稳定的 `railEl` 上做事件委托，点击必然生效。
- **长文本折叠**：正文超过 120 字或 3 行时默认折叠为两行，提供「展开 / 收起」切换，展开后限高滚动。
- **移除「全部」导航项**：侧栏不再显示虚拟「全部」Tab；默认/失效分类自动回退到第一个真实分类。

### Added

- **月度备份快照**：每月首次打开时自动把 Markdown + JSON 存入本地快照（独立键、最多 6 份、单份上限 1.2 MB）；面板「备份查看」按钮可查看、导出单份或立即备份，关闭按钮左侧直达。

## [2.1.0] - 2026-12-01

**预置数据升级：35 张预置卡从占位文案换为可直接使用的完整提示词模板。**

### Changed

- 全部 35 张预置卡的正文替换为完整结构化模板，覆盖横纵分析法、苏格拉底提问、专家会诊、
  最低成本实验、逆向复刻、标杆拆解、失败预演、双层解释等深度方法论。
- 卡片标题按最终命名调整（如「框架学习」→「基础框架认知构建」、「专家圆桌」→「专家会诊」、
  「失败复盘」→「失败预演」、「双语讲解」→「双层解释」）。
- 每张卡补齐 `badges` 标签，便于面板内快速识别用途。
- `src/i18n/presets.en.json` 同步 35 条英文标题，保持中英一致。

> 升级说明：未修改过的预置卡随内容指纹自动同步；用户改过的卡不会被覆盖，只在面板提示「有更新」；
> 删除过的预置卡不会复活。

## [2.0.0] - 2026-12-01

**这是一次结构重写：从「只能跑单测的数据层」变成「可安装、可用的 DSH 组合包」。**

### Fixed（安装失败与结构不合规）

- **安装报错「这个包没有声明组合包，不能作为插件管理」**：清单字段写成了 `dsh.bundles`（复数、host 为 null、client 指向 .ts），
  DSH 只认 `dsh.bundle.patch`。已改为官方结构，并新增 `cordis.patch.yml`。
- `main` 指向 `src/core/store.ts`（TypeScript 源码，loader 无法解析）→ 改为 `lib/index.js` 产物，
  并补充 `exports`（`"."` / `"./client"` / `"./cordis.patch.yml"` / `"./package.json"`）与 `files` 白名单。
- 缺少 `exports["./client"]` 与 `dsh.client.platform` → 浏览器半体不会被加载；已补齐。
- 客户端入口不是 `window.__ModuleLoader__.load({ id, factory })` 形态 → 由 `scripts/build.mjs` 统一包裹，
  并校验模块 id 与包名一致。
- 包名 / `dsh.id` / 存储键三套命名并存 → 统一为 `dsh-promptbox`；`src/tests/version.test` 等校验主版本一致。
- git 安装需要构建授权（pnpm 10 默认拒绝执行 git 依赖的构建脚本）→ 改为提交预构建 `lib/`，安装零构建。
- 仓库没有 `.github/workflows/ci.yml` 但 README 挂了 CI 徽章 → 补齐 CI（typecheck / test / build / lib 同步 / verify / pack）。
- `engines.node` 与官方要求不一致 → 改为 `^22.19 || >=24`。

### Added（真正的浏览器半体，此前完全缺失）

- 入口按钮：跟随「AI 控制电脑」按钮注入；找不到时降级为输入框右上角浮层，并打 `data-promptbox-anchor` 标记。
- 面板：分类侧栏、搜索、标签筛选、卡片列表、键盘上下/回车、Esc 关闭、焦点陷阱与 `aria-*`。
- 卡片操作：单击填入、收藏/取消收藏、编辑、复制一份、移动到分类、软删 + 撤销、最近删除恢复/彻底删除。
- 编辑弹窗：标题 / 分类 / 标签 / 正文，AI 润色按钮，标题必填校验。
- 另存为：AI 回复操作行内追加按钮，一键把回复预填进编辑弹窗。
- 导入导出：Markdown / JSON，合并或覆盖（覆盖需二次确认），导出走 Blob 下载。
- 草稿冲突：输入框已有内容时询问「替换 / 追加」，支持「5 分钟内不再询问」。
- 多标签并发：`storage` 事件检测外部修改后置只读，面板顶部出现「重新加载」。
- host 半体：`/promptbox/api/polish` 本地路由，只接受 loopback POST、校验 Host/Origin、限制 64KB body、
  错误只回固定 code、响应 `no-store`，注册返回 disposer 并交给 `ctx.effect`。
- 模型通道：按 `ctx.llm.complete → stream → chat` 依次探测，全部不可用时回 501，前端降级为本地整理。
- 构建与校验脚本：`scripts/build.mjs`（esbuild）、`scripts/verify-plugin.mjs`（结构合规自检）。
- i18n 运行时：语言包在构建期内联，`zh`/`en` key 对齐由单测保证。

### Fixed（数据层真实缺陷，含测试把错误行为写进断言的情况）

- **预置「有更新」误报**：旧实现只要 `userModified` 就置 `presetHasUpdate=true`，
  每次启动所有改过的预置卡都会亮起，`dismissPresetUpdate` 清掉后下次启动又回来。
  改为按预置内容指纹（`presetHash`）判断「预置本身是否变过」，并在 dismiss 时同步指纹。
- **导出丢快捷区**：Markdown 导出过滤了 `builtin === "quick"`，收藏副本永远不会被导出；
  现只跳过虚拟 Tab「全部」。
- **覆盖导入清空预置卡**：`importCards(replace)` 会把 35 张预置卡一并删掉且直到重启才回来；
  改为保留预置卡，只覆盖用户卡与用户分类。
- **预置分类可被 `removeCategory` 删除**：未写 `dismissedPresetCats`，升级后分类与卡片整体复活；
  现在任何内置分类都拒绝删除，预置分类必须走 `removePresetCategory`。
- **搜索对缺失 `tags` 的旧数据抛错**：`searchCards` 与 `buildTagIndex` 的容错口径统一为 `|| []`。
- **`revision` 先自增后写盘**：写失败时内存与磁盘基准不一致，会让多标签冲突判定误判；
  改为写盘成功后提交 revision。
- **备份提醒与注释不符**：注释承诺「提醒后降为每周一次」，实现只有 30 天阈值；
  新增 `lastReminderAt` + `markBackupReminded`。
- `bootstrap.ts` 用 `import pkg from "../../package.json"` 取版本号（跨出 src 边界、浏览器不可用）→
  改为 `src/core/version.ts` 常量，并由单测校验与 `package.json` 主版本一致。
- 文档漂移：`capability-matrix.md` 指向不存在的 `src/hostAdapter.ts`、`docs/OPEN-QUESTIONS.md` 大小写错误。
- CHANGELOG 三段重复的「Added（装配与润色）」合并。

### Changed

- 宿主能力探测不再猜测 `ctx.getDraft` / `ctx.registerTrailingSlot` / `ctx.askAI` 之类不存在的 API；
  改为「DOM 定位 + 多级候选」，模型调用只在 host 半体经 `ctx.llm` 发生。
- 全仓库 TypeScript 统一 `.ts` 后缀导入 + esbuild 产物；typecheck 拆成 host/核心 与 client 两套配置（避免 DOM/Node 类型互相污染）。
- 单元测试重构为 `bootstrap` / `polish` / `client` / `regressions` 等按模块拆分，共 89 项。

### Removed

- `src/host/host-adapter.ts`、`src/host/polish.ts`（虚构的宿主 API 探测层），由 `src/client/dom.ts` 与 `src/host/polish-route.ts` 取代。
- `src/tests/spike.test.ts`、`src/tests/bootstrap-polish.test.ts`（随旧实现删除，覆盖迁至新测试）。

## [1.0.0]

### Added

- 数据层：迁移（原子/幂等/可回滚）、CRUD 唯一入口、软删与最近删除恢复、order 规则、使用频次口径
- 搜索：大小写不敏感、多关键词 AND、标签索引、派生结果
- 导入导出：Markdown / JSON 回环、元数据注释编码与解析、宽松解析兜底、原型污染过滤
- 预置数据：10 个分类 + 35 张预置卡，presetId 固定映射，预置升级策略（userModified 不覆盖、dismissed 不复活）
- i18n：中英文案与 key 对齐测试
- 启动装配 `bootstrapState()`：加载 → 迁移 → 预置注入 → 条件写回；迁移失败保全原始数据、写盘失败降级只读
- 迁移时同名预置分类合并，避免迁移后出现两个同名 Tab
- `prefs.ts`：UI 偏好与备份记录（搜索历史 ≤10、草稿冲突 5 分钟复用、备份记录 ≤12 条）
- 多标签并发：`watchExternalChanges` + `reload()`
- 性能基准与 78 项单测
