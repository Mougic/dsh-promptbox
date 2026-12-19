# PromptBox（提示词盒子）· dsh-promptbox

[English](README.md)

[![CI](https://github.com/Mougic/dsh-promptbox/actions/workflows/ci.yml/badge.svg)](https://github.com/Mougic/dsh-promptbox/actions/workflows/ci.yml)
![License](https://img.shields.io/badge/license-MIT-blue)
![Node](https://img.shields.io/badge/node-%5E22.19%20%7C%7C%20%3E%3D24-green)

面向 [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) Web 客户端的提示词库插件。

在对话输入框旁一键调出提示词库：按分类浏览、搜索、收藏、单击填入；任意一条 AI 回复可「另存为提示词」；支持 Markdown / JSON 导入导出与本地备份。全部数据存在浏览器 localStorage，不上传任何服务器。

![PromptBox 面板](docs/images/panel.svg)

## 安装

```bash
# Git（产物已预构建，无需任何构建授权）
dsh plugin --profile web add dsh-promptbox@github:Mougic/dsh-promptbox#v3.6.0

# 本地目录（开发调试）
dsh plugin --profile web add link:/absolute/path/to/dsh-promptbox

# 安装后确认行已进入配置树
dsh --profile web --dump-config | grep dsh-promptbox
```

重启 DSH 后，输入框「AI 控制电脑」按钮右侧会出现「提示词」入口；该按钮不存在时自动降级为输入框右上角浮层。

> 从 Git 安装时请带上 tag 或 commit：`pnpm` 对 git 依赖默认不执行构建脚本，本仓库已提交 `lib/` 产物，因此安装过程不需要任何授权；但如果指向分支 HEAD，后续提交可能改变你实际运行的代码。
>
> **更新时不要用裸 Git 仓库 URL 重装**（如只填 `https://github.com/Mougic/dsh-promptbox.git`）：已装过同一 URL 时依赖规格没有变化，DSH 安装器会报「无法从依赖变更中确定安装了哪一个包」。更新必须用带版本标签的规格 `dsh-promptbox@github:Mougic/dsh-promptbox#vX.Y.Z`（标签变化才产生依赖变更）；或先卸载旧版再用裸 URL 安装。

## 安全更新

1. 打开 PromptBox，进入「设置 → 数据 → 备份并更新」。
2. 输入目标版本标签（例如 `v3.6.0`），点击「备份并继续」。
3. 插件先保存 Markdown + JSON 本地快照，并自动发起两份文件下载；如有浏览器询问，请允许多文件下载。备份失败时流程停止，不显示更新命令。
4. 确认两份文件已下载后，复制界面显示的 DSH 命令到终端依次执行，然后完全重启 DSH。

> DSH 的 `dsh plugin` 命令直接转发给 `pnpm`，没有插件更新前钩子。因此只有从上述入口开始的流程受“先备份、后更新”约束；直接执行 CLI 或使用宿主其他更新入口不会被网页插件拦截。

## 功能

- **分类面板**：⚡ 快捷区 / 全部 / 8 个预置分类 / 新导入 / 最近删除
- **多级分类与链接**：分类最多 5 级（缩进展开/收起，父级筛选含子级卡片）；任意级分类可挂 http/https 链接，点击新窗口跳转；分类栏含「图像提示词」外链
- **浏览器收藏夹**：设置 → 数据 → 导入浏览器收藏夹（Chrome/Edge/Firefox HTML），文件夹转多级分类、书签转链接项，分类栏底部收藏夹区浏览，搜索标题/域名与卡片同出（🔗 标记），按网址去重
- **搜索与筛选**：多关键词 AND、大小写不敏感、多标签组合筛选（AND）；结果按综合分排序（标题>标签>正文匹配度 + 使用频率 + 固定 + 最近使用），空查询推荐高频与最近
- **一键填入**：单击卡片写入输入框；含 `{{变量}}` 的提示词先弹窗填充；输入框已有内容时询问「替换 / 追加到末尾」，手动选区只换选区、无选区全量替换，写入失败自动复制正文兜底并提示粘贴
- **预览浏览**：卡片右上角「预览」按钮打开浏览界面，标题与 tag 在顶部、正文可编辑；修改后可选本次有效 / 覆盖保存 / 另存为新卡，底部取消 / 追加 / 替换，全程不弹变量填写、直接填入原文占位
- **收藏与快捷**：星标复制到快捷区，取消收藏只删副本；快捷区固定卡（按源卡）在前、其余按源卡使用频率降序
- **另存为提示词**：AI 回复的操作行内多一枚按钮，一键把回复存成提示词
- **编辑与整理**：新建 / 编辑 / 复制 / 移动分类 / 软删与恢复 / 彻底删除
- **导入导出**：Markdown（带元数据注释，可回环）与 JSON，合并或覆盖两种导入方式
- **AI 提示词格式**：调用宿主已配置的模型把内容整理成标准提示词模板（角色 / 背景 / 目标 / 输入 / 约束 / 输出格式 / 验收标准）；正文为空时直接填入标准模板骨架、不走 AI；宿主不提供模型通道时套用本地模板
- **月度备份快照**：每月首次打开时自动在本地保存 Markdown + JSON 快照，「设置 → 数据 → 备份查看」可回看与导出
- **安全更新**：「设置 → 数据 → 备份并更新」先保存快照并导出 Markdown + JSON，成功后才显示更新命令
- **发送邮箱**：导出菜单可把 Markdown + JSON 备份作为附件，经本机 SMTP 发送到指定邮箱；内置 QQ / 163 / 126 / Gmail / Outlook 预设，可先验证连接，勾选「记住」后授权码由宿主保存到 `~/.dsh/promptbox-mail.json`（0600），不写入浏览器存储与导出文件；发送失败先看分层[邮件排查文档](docs/mail-troubleshooting.md)，不要反复试邮箱配置
- **设置**：同步卡置顶 + 通用 / 数据 / 关于（站点、备份快照、高级折叠，搜索命中自动展开）；设置只同步语言与分类顺序，见下「卡片同步」
- **内联唤起与变量**：输入框行首/空白后打 `//`（可配置、可关）直接选卡填入；`{cursor}` 定填入后光标落点，`{{变量!}}` 必填拦截，`{{$selection}}` 在 DSH 与扩展同口径带当前选区
- **变量新语法**：`{{变量=默认}}` 预填、`{{变量=[选项1|选项2]}}` 单选下拉、`{{$date}}` / `{{$time}}` 系统宏自动填，填写弹窗实时预览全文
- **快捷键帮助**：设置里使用说明或按 `?` 查看全部按键
- **新版本提示**：面板头部按 GitHub 最新 release 提示可更新版本（每 6 小时最多检查一次，离线静默）
- **备份可迁移配色**：Markdown / JSON 备份会带上徽标颜色，导入后自动恢复
- **快捷区空状态**：没有快捷卡片时给出说明，点击进入面板收藏
- **预置仅首装**：全新安装注入 35 张预置卡（8 分类，中英同步）；旧用户升级不新增、不更新、不显示有更新徽标，现有卡片与分类原样保留
- **自动邮件备份**：可设每天 / 每周 / 每月，到期时打开插件自动发送，失败当天只提示一次、次日再试，手动成功清除失败状态
- **中英双语**：面板文案与预置标题/正文跟随语言，用户自定义内容不翻译

## 目录结构

```
lib/                    # 构建产物（已提交，DSH 直接加载）
  index.js              # host 半体：注册 /promptbox/api/polish、/promptbox/mail、/promptbox/mail-config 路由
  client.js             # client 半体：window.__ModuleLoader__.load 包裹
cordis.patch.yml        # 组合包补丁层（id 与包名一致）
src/
  core/                 # 环境无关：store、迁移、预置、导入导出、偏好、润色纯逻辑
  host/                 # Node 半体：润色路由、请求校验、模型通道探测
  client/               # 浏览器半体：入口挂载、面板、编辑弹窗、DOM 适配
  i18n/                 # zh.json / en.json / presets.en.json
  tests/                # 单测 + 属性测试 + 性能基准
scripts/
  build.mjs             # esbuild 产出 lib/（改源码后必须重跑并提交）
  verify-plugin.mjs     # 打包合规自检（CI 使用）
docs/
  capability-matrix.md  # 宿主对接方式与降级路径
  open-questions.md     # 仍需真机确认的点
```

## 开发

```bash
npm install          # 仅开发需要（esbuild / typescript）
npm run build        # 产出 lib/ —— 改完源码必须执行并一起提交
npm run typecheck    # tsc 双配置：host/核心 与 client 分开
npm test             # node --test（零依赖运行）
npm run verify       # manifest / patch / 产物 / id 一致性自检
npm run pack         # npm pack --dry-run
```

约定：

- `package.json.name`、`cordis.patch.yml` 的 `id`/`name`、`lib/client.js` 里的
  `__ModuleLoader__.load({ id })` 三处必须完全一致，`npm run verify` 会校验。
- 不要手改 `lib/`，它由 `scripts/build.mjs` 生成。
- 宿主的 DOM 差异只改 `src/client/dom.ts`，业务层不直接查选择器。

## Skill 版

[`promptbox-skill/`](promptbox-skill/README.md) 是 Muse skill 版：35 张预置卡 + 自定义卡 + 变量填充 + 导入导出，任何对话里都能调用；与插件数据靠导入导出手动互通，不自动同步。

## 浏览器扩展版

[`browser-extension/`](browser-extension/README.md) 是 Chrome / Edge / Firefox 扩展版（Manifest V3），
在 ChatGPT、Claude、Gemini、DeepSeek、豆包、Kimi、通义等 AI 对话页一键填入提示词，
也可自定义任意站点启用（可选权限、用户主动授权）。扩展同时独立开源在
[Mougic/promptbox-browser](https://github.com/Mougic/promptbox-browser)（MIT），
与本仓同版本号同步发布：本仓 `browser-extension/` 为开发源，发版时由同步脚本镜像到独立仓。

## 卡片同步

DSH 插件与浏览器扩展之间自动同步**卡片内容**（提示词正文、标题、分类/标签、收藏、置顶/排序、变量定义），
**设置只同步语言和分类顺序两项**；站点开关、入口位置、邮件配置、快捷键、排序偏好、最近使用各管各的、永不同步。
删除卡片与分类都留墓碑不复活；双端同时改同一张卡，败版另存冲突版（橙点提示、不弹窗）。
**数据在你自己手里，同步不用我的服务器。**

- **本地直连（为主）**：DSH 插件在本机 `127.0.0.1` 提供同步接口。DSH 设置 → 卡片同步 → 生成扩展配对码，
  在扩展设置 → 卡片同步填入配对码完成连接（配对令牌只存本机，防其他网页乱连）。
  之后两边改卡自动对账（DSH 每分钟、扩展打开面板时）；DSH 未开时扩展用本地缓存，恢复后自动合并。
  冲突按卡片更新时间谁新听谁，删除留墓碑标记不会复活。
- **GitHub 私有备份（为备，默认关）**：在设置里主动开启并填你的私有仓库与 Token 后，
  卡片同步到该仓库的 `cards.json`，每次同步一个 commit，可回滚。Token 只存本机，
  绝不进入同步数据；建议只授权这一个仓库。换电脑时靠它恢复。
- 同步状态在设置里可见：🟢 已同步 / 🟡 待同步 / 🔴 失败（附分阶段原因）。配对码多次输错会锁定作废；可解除配对立即吊销令牌。

## 隐私

本地优先：卡片只存浏览器/扩展本地存储。网络请求只发生在你主动开启的功能里——与本机 DSH 的本地同步、
同步到你自己私有仓的 GitHub 备份（默认关）、发到你自己邮箱的 SMTP 备份、查 GitHub Releases 的更新提示。
无遥测、无远程代码、无账号。Token 与邮箱授权码只存本机，永不进入同步数据、导出文件与诊断文本。
安全报告与「什么不能贴进 Issue」见 [SECURITY.md](SECURITY.md)。

## 变更记录与参与

- [CHANGELOG.md](CHANGELOG.md) — 每版变更（同步贴入 GitHub Release 正文）
- [CONTRIBUTING.md](CONTRIBUTING.md) · [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) · [SECURITY.md](SECURITY.md)
- 维护者发版：[docs/release-process.md](docs/release-process.md)（标签 + Release + 扩展双 zip）

## 已知限制

1. 入口与「另存为」按钮靠 DOM 定位（多级候选 + 幂等标记），DSH 大改版布局时需要调整 `src/client/dom.ts`。
2. AI 提示词格式依赖宿主 `webServer` 与 `llm` 服务；缺少任一服务时按钮降级为本地模板，不报错。
3. 触屏手势、axe-core 自动回归、Safari 导出兜底尚未实现。

## License

[MIT](LICENSE)
