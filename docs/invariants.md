# 不变量清单与历史缺陷映射

本文件记录 PromptBox 的**可检查不变量**、它们对应的历史缺陷，以及用什么方式检查。
配套代码：`src/tests/`（属性/回归/阶段专项：`properties.test.ts`、`regressions.test.ts`、`stage1-sync.test.ts`、`stage2-features.test.ts`、`mail-route.test.ts` 等）、`browser-extension/tests/`（扩展单测与模拟 DOM）、`scripts/verify-plugin.mjs`（构建/结构自检）、独立仓镜像哈希校验脚本 `verify-sync-manifest.mjs`（源在 `browser-extension` 的 `scripts` 目录）。当前版本 v3.6.0，不变量 INV-01~84 与 INV-EXT-1~7。

## 方法与边界

- **属性测试**：固定种子 PRNG（`mulberry32(0xC0FFEE)`）+ 小范围穷举，随机生成状态与输入，断言不变量恒成立。
  失败信息带迭代序号，可用同一种子复现。
- 这是**反例搜索**，不是证明：通过只说明在给定样本空间内没找到反例。
- **未使用** TLA+ / Alloy 等形式化方法，因此任何文档都不会声称「已证明」。
- 不引入 fast-check 等新依赖（安装零构建、离线可跑）。
- 交互/视觉类缺陷无法在 Node 里做 DOM 属性测试，改用浏览器实测（见文末验收清单）。

运行：`npm test`、`npm run verify`。

## 一、不变量清单

| ID | 不变量 | 实现位置 | 检查 |
| --- | --- | --- | --- |
| INV-01 | 卡片排序是原集合的排列；置顶卡片恒在最前；usage 模式使用次数单调不增；排序幂等 | `logic.ts` `sortCards` | 属性 |
| INV-02 | 面板列表只含活跃卡，且每条都满足分类/关键词/标签/徽标筛选，无漏项无重复 | `logic.ts` `visibleCards` | 属性 |
| INV-03 | 「全部」视图关键词结果与独立 oracle 一致（含 tags 缺失容错；阶段2 删 searchCards/tagIndex 死路径，搜索只走 visibleCards） | `logic.ts` `visibleCards` | 属性 |
| INV-04 | Markdown 导出→解析逐字还原标题与正文（含 `】【`、多行、空行、行首 `#`） | `transfer.ts` | 属性 |
| INV-05 | JSON 导出→解析：活跃卡与已删卡分离且不丢 | `transfer.ts` | 属性 |
| INV-06 | 合并导入幂等：同一份备份连导两次，第二次零新增、全部跳过 | `store.ts` `importCards` | 属性 |
| INV-07 | 软删卡对所有列表不可见；恢复后可见；90 天保留期只清理过期项 | `store.ts` | 属性 |
| INV-08 | 内置/预置分类永不可删（抛 `NOT_DELETABLE`）；用户分类删除只软删其卡片 | `store.ts` | 属性 |
| INV-09 | 同一源卡最多一份快捷副本；重复收藏返回同一副本；取消收藏不改原卡 | `store.ts` | 属性 |
| INV-10 | 使用频次只在单击填入时 +1，5 秒窗口内重复调用只计一次 | `store.ts` `recordUsage` | 属性 |
| INV-11 | JSON 净化后不含 `__proto__/constructor/prototype`，不污染原型 | `transfer.ts` `sanitizeJson` | 属性 |
| INV-12 | 浮层（菜单/预览/下拉）在视口或面板 bounds 内，留 margin；超高才给 `maxHeight` | `logic.ts` `clampPopover` | 属性 + 浏览器 |
| INV-13 | `escapeHtml` 输出不含裸 `< > " '`，`&` 只能是实体开头，且可逆 | `transfer.ts` | 属性 |
| INV-14 | 徽标色只保留 `#rrggbb`（小写）；键去空白且长度 ≤ 40 | `transfer.ts` `sanitizeTagColors` | 属性 |
| INV-15 | 旧数据迁移幂等；非法输入返回 `null` 且不抛错；卡片分类必可解析 | `store.ts` `migrate` | 属性 |
| INV-16 | 分类归一化幂等；内置「快捷区/全部/新导入」必存在；分类 id 唯一 | `store.ts` `normalizeCategories` | 属性 |
| INV-17 | 键盘步进环形可逆、不越界；空列表返回 -1 | `logic.ts` `stepIndex` | 属性 |
| INV-18 | 版本比较反对称、相等自反 | `version.ts` `compareVersions` | 属性 + 单测 |
| INV-19 | 搜索高亮区间合法、不重叠、覆盖全部出现 | `logic.ts` `matchRanges` | 属性 |
| INV-20 | Markdown 分段不抛错，块文本必来自原文 | `logic.ts` `markdownBlocks` | 属性 |
| INV-21 | 每次成功写盘 `revision` 恰好 +1；写失败时内存与磁盘基准一致（不前进） | `store.ts` `save` | 属性 |
| INV-22 | 预置仅首装：主键不存在才注入 35 张；旧数据升级不新增/不更新/不复活/无有更新徽标，卡片分类零变化 | `presets.ts` `seedPresets` / `bootstrap.ts` | 单测 |
| INV-23 | 覆盖导入保留全部预置卡；只覆盖用户卡与用户分类 | `store.ts` | 单测 |
| INV-24 | 备份提醒：>30 天提醒一次，之后最多每周一次；从未导出不提醒 | `prefs.ts` | 单测 |
| INV-25 | 版本号单一来源：`version.ts` 与 `package.json` 一致 | `version.ts` | 单测 |
| INV-26 | 包结构合规：`dsh.bundle.patch`、入口产物存在且非 `.ts`、client 半体包裹与模块 id | `package.json` / `lib/` | verify |
| INV-27 | 文档引用的仓库路径都存在；CI workflow 存在；`engines.node` 符合官方要求 | `README.md` / `docs/` / `.github` | verify |
| INV-28 | 窗口化渲染：≤300 张全量、超阈值只渲染一页前缀，滚动按页增长且封顶到总数 | `logic.ts` `windowLimit` + `views.ts` `growWindow` | 属性 + 浏览器 |
| INV-29 | 预览浏览：点「预览」开界面（标题+tag/正文可编辑/底部取消追加替换），全程不弹变量填写、填入原文占位；无悬浮预览 | `views.ts` `openPreview` | 单测（保存三态）+ 浏览器 |
| INV-30 | 编辑脏检查：字段任一变化即脏、无变化不脏（缺失按空串） | `logic.ts` `isDirty` | 单测 + 浏览器 |
| INV-31 | 插入模式：追加到真末尾并加换行分隔、替换不依赖选区，与选区状态无关 | `dom.ts` `composeInsertText`/`insertIntoComposer` | 单测（桩）+ 浏览器 |
| INV-32 | 变量占位符提取去重保序、填充后无残留占位符、未提供值保留原样 | `logic.ts` `extractVariables`/`fillVariables` | 属性（300 组回环）+ 浏览器 |
| INV-33 | 多标签筛选为 AND：结果卡含全部所选标签 | `logic.ts` `visibleCards` `tags` | 单测 + 浏览器 |
| INV-34 | 邮件到期判定：off 恒否、首次开启即到期、间隔边界正确 | `prefs.ts` `mailBackupDue` | 单测 |
| INV-35 | 邮件错误只回固定分类 code，不透传授权码/原始错误；465/587 与 SSL 组合校验 | `mail.ts` `classifyMailError` | 单测 + 真机发送 |

| INV-36 | 选区替换：手动选区只换选区、无选区全量、越界全量；写入校验失败必降级并标记 degraded | `dom.ts` `computeReplaceResult`/`snapshotComposerSelection`/`insertIntoComposer` | 属性（200 组）+ 单测桩 + 浏览器 |
| INV-37 | manualVars 三态：false 不弹窗、true/未设置有变量才弹窗；导入导出回环不丢、非法值净化 | `logic.ts` `shouldPromptVars` / `store.ts` / `transfer.ts` | 单测 |
| INV-38 | 备份查看单击直达；【变量】迁移入口与代码已删除，不再改写已存卡片 | `views.ts` | 浏览器 + 代码审计 |
| INV-39 | 变量值记忆按卡隔离、空值不记、损坏容错、上限淘汰、不进导出文件 | `logic.ts` `loadVarMemory`/`saveVarMemory` | 单测 |
| INV-40 | 邮件探活四分类可区分（不可达/未注册/拦截/组件未装），诊断不含授权码、邮箱打码 | `mail.ts` `classifyRouteProbe`/`routeCandidates`/`maskEmail` | 单测 + 真机 |
| INV-41 | 端口改 465 自动开 SSL、587 自动关，只在变为该值时联动一次 | `app.ts` 邮件弹窗 | 浏览器 |
| INV-42 | 空正文点 AI 格式直接填标准模板骨架，不报错、不走 AI；非空按原规则 | `polish.ts` / `app.ts` | 单测 + 浏览器 |
| INV-43 | 预览保存三态：未改不保存；改后默认本次有效，可覆盖/另存为新卡；另存先填属性后填入 | `logic.ts` `resolvePreviewSaveMode` / `views.ts` | 单测 + 浏览器 |
| INV-44 | 快捷区固定卡（按源卡）在前、其余按源卡频率降序 | `logic.ts` `quickCards` / `store.ts` | 属性 + 单测 |
| INV-45 | 正文同源：列表/编辑/预览/填入同一来源，收藏副本空正文回退源卡；选区唯一重定位、歧义回退全量；填入失败复制兜底如实提示 | `logic.ts` `cardPromptText` / `dom.ts` | 属性 + 单测 + 浏览器 |
| INV-46 | 邮件状态分色：探活 ok 绿/失败红；手动发送后弹窗内明确成功绿或失败红+SMTP 分类，不静默 | `mail.ts` `routeStatusTone`/`mailResultTone` / `app.ts` | 单测 + 真机 |
| INV-47 | 邮件发送失败只按本次尝试分类（抛错=路径不可达、超时、HTTP status/code、SMTP 认证/连接/TLS/拒收），探活结果永不拼进发送文案；弹窗状态只留一处；手动发送全程反馈（发送中→成功绿保留弹窗/失败红+原因+复制诊断）；诊断含发送尝试（时间/结果/status/code/错误名）、邮箱打码、无授权码 | `mail.ts` `classifyMailSendFailure` / `app.ts` 邮件弹窗 | 单测 + 属性 + 真机 |
| INV-48 | 自动邮件备份失败退避：记录失败时间与原因，当天只提示一次不重试，次日再试；自动/手动成功清除失败状态 | `prefs.ts` `shouldAttemptMailAuto`/`recordMailAutoFailure`/`clearMailAutoFailure` | 单测 + 属性 |
| INV-49 | 填入校验规范化包含判定（空白/Markdown 标记/智能标点差异容忍）+延迟复检；插入文本已在场报成功不复制，真失败才剪贴板兜底；append/replace/选区语义不变 | `dom.ts` `normalizeForInsertCheck`/`insertedTextPresent`/`composerContainsInserted` | 单测 + 属性 + 真机 |
| INV-50 | 设置结构：同步卡置顶 + 通用/数据/关于（站点/备份快照/高级折叠、GitHub 输入开关开才展开、搜索命中折叠项自动展开），一级默认 ≤15 行且原功能全可达；备份查看=状态行+快照列表（日期+导出，删除次级）+立即备份；DSH 与扩展同名对齐 | `views.ts` `openSettings`/`openBackupDialog`、ext `panel-view.ts` | 单测 + 浏览器 |
| INV-51 | 语言跟随：全局文案、预置标题/正文/徽标、分类名、邮件文案、日期格式随语言；自定义内容不翻译；选择持久化；English 无中文残留（自定义与语言自称「中文」除外）；中英键对齐 | `logic.ts` `cardTitle`/`localizedCardPrompt`/`cardBadges`/`categoryName`/`formatTime`、`i18n/*.json` | 单测 |
| INV-52 | 变量四件：`{{变量=默认}}` 预填、`{{变量=[选项1\|选项2]}}` 下拉单选、`{{$date}}/{{$time}}` 系统宏自动填不弹窗、填写时实时预览全文；旧 `{{变量}}` 兼容，变量记忆/手动填写开关不破；预览界面不弹填写且填入原文占位（宏亦不替换，与所见一致） | `logic.ts` `parseVariables`/`fillVariables`/`applySystemMacros` / `app.ts` 变量弹窗 | 单测 + 属性 + 浏览器 |
| INV-53 | 邮件超时有界：host verify/sendMail 总超时回 JSON `MAIL_TIMEOUT` 分类不挂死/断连；客户端 AbortController 超时文案明确且长于 host 超时 | `mail.ts` 超时常量 / `host/mail-route.ts` `withMailTimeout` / `app.ts` `mailFetch` | 单测 + 真机 |
| INV-54 | 邮件发送分阶段：export 生成备份→encode→serialize→fetch；verifyOnly 不生成快照；fetch 前失败分类 `export-failed` 并提示「备份内容生成失败」，`unreachable` 只留给 fetch 本身抛错；诊断含 stage 与脱敏错误（无邮箱/授权码/正文）；异常卡片数据（正文缺失/非字符串、空卡、循环引用、BigInt）导出 md/json 永不抛错、单张坏卡不拖垮整份导出，入库即归一化文本字段 | `mail.ts` `prepareMailAttachments`/`serializeMailPayload`/`sanitizeMailDiagnosticError` / `transfer.ts` 导出归一化 / `store.ts` `asText` | 单测 + 属性 + 真机 |
| INV-55 | 下拉/菜单/说明浮层挂 body 顶层容器，z-index 层级表遮罩(2147483000) < 下拉(2147483600) < Toast(2147483700)；定位以视口为界、空间不足向上翻转（`flipped`），不被面板 overflow 裁剪/遮罩盖住 | `ui.ts` `mountTopLayer`/`Z_INDEX`、`logic.ts` `clampPopover` | 单测 + 浏览器 |
| INV-56 | 分类链接仅 http/https：新建/编辑/导入非法链接拦截或清除；挂链接分类点击新窗口跳转且不改筛选，无链接保持筛选；「图像提示词」外链固定预置分类之后、noopener noreferrer | `categories.ts` `normalizeCategoryUrl`、`store.ts`、`views.ts` | 单测 + 浏览器 |
| INV-57 | 多级分类 ≤5 级：新建/移动/导入都拦第 6 级与成环；导入/旧数据环断开、悬空回顶级、超深上提平铺不丢节点；父级筛选/计数含全部子级；删除父级子级上提、本级卡移上级不丢，叶子删除卡片软删；旧单级零变化 | `categories.ts`、`store.ts`、`logic.ts` `categoryCards` | 属性（200 组随机树）+ 单测 + 浏览器 |
| INV-58 | 收藏夹解析：Netscape 格式文件夹层级与书签正确，实体解码，只留 http/https，文件内与库内按网址去重，超 5 级合并平铺不丢链接；导入前预览计数与实际入库一致；文件夹整体删除只删导入副本、根层链接保留 | `bookmarks.ts`、`store.ts` `importBookmarks` | 单测 + 浏览器 |
| INV-59 | 导入导出回环保留 `parentId`/`url`/`kind`/`links`（JSON 与 Markdown 元数据+路径标题）；skill 导入导出同口径不丢，旧数组格式可读 | `transfer.ts`、promptbox-skill 脚本 | 单测 + skill 实测 |
| INV-61 | 浮层内部目标判定认触发器+浮层两容器：浮层挂顶层后点击选项焦点移入浮层不算离开，focusout 不得在 click 前关浮层；菜单内按下不抢焦点（Safari 不聚焦时序覆盖）；点外部/Esc 仍关闭 | `logic.ts` `isPopoverInternalTarget`/`shouldClosePopoverOnFocusOut`、`views.ts`、`ui.ts` `openMenu` | 单测 + 浏览器 |
| INV-60 | 搜索综合分权重固化：标题(100+相等40/前缀20) > 标签60 > 徽标50 > 正文20，频率 log1p*8 封顶40，固定+30，最近 30*exp(-天数/30)；空查询=固定+高频+最近；多关键词 AND/多标签筛选集合不变；链接搜索标题>域名 | `logic.ts` `cardSearchScore`/`rankCards`/`searchLinks` | 单测 |

| INV-EXT-1 | 扩展 Esc 逐级：菜单开必先关菜单；sheet 层退列表（编辑未保存先确认放弃，取消确认停留）；仅顶层关整个面板 | `ext-prefs.ts` `escAction` / `panel.ts` `handleEscape` | 属性（2000 组随机层级反例搜索）+ 单测 |
| INV-EXT-2 | 点击外部关闭不误关：点击路径含入口/面板/菜单任一内部标记必不关；面板开+开关开+纯外部点击必关；不拦截网页自身点击 | `ext-prefs.ts` `shouldCloseOnOutside` / `content.ts` | 属性（2000 组随机点击目标）+ 单测 |
| INV-EXT-3 | 未授权零注入：默认站点被关不注入；自定义站点注入 ⟺ 主机名等于授权域名或其子域名（后缀伪装域名不注入）；移除站点撤销权限并注销动态脚本 | `ext-prefs.ts` `shouldInject`/`isCustomSiteHost` / `site-permissions.ts` | 属性（3000 组随机域名）+ 单测 |
| INV-EXT-4 | 双仓同步一致：独立仓每文件与 SYNC-MANIFEST.json 记录的 sha256 一致，版本与原仓同号；独立仓引用自包含（无 `../../src/` 跨仓引用），可独立 install+build+test | browser-extension 同步脚本 sync-standalone.mjs | 同步后哈希抽查 + 独立仓实测构建/单测 |
| INV-EXT-5 | 设置去重与迁移：同步卡置顶+通用/数据/关于每项只出现一次（导入/导出/点击外部开关唯一，折叠不删功能）；旧设置（语言/隐藏收藏夹/位置）不丢失，新偏好损坏逐项回退、自定义域名归一化去重 | `panel-view.ts` `settingsHtml` / `ext-prefs.ts` `migrateExtPrefs` | 单测 |
| INV-EXT-6 | 入口形态/吸附：图标+文字与仅图标两形态切换即时生效并按新尺寸重算吸附，吸附后入口完整在视口内；单击开关、长按拖动、右键快捷菜单互不误触 | `content.ts` / `entry-position.ts` | 单测 + 真机 |
| INV-EXT-7 | `{{$selection}}` 选区宏自动带页面选中文本、无选区为空串、永不弹窗（不进需填写变量集）；Alt+Shift+P 组合严格匹配 | `logic.ts` 宏 / `ext-prefs.ts` `isToggleShortcut` | 单测 |
| INV-62 | 本地路由注册重试永不放弃（封顶间隔持续重试），卸载必取消 | `host/index.ts` `routeRetryDelay` | 属性（v35） |
| INV-63 | HTTP 404/405（非本插件 code）恒分类为路由未注册，永不误报 SMTP/GitHub | `mail.ts` / `sync.ts` | 回归（v35） |
| INV-64 | 同步通道关闭时状态文案永不显示已同步假成功 | `sync-prefs.ts` `syncStatusText` | 回归（v35） |
| INV-65 | 同步快照只含卡片+语言/分类顺序，Token/站点/邮件设置永不进快照 | `sync.ts` `cleanSharedPrefs` | 回归（v35） |
| INV-66 | 分类删除留墓碑（deletedCategories）并随快照同步，分类合并按 updatedAt/deletedAt LWW；旧快照无 updatedAt 靠 exportedAt 兜底，旧快照不能复活已删分类，删除后更新的改名可合法复活 | `sync.ts` `pickCategoryWinner` / `store.ts` `recordCategoryTombstone` | 单测 + 属性 |
| INV-67 | 置顶/取消置顶、卡片改序、分类改序/置顶都 bump updatedAt（真变化才 bump），双向同步不被同戳字典序吞掉 | `store.ts` `togglePinCard`/`togglePinCategory`/`reorderCards`/`reorderCategories` | 单测 |
| INV-68 | 快照校验拒绝内置分类伪造（builtin 与 id 唯一对应不一致/缺失）、分类环/自环、超 5 级；两份合法快照合并成环时确定性断环且结果合法 | `sync.ts` `CANONICAL_BUILTIN`/`hasCategoryCycleOrTooDeep`/`breakCategoryCycles` | 单测 + 属性 |
| INV-69 | Markdown 导出孤儿卡（分类失效/虚拟全部/收藏夹）归「新导入」不静默丢，已删卡仍不导出，回环可读 | `transfer.ts` `exportMarkdown` | 单测 |
| INV-70 | 快照合并交换律/幂等/吸收：merge(a,b) 与 merge(b,a) 内容哈希一致，merge(m,m)=m，merge(m,b)=m，合并结果恒可通过校验 | `sync.ts` `mergeSyncSnapshots`/`snapshotContentHash` | 属性（300 轮随机） |
| INV-71 | 配对码 5 次输错作废并锁定兑换 60 秒，失败延迟指数递增（100→1600ms），无码乱猜同样计数；DSH 重新生成配对码重置限速 | `host/sync-route.ts` `SYNC_PAIR_MAX_ATTEMPTS` | 单测 |
| INV-72 | loopback 严格校验：仅 localhost/::1/127.0.0.0/8 四段数字，127.evil.com 等前缀绕过与后缀伪装全拒 | `host/http-guard.ts` `isLoopbackIpv4` / `sync-client.ts` `isLoopbackHostname` | 单测 |
| INV-73 | 本地同步无变更轮近零流量：先发内容哈希探活，unchanged 不传全量；仅 host 变了直接下发；旧 host 回 BAD_SNAPSHOT 自动回退全量协议 | `sync-client.ts` `postSnapshotRound` / `host/sync-route.ts` `probeOutcome` | 单测（字节计数） |
| INV-74 | 双端基于同一共同祖先（baseHash）同改一张卡，败版另存冲突版（conflictOf 标记、UI 橙点、不弹窗），确定性 id 重复合并不增殖；顺序编辑不另存 | `sync.ts` `isConcurrentConflict`/`conflictCopyOf` | 单测 + 属性 |
| INV-75 | 未来时间戳钳制到 now+5 分钟；卡/分类墓碑超 90 天清理进紧凑账本（tombstoneLedger），旧设备回来不复活 | `sync.ts` `clampTimestamp` / `store.ts` `recordTombstoneLedger` | 单测 |
| INV-76 | unpair 吊销：DSH 路由与扩展自助解除都使 host 侧 token 立即失效；token 180 天过期报 TOKEN_EXPIRED；旧版无期限 token 迁移补期限不立即失效 | `host/sync-route.ts` unpair/`tokenAuthState` | 单测 |
| INV-77 | 内联唤起：触发词（默认 //，可配置）仅在行首/空白后触发，词内 // 与 URL 不触发；方向键环形选、回车只替换触发段、Esc 关 picker 草稿原样保留；七站点同适配口径、设置可关 | `prompt-features.ts` `detectInlineTrigger`/`applyInlineInsert` / ext `content.ts` | 单测 + 属性 + 真机待验 |
| INV-78 | {cursor} 第一个决定填入后光标落点、其余移除；{{变量!}} 必填空填拦截（有默认/单选不拦、manualVars=false 仍拦），普通变量可留空，两边一致 | `prompt-features.ts` `extractCursor`/`missingRequiredVariables` / `template-vars.ts` | 单测 + 真机待验 |
| INV-79 | {{$selection}} DSH 与扩展同口径：传当前选区填充、无选区为空串、永不弹窗 | `app.ts` insertText / ext `panel.ts` | 单测 + 真机待验 |
| INV-80 | Profile 前缀默认关、开时幂等加一次且落点平移；秘密注释填入/复制剥离；重复卡检测默认关、开时保存提示疑似重复不静默拦截 | `prompt-features.ts` `finalizeInsertText`/`findDuplicateCards` | 单测 |
| INV-81 | 扩展列表防抖 120ms、windowLimit 窗口化（滚动/键盘扩窗）、图标 sprite 减 DOM；1000 卡单键渲染 <16ms 级 | ext `panel.ts`/`panel-view.ts` `cardListHtml` | bench 实测 + 单测 |
| INV-82 | mail-route 假 SMTP 注入覆盖发送/验证/配置/健康/超时/分类，行覆盖 >80%，不触真实 SMTP、不回授权码 | `host/mail-route.ts` `MailRouteDeps` | 单测（覆盖率实测） |
| INV-83 | i18n 单一数据源：panel.json 中英同文件键对齐、shared.json 共用文案改一处两边生效、presets.en.json 由 gen-i18n 从 presets.ts 生成不漂移 | `src/i18n/*.json` / `scripts/gen-i18n.mjs` | 单测 |
| INV-84 | 扩展键盘选卡（↑↓/Enter）、? 帮助、编辑/预览字数 Token 与 DSH 对齐 | ext `panel.ts`/`panel-view.ts` `helpHtml` | 单测 + 真机待验 |

## 二、历史缺陷 → 不变量映射（72 条）

| # | 缺陷（来源） | 映射不变量 | 检查方式 |
| --- | --- | --- | --- |
| 1 | 预置「有更新」每次启动误报，dismiss 后复活（2.0.0） | INV-22 | 单测 |
| 2 | Markdown 导出过滤快捷区，收藏副本丢失（2.0.0） | INV-04 | 属性 + 回归 |
| 3 | 覆盖导入清空 35 张预置卡（2.0.0） | INV-23 | 单测 |
| 4 | `removeCategory` 可删预置分类，升级后复活（2.0.0） | INV-08 | 属性 |
| 5 | 缺失 `tags` 的旧数据导致搜索抛错（2.0.0） | INV-03 | 属性 + 回归 |
| 6 | `revision` 先自增后写盘，多标签冲突误判（2.0.0） | INV-21 | 属性 |
| 7 | 备份提醒注释承诺降频，实现只有 30 天阈值（2.0.0） | INV-24 | 单测 |
| 8 | `bootstrap` 从 `package.json` 取版本（浏览器不可用）（2.0.0） | INV-25 | 单测 |
| 9 | 文档指向不存在/大小写错误的文件（2.0.0） | INV-27 | verify |
| 10 | 清单字段错误、`main` 指向 `.ts`、缺 `exports` 导致装不上（2.0.0） | INV-26 | verify |
| 11 | client 产物缺 `__ModuleLoader__.load` 包裹（2.0.0） | INV-26 | verify |
| 12 | 包名 / 存储键 / 模块 id 三套命名并存（2.0.0） | INV-26 | verify |
| 13 | 无 CI workflow 却挂徽章、`engines` 不合规（2.0.0） | INV-27 | verify |
| 14 | 左侧导航点击无响应（2.2.0/2.3.0） | — | 浏览器实测（事件委托在稳定节点） |
| 15 | 长文折叠阈值失效（2.2.0） | — | 浏览器实测 |
| 16 | 出现两个「全部」导航（2.3.0） | INV-16 | 属性 |
| 17 | 拖拽后紧接的 click 误触「填入」（2.3.1） | — | 浏览器实测（400ms 抑制窗口） |
| 18 | 拖到虚拟「全部」Tab 导致无效分类（2.3.1） | — | 浏览器实测 |
| 19 | 快捷条与面板重叠、Esc 不关（2.3.1） | — | 浏览器实测 |
| 20 | 长按未拖动导致卡片后续不可点（2.4.0） | — | 浏览器实测 |
| 21 | 悬浮预览越出面板（2.4.0） | INV-12 | 属性 + 浏览器 |
| 22 | 预置/新增分类可右键删除而内置不可（2.4.0） | INV-08 | 属性 + 浏览器 |
| 23 | 右键菜单超出软件边框点不到（2.7.0） | INV-12 | 属性 + 浏览器 |
| 24 | 图钉选中未变实心、按钮带底色（2.7.0） | — | 浏览器实测 |
| 25 | 帮助弹窗缺项目地址 / 反馈邮箱 / 手动更新（2.7.0） | — | i18n 键对齐 + 浏览器 |
| 26 | 鼠标悬浮反馈不及时（2.7.0） | — | 代码常量 90/140ms（≤150ms）+ 浏览器 |
| 27 | 搜索框为空时 `?` 不出帮助（2.7.0） | — | 浏览器实测 |

| 28 | 悬浮预览遮挡右上角按钮（2.8.0） | INV-29 | 属性 + 浏览器 |
| 29 | 编辑弹窗无 X、无脏检查（2.8.0） | INV-30 | 单测 + 浏览器 |
| 30 | 未全选时无法替换/追加（2.8.0） | INV-31 | 单测 + 浏览器 |
| 31 | 变量占位符无填充入口（2.8.0） | INV-32 | 属性 |
| 32 | 标签只能单选筛选（2.8.0） | INV-33 | 单测 |
| 33 | 邮件备份无自动频率（2.8.0） | INV-34 | 单测 |
| 34 | 邮件失败只有笼统提示（2.8.0） | INV-35 | 单测 |
| 35 | 新增分类双加号（2.8.0） | — | i18n + 浏览器 |
| 36 | 选区替换真机仍失败、execCommand 静默失效（2.9.0） | INV-36 | 属性 + 单测 + 浏览器 |
| 37 | 变量弹窗无法按卡关闭（2.9.0） | INV-37 | 单测 |
| 38 | 已存卡【】占位符与变量系统不一致（2.9.0） | INV-38 | 属性 |
| 39 | 变量每次重填（2.9.0） | INV-39 | 单测 |
| 40 | 邮件路由不可达只报笼统重启提示（2.9.0） | INV-40 | 单测 + 真机 |
| 41 | 端口/SSL 需手动对开关（2.9.0） | INV-41 | 浏览器 |
| 42 | 空正文点 AI 格式报错「整理失败」（3.0.0） | INV-42 | 单测 + 浏览器 |
| 43 | 替换填入失败只提示手动复制、列表有内容编辑页正文为空（3.0.0） | INV-36/45 | 属性 + 单测 + 浏览器 |
| 44 | 快捷区未按固定+频率排序（3.0.0） | INV-44 | 属性 |
| 45 | 悬浮预览遮挡且不可编辑（3.0.0 改预览浏览） | INV-29/43 | 单测 + 浏览器 |
| 46 | 邮件通道正常却红字、发送结果不明确（3.0.0） | INV-46 | 单测 + 真机 |
| 47 | 备份查看需二次点选、迁移入口冗余（3.0.0） | INV-38 | 浏览器 |
| 48 | 预置升级自动同步不符合预期（3.0.0 改仅首装） | INV-22 | 单测 |
| 49 | 线性灯泡 logo 不够直观（3.0.0 改 💡） | — | 浏览器 |
| 50 | 自动邮件失败+红字「通道正常」反复出现、手动发送无反馈（3.1.0） | INV-47/48/53 | 单测 + 属性 + 真机 |
| 51 | 填入实际成功却提示失败已复制（3.1.0） | INV-49 | 单测 + 属性 + 真机 |
| 52 | 备份查看冗杂、右上角按钮多（3.1.0） | INV-50 | 浏览器 |
| 53 | 切 English 后预置卡/分类/日期仍中文（3.1.0） | INV-51 | 单测 + 浏览器 |
| 54 | 变量无默认值/单选/系统宏/填写预览（3.1.0） | INV-52 | 单测 + 属性 + 浏览器 |
| 56 | 「全部标签」下拉点击无选项（标签菜单 z-index 30 被面板遮罩盖住） | INV-55 | 单测 + 浏览器 |
| 57 | 全部标签下拉点开后无法选择（3.2.0 真机：菜单挂顶层后触发器 focusout 误判离开、click 前关菜单） | INV-61 | 单测 + 浏览器 |
| 55 | 探活 ok 但发送/验证全报通道不可达，诊断无 POST 记录（3.1.0 真机：异常卡片让导出在 fetch 前抛 TypeError 并被误分类） | INV-54 | 单测 + 属性 + 真机 |

| 58 | 扩展源码包 manifest 声明缺失图标、选 dist 加载被拒（3.3.1） | INV-26/EXT-4 | 单测 + validate |
| 59 | 扩展面板直连 DSH 被 Origin 校验拒、一律误报 UNREACHABLE（3.5.1） | INV-63 | 单测（background 中转）+ 真机 |
| 60 | 本地路由注册重试过短、宿主晚就绪永久 404/405 并误报 SMTP/GitHub（3.5.0） | INV-62/63 | 属性 + 回归 |
| 61 | 同步通道关闭仍显示已同步假成功（3.5.0） | INV-64 | 回归 |
| 62 | 分类删除同步后被旧快照复活（v3.6 审计反例） | INV-66 | 单测 + 属性 |
| 63 | 取消置顶/改排序同步不过去（同戳字典序吞掉） | INV-67 | 单测 |
| 64 | 配对码无限速、可无限猜（v3.6 审计） | INV-71 | 单测 |
| 65 | loopback 前缀校验可被伪装域名绕过（v3.6 审计） | INV-72 | 单测 |
| 66 | Markdown 导出孤儿卡静默丢（v3.6 审计反例） | INV-69 | 单测 |
| 67 | 同步快照可伪造内置分类/构造分类环（v3.6 审计反例） | INV-68 | 单测 + 属性 |
| 68 | DSH 侧 `{{$selection}}` 恒空、与扩展不一致（v3.6 审计） | INV-79 | 单测 + 真机 |
| 69 | 扩展列表搜索无防抖、全量渲染卡顿（v3.6 审计） | INV-81 | bench + 单测 |
| 70 | 双端同改一张卡冲突静默分叉（v3.6 审计） | INV-74 | 单测 + 属性 |
| 71 | 设置一级约 39 行太复杂（3.5.1） | INV-50 | 单测 + 浏览器 |
| 72 | 扩展换目录更新后数据看似丢失（文档缺更新步骤） | — | 文档（扩展 README 更新节） |

**覆盖率**：

- 有明确不变量/检查项的缺陷：**71/72（99%）**（#72 为文档项，无代码不变量）。
- 其中自动化断言覆盖：**57/72（79%）**；数据与逻辑类缺陷自动化覆盖 100%。
- 其余为 DOM 交互/视觉缺陷：Node 环境无 DOM，无法做属性测试，改为浏览器实测（3.0 新增项待真机确认）。
- 未用形式化证明，因此统计只声称「检查覆盖」，不声称「性质已证明」。

## 三、本轮反例搜索记录

固定种子下，属性测试先后找到 3 个真实缺陷（均已修复并固化为回归锚点）：

1. **合并导入翻倍**：`importCards` 丢弃来源 `id` 重新生成，导致「按 id 去重」永不命中，
   同一份备份连导两次会翻倍。修复：来源 id 不与现有卡冲突时保留。
2. **正文末尾 `】` 丢字**：解析用括号深度计数判断正文结尾，遇到平衡的 `【】` 会把正文自己的
   `】` 当成定界符剥掉（如正文 `【文】` 回读为 `【文`）。修复：只在「下一行为空」时判定结尾，
   并用最后一个 `】` 剥离。
3. **多行正文被截断**：正文首行含 `】`，或正文含空行/行首 `#`/`**` 时，纯文本格式与卡片结构
   无法区分，回读会丢后续内容。修复：此类卡片把正文一并写入元数据（`promptbox:card` 的 `prompt`），
   并追加 `<!-- promptbox:end -->` 结束标记，解析以元数据为准；常规正文不重复写，备份体积不翻倍。

## 四、已知限制（仍存在，已记录不隐藏）

- 手写（无元数据注释）的 Markdown：`**输入**：【正文】` 之后若紧跟非标题正文行，会被并入正文；
  这是宽松解析的取舍，保证不丢内容优先。
- 正文中若真的出现 `<!-- promptbox:end -->` 字面量，会被当作结束标记（概率极低）。
- 手动排序的 `order` 只在相邻差值 < 1 时全量重排；大量拖拽后顺序仍正确，但数值可能不再整百。

## 五、浏览器验收清单（更新至 v3.6.0；未勾选口径以真机回报为准）

1. 右键菜单/标签下拉在面板与窗口内可见、可点（曾越出软件边框）。
2. 图钉、收藏图标选中为实心且无底色；悬浮/聚焦反馈 ≤150ms。
3. 帮助弹窗含项目地址、反馈入口、可复制的更新命令。
4. 搜索框为空按 `?` 打开帮助；焦点在输入框时不误触。
5. 快捷区与面板不重叠、Esc 逐层退出。
6. （3.0）悬停卡片不再弹悬浮预览；点右上角「预览」（收藏左侧）开浏览界面。
7. （2.8）编辑弹窗：右上角 X；无修改直接关；有修改弹保存/不保存/取消关闭。
8. （2.8）输入框已有内容且未全选：替换与追加（真末尾+换行）都正确，Ctrl+Z 可撤销。
9. （2.8）分类/服务商/频率下拉均为苹果菜单（蓝勾选中），开关为苹果 toggle；多标签可多选 AND 筛选。
10. （2.8）邮件：错授权码提示认证失败；验证连接通过；自动备份频率到期打开面板补发。
11. 选中输入框一段文字→开面板→选卡片替换，只换选区；无选区全量替换；降级时有提示且内容正确。
12. 填写变量/新建/编辑三处「？」说明可开、内容一致、不越界。
13. 编辑页变量手动填写是/否生效；字数/Token 估算实时更新。
14. （3.0）备份查看单击直达，无【】迁移菜单项。
15. 邮件弹窗探活状态分类显示；复制诊断含 category 且无授权码；端口改 587/465 时 SSL 自动联动。
16. （3.0）💡 logo 在入口/面板标题/icon 深浅色可辨。
17. （3.0）新建/编辑空正文点 AI 格式直接填骨架；非空整理如常。
18. （3.0）预览改正文：红点+三选一出现，本次有效不改库、覆盖保存改库、另存填属性后填入；Esc 关闭、Ctrl+S 覆盖保存；追加/替换不弹变量填写、原文占位填入；上次追加/替换被记住并高亮。
19. （3.0）快捷区固定在前、其余按源卡频率降序；收藏副本正文为空时编辑/预览/填入均为源卡正文。
20. （3.0）邮件探活正常绿字且可手动发送；发送成功绿字保留弹窗、失败红字+SMTP 分类；探活失败红字分类。
21. （3.0）旧用户升级后预置卡/分类零变化、无有更新徽标；全新安装有 35 张/8 分类。
22. （3.1）右上角只有设置+关闭；设置里语言/数据/关于三分组，导入、导出 MD/JSON、备份查看、备份并更新、邮件备份、帮助全可达。
23. （3.1）备份查看一屏：状态行（最近备份/份数）+快照行（日期+导出菜单、删除次级图标）+底部立即备份，无备份并更新按钮。
24. （3.1）设置切 English：面板、预置卡标题/正文/徽标、分类、邮件弹窗、日期全英文（自定义卡除外）；切回中文完整；重启后语言保持。
25. （3.1）邮件弹窗状态只有一处：打开探活、发送中、成功绿保留弹窗、失败红+真实原因，复制诊断含 sendAttempts 且无授权码、邮箱打码。
26. （3.1）断开/停掉宿主邮件路由后手动发送：红字为路径不可达或超时，绝不出现红字「通道正常」；SMTP 错授权码为认证失败。
27. （3.1）自动邮件备份失败后当天反复开面板不再提示、不再重试；次日再试；手动发送成功后失败状态清除。
28. （3.1）填入带 Markdown 的卡片到富文本输入框：成功只报成功、不复制；真失败才提示已复制。追加/替换/选区替换语义不变。
29. （3.1）变量：默认值预填、单选下拉、{{$date}}/{{$time}} 不弹窗自动填、填写时实时预览全文；预览界面追加/替换仍填原文占位（宏不替换）。
30. （3.1 修复）含异常卡片的库：验证连接可正常走 SMTP 校验（不生成备份）；手动发送不再误报通道不可达，成功收到 md+json 附件或红字「备份内容生成失败」；复制诊断含 sendAttempts.stage。
31. （v3.2）全部标签下拉选项可见可选；分类/语言/自动备份频率/变量单选下拉在面板边缘不被遮挡/裁剪，空间不足向上展开。
32. （v3.2）设置图标为齿轮；卡片预览为灰眼睛图标、悬停加深、点击开预览。
33. （v3.2）分类栏「图像提示词」在预置分类之后，点击新窗口打开且面板筛选不变；挂链接分类点击跳转、普通分类仍筛选。
34. （v3.2）建 5 级分类成功、第 6 级拦截；展开/收起、父级筛选含子级、删除父级子级与卡片处置正确；旧库升级分类零丢失。
35. （v3.2）导入浏览器收藏夹 HTML：预览计数正确，底部收藏夹区层级/计数/展开正确，点书签新窗口面板不关，搜索链接带 🔗，右键复制/改名/删除、文件夹整体删除、根收起与设置隐藏可用。
36. （v3.2）搜索结果顺序符合综合分（标题命中在前、高频/最近靠前），空查询推荐合理。
37. （v3.2.1）全部标签下拉：点分组展开、点标签单选/多选 AND、再点取消、全部标签清除、点外部与 Esc 关闭，已选对勾与触发器文案同步。

38. （v3.3）自定义站点全链路：添加域名授权后入口出现、移除后撤销消失；默认 7 站点逐个开关刷新生效。
39. （v3.3）入口右键快捷菜单、点击面板外关闭后重开全状态恢复、Esc 逐级（菜单→sheet→面板，编辑未保存先确认）。
40. （v3.3）扩展邮件发送导出：下载 MD+JSON 并唤起系统邮件客户端预填摘要，手动附文件可发。
41. （v3.4/3.5）网页面板配对与立即同步：DSH 生成配对码、扩展填码配对成功；两边改卡互相同步，删卡/删分类不复活。
42. （v3.5）DSH 关闭/配对码输错时报错文案按真实原因区分；复制同步诊断可粘贴且不含令牌/配对码。
43. （v3.5）设置搜索命中折叠项自动展开高亮；同步卡置顶、一级行数精简，功能无丢失。
44. （v3.5）卡片与分类长按拖动手感：DSH 固定卡拖序/非固定拖入分类；扩展主列表拖序、搜索/筛选视图拖入分类。
45. （v3.5）邮件真实发送收到附件；GitHub 私有备份真实推送产生 commit 且可恢复。
46. （v3.6）七站点输入框行首打 `//` 唤起选卡、方向键+回车填入、Esc 草稿保留；URL/词内 `//` 不误触发；设置可改触发词/关闭。
47. （v3.6）`{cursor}` 填入后光标落点正确；`{{变量!}}` 空填被拦截；`{{$selection}}` 两边带选区一致。
48. （v3.6）双端同时改同一张卡后同步：胜版生效、败版以冲突版橙点出现且不弹窗。
49. （v3.6）配对码连续输错被锁定作废、重新生成可恢复；解除配对后旧令牌立即失效。
50. （v3.6）扩展键盘 ↑↓/Enter 选卡、`?` 帮助、编辑/预览字数显示与 DSH 一致。
51. （v3.6）扩展覆盖原目录更新+重新加载后卡片/配对/设置完整；DSH 按带标签规格更新并完全重启后版本为 v3.6.0。
52. （v3.6）大库（千卡级）扩展搜索输入不卡顿、滚动窗口化加载正常。
