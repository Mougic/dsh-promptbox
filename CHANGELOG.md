# Changelog

本文件记录 PromptBox 的重要变更，格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循[语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

### Added
- 数据层：迁移（原子/幂等/可回滚）、CRUD 唯一入口、软删与最近删除恢复、order 规则、使用频次口径
- 搜索：大小写不敏感、多关键词 AND、标签索引、派生结果
- 导入导出：Markdown / JSON 回环、元数据注释编码与解析、宽松解析兜底、原型污染过滤
- 预置数据：10 个分类 + 35 张预置卡，presetId 固定映射，预置升级策略（userModified 不覆盖、dismissed 不复活）
- 宿主适配：locale / draftApi / trailingSlot / userSlot 四项能力的探测与三级回退
- i18n：中英文案与 key 对齐测试
- 测试：78 项单测，覆盖迁移、CRUD、回环、预置、i18n、偏好、性能基准

### Fixed
- `Store` 构造函数引用未定义的 `loadState`，启动即抛 `ReferenceError`
- Markdown 导入回环丢失 `presetId` / `tags` / `badges` / `order` / 英文标题
- 删除预置卡未记入 `dismissedPresetIds`，升级后被重新加回
- 复制卡片无条件重排整个分类，打乱用户拖拽后的顺序
- 元数据注释未转义 `*/`，可能破坏注释结构
- 删除预置分类后，升级时该分类与其下预置卡被复活（新增 `dismissedPresetCats` 与 `removePresetCategory`）
- Markdown 多行正文回环时尾部 `】` 错位（改为 `【】` 深度计数判定正文边界）
- 悬空 `categoryId` 卡片仍出现在搜索与渲染中（新增 `repairDanglingCards` 校正）

### Added（本轮新增）
- `i18n/presets.en.json`：预置英文 + 术语表，附「预置翻译完整性」单测
- `src/core/prefs.ts`：UI 偏好与备份记录读写（搜索历史 ≤10、草稿冲突 5 分钟复用、备份记录 ≤12 条、30 天提醒判定）
- 多标签并发：`Store.watchExternalChanges` 监听 storage 事件，外部 revision 更新时置只读，确认后 `reload()`
- 类型系统：`tsconfig.json`（strict，CI 含 `tsc --noEmit`）、types.ts 补齐 `dismissedPresetCats` / `presetHasUpdate`
- i18n 全量补齐至 97 key（Toast、菜单、编辑弹窗、导入导出、备份、aria-label、错误）
- `cardsWithPresetUpdate(state)`：查询「预置卡有更新」的卡，供 UI 展示对比提示
- README 增加 CI / License / Node 徽章，仓库地址更新为 Mougic/dsh-promptbox

### Added（装配与润色）
- `src/core/bootstrap.ts`：`bootstrapState()` 一站式启动（加载 → 迁移 → 预置注入 → 写回），
  修复 mergePresets 无调用点导致预置卡从未进入用户库的问题
- 迁移时同名预置分类合并：旧「学习理解」复用 `cat_learn`，不再出现双 Tab
- `src/host/polish.ts`：AI 提示词润色——三级通道探测当前 DSH 模型（askAI → complete → 宿主网关），
  失败降级本地规则润色；`onPolishClick()` 覆盖填回输入框并保留原生撤销
- i18n 新增润色文案 6 项（zh/en 各 103 key）
- 文档：open-questions.md 重写为当前待办（4 项）

### Added（装配与润色）
- `src/core/bootstrap.ts`：`bootstrapState()` 一站式启动（加载 → 迁移 → 预置注入 → 条件写回）
- 迁移时同名预置分类合并：旧「学习理解」复用 `cat_learn`，不再出现双 Tab
- `src/host/polish.ts` + `onPolishClick()`：AI 提示词润色，覆盖填入保留原生撤销
- i18n 103 key 双语对齐；`src/tests/spike.test.ts` 三级降级路径验证

### Fixed（本轮，正确性问题 7 项 + 定调 1 项）
- **迁移失败覆盖用户原始数据**：失败时主键保持原样、原始内容保全到 v0.backup、本次会话抑制持久化（`persistSuppressed`）
- **存储满启动崩溃**：捕获写盘失败，降级只读并标记 `storageFull`，插件仍可用（规格 2.4）
- **每次启动无条件写盘**：预置无实质变化时不写盘，revision 不再空转
- **`presetHasUpdate` 永不复位**：新增 `dismissPresetUpdate(state, cardId)`，用户查看对比后清除
- **润色覆盖丢失原文**：改用 `setRangeText` 全文替换，Ctrl+Z 可还原（规格 1.2）
- **润色并发竞态**：请求序号保护，只接受最后一次请求结果
- **版本号双写脱节**：`PLUGIN_VERSION` 改为从 package.json version 派生主版本号
- **AI 失效改原文（定调）**：AI 不可用/失效时不改用户原文，返回 unavailable 供 UI 置灰按钮
- 分类重名判定未 trim：「学习理解」与「学习理解 」可并存
- `addCard` 未校验标题必填，可创建纯空格标题卡片（规格 3.3）
- 预置升级未同步 badges；`cardsWithPresetUpdate` 读取接口缺失
