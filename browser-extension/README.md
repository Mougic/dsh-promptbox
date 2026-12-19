# PromptBox 浏览器扩展

[English](README.en.md)

PromptBox（提示词盒子）的浏览器扩展版：Manifest V3，支持 Chrome / Edge / Firefox，MIT 开源。
独立仓：[Mougic/promptbox-browser](https://github.com/Mougic/promptbox-browser)（与原仓
[Mougic/dsh-promptbox](https://github.com/Mougic/dsh-promptbox) 同版本号同步；原仓
`browser-extension/` 为开发源，发版时同步脚本镜像到独立仓，问题反馈两仓均可）。
在 AI 对话页注入可拖动的「💡 提示词」入口（图标+文字 / 仅图标可切换；拖动任意放置、松手靠边吸附、
位置全局记住；单击开关面板、长按拖动、右键入口出快捷菜单：快捷区直填/新增/设置/形态切换），
点击打开面板（分类多级/链接 / 收藏夹 / 搜索推荐排序 / 多标签筛选 / 收藏快捷区 / 预览三选一 /
变量填充 / 批量 / 最近删除 / 设置（同步卡置顶+通用/数据/关于，站点/快照/高级折叠）/ 备份快照），单击卡片一键填入（有变量进变量界面、
无变量直接填入；追加在变量/预览底部）。点击面板外空白自动关闭且全状态保持，Esc 逐级退出，
Alt+Shift+P 唤起/关闭。卡片/分类/链接右键或长按出功能菜单；页面选中文本右键「存为提示词卡片」。
与 DSH 插件自动同步卡片内容及语言、分类顺序（本地直连 + 可选 GitHub 私有备份，其余设置各管各的）；输入框打 `//` 可内联唤起选卡；与 promptbox-skill 靠导入导出互通。

## 手动加载（当前分发方式）

先构建（仓库根已 `npm install` 时可直接构建，esbuild 自动复用根目录依赖）：

```bash
cd browser-extension
npm run build:ext     # 生成 dist/（Chrome/Edge）与 dist-firefox/（Firefox）
npm run validate      # manifest 合法性 + 权限最小化校验
npm test              # 单测 + 模拟 DOM 页实测
npm run package       # 可选：打 zip（本地分发，zip 不进仓库）
```

两种装法二选一：**① GitHub 源码包**：下载解压后直接选 `browser-extension/dist/` 加载即可，不用构建（仓库 manifest 不声明图标文件，工具栏为浏览器默认图标，功能不受影响）；**② 打包 zip**：解压后选解压根目录加载，带完整图标。图标 PNG 是二进制不进仓库，由构建生成、打包时注入 zip。

### Chrome / Edge

1. 打开 `chrome://extensions`（Edge 为 `edge://extensions`）。
2. 打开右上角「开发者模式」。
3. 点「加载已解压的扩展程序」，选择本目录下的 `dist/` 文件夹。
4. 打开任一支持站点（如 ChatGPT），页面上出现「💡 提示词」入口（默认右下角，可拖动靠边吸附）；
   工具栏图标点开是弹窗版面板（主操作为复制）。

### Firefox

1. 打开 `about:debugging#/runtime/this-firefox`。
2. 点「临时载入附加组件」，选择 `dist-firefox/manifest.json`。
3. 注意：临时载入的扩展在 Firefox 重启后失效，需重新载入；
   正式分发需经 Mozilla 签名（AMO），本版未上架。

## 更新扩展（重要：勿删、勿换目录）

手动加载的扩展靠**目录路径**认身份：删掉旧目录、或把新版解压到另一个目录再加载，
浏览器会把它当成一个**新扩展**，旧数据（卡片、配对、设置）看起来像全丢了（其实还在旧扩展名下）。

正确更新步骤：

1. 先在旧版里导出一份 JSON 备份（设置 → 数据 → 导出），以防万一。
2. 下载新版 zip，**解压覆盖到原来那个目录**（同路径覆盖，不要新建目录、不要先卸载/移除扩展）。
3. 打开 `chrome://extensions`（Edge 为 `edge://extensions`），找到 PromptBox，点「重新加载」按钮。
4. 刷新已打开的 AI 对话页，确认入口出现、卡片与同步状态都在。
5. Firefox 临时载入同理覆盖原目录后重新载入；重启失效是临时载入的固有限制。

如果已经换目录导致数据看似丢失：不要删旧目录，把旧扩展重新加载回来导出 JSON，
再导入新扩展即可。

## 支持站点（默认 7 个可逐个开关 + 自定义任意站点）

设置 → 站点：默认 7 站点逐个开关（关掉刷新后入口消失）；「在当前网站启用」或输入域名添加
任意站点——浏览器弹权限确认、只授权该域名（`optional_host_permissions` + 动态注册），
移除即撤销权限停止注入；未授权站点零注入。自定义站点通用输入框探测填入，找不到走剪贴板兜底。
Firefox 若不支持动态注册，自定义站点可能无法注入，默认 7 站点开关不受影响（设置页有明示）。


| 站点 | 域名 | 输入框形态（适配口径） |
|---|---|---|
| ChatGPT | chatgpt.com、chat.openai.com | ProseMirror contenteditable（旧版 textarea） |
| Claude | claude.ai | ProseMirror contenteditable |
| Gemini | gemini.google.com | Quill 富文本（.ql-editor） |
| DeepSeek | chat.deepseek.com | textarea |
| 豆包 | www.doubao.com | textarea / contenteditable |
| Kimi | www.kimi.com、kimi.moonshot.cn | contenteditable / textarea |
| 通义千问 | tongyi.aliyun.com、www.qianwen.com | textarea / contenteditable |

每个站点的域名、输入框选择器候选、注入锚点、事件方式都在
[`src/sites.ts`](src/sites.ts) 独立配置，站点改版只改配置。
找不到输入框时不报错：入口仍可拖动吸附，选中卡片复制到剪贴板手动粘贴。

填入语义与 DSH 插件一致：打开面板前快照输入框选区——手动选中一段文字时
只替换选区，无选区全量替换，「追加」加到末尾；填入后规范化校验，
框架回滚时延迟复检并降级剪贴板，如实提示，不假装成功。

变量填写时底部实时预览填好后的全文，未填变量占位高亮。
变量语法：`{{变量}}`、`{{变量=默认值}}`、`{{变量=[选项1|选项2]}}`（单选）、
`{{$date}}` / `{{$time}}` 系统宏自动填，`{{$selection}}` 自动带页面选中文本。变量值有本机记忆（存扩展存储，不进导出文件）。

## 权限说明（最小化）

- `storage`：本地保存卡片库（`chrome.storage.local` / `browser.storage.local`）。
- `contextMenus`：页面选中文本右键「存为提示词卡片」菜单（仅选区上下文出现；
  选区文本由浏览器经菜单事件给出，不读页面内容）。为此新增最小 background
  脚本（Chrome service worker / Firefox event page），只注册与处理该菜单点击存卡。
- 7 站点的 `host_permissions`（共 10 条域名规则）：只为在这些页面注入入口与填入。
- `scripting`：仅用于动态注册你授权的自定义站点 content script，不注入未授权页面。
- `optional_host_permissions: https://*/*`：任意站点可选权限，安装时不授予，
  你在设置里添加某域名时浏览器才弹确认、只授该域名；移除站点即撤销。
  与预申请 `*://*/*` 全站权限的同类工具不同，本扩展不预申请全站访问。
- `http://127.0.0.1/*` / `http://localhost/*`：卡片同步本地直连本机 DSH，
  需在 DSH 设置生成配对码、扩展里配对后才通信，配对令牌只存本机。
- `https://api.github.com/*`：可选 GitHub 私有备份，默认关，
  你主动开启并填 Token 后才请求；Token 只存本机，绝不进入同步数据。
- 不申请 `tabs`、`cookies`、`activeTab` 等任何其他权限；
  无远程代码、无数据上报；除上述同步外无网络请求。升级到含新权限版本时浏览器可能要求重新确认。

## 数据与互通

- **卡片同步**：设置 → 卡片同步。同步卡片内容（正文/标题/分类标签/收藏/置顶排序/变量），
  设置只同步语言和分类顺序；站点开关、入口位置、邮件配置等各管各的。本地直连为主（DSH 设置生成配对码，扩展填码配对；打开面板自动对账，
  DSH 未开时用本地缓存、恢复后合并；冲突谁新听谁，删除墓碑防复活）；
  GitHub 私有备份为备（默认关，主动开启后同步到你的私有仓库 `cards.json`，每次一个 commit）。
  数据在你自己手里，同步不用我的服务器。状态点：🟢 已同步 / 🟡 待同步 / 🔴 失败附分阶段原因。

- 首装自动注入 35 张预置卡（与 DSH 插件同口径）；之后升级不注入、不复活已删预置。
- 数据只存浏览器本地扩展存储；与 skill 靠文件导入导出互通，与 DSH 插件除自动同步外也可文件互通：
  - **JSON**：与 DSH 插件导出格式完全一致，无损通道（分类 `parentId`/`url` 等扩展字段透传不丢）。
  - **Markdown**：DSH 插件格式 + 文件末尾一行分类元数据注释携带 `parentId`/`url`；
    DSH 插件导入会忽略该行。注意文件经 DSH 插件重新导出后该行消失，Markdown 不是无损通道。
  - **skill**：可导入 `presets.json`（对象）与 `custom-cards.json`（卡片数组）。
- 导入支持合并（按 id 去重）与覆盖（保留预置卡）两种方式，导入前二次确认。
- 多级分类（`parentId`）与链接分类（`url`）在扩展里可完整管理（新建/编辑/移动/删除/挂链接），
  与 DSH 插件同口径；收藏夹导入/浏览/搜索同出。

## 架构与复用

- 复用（esbuild 直接打包引用，不复制逻辑）：`src/core` 的 store / presets /
  transfer / bootstrap（数据层、35 预置、导入导出格式），`src/client/logic.ts`
  （搜索/排序/变量解析填充/变量记忆），`src/client/dom.ts`
  （选区快照/替换追加/规范化校验/剪贴板兜底）。
- 适配层（本目录新增）：扩展存储异步 → 同步镜像（`src/storage.ts`）；
  站点适配器配置（`src/sites.ts`）；注入/填入编排（`src/inject.ts`）；
  `parentId`/`url` 透传（`src/transfer-ext.ts`）。
- 视图重写（`src/panel.ts` + `src/panel-view.ts`，Shadow DOM）：
  DSH 版 `views.ts`/`app.ts` 与宿主强耦合（宿主 ctx、邮件/润色路由、
  localStorage 直读、全局样式），无法直接搬进扩展，故只重写视图层，
  数据与纯逻辑全部复用。Shadow DOM 同时隔离站点样式与面板样式。
- 最小 background（`src/background.ts`）：只注册页面右键「存为提示词卡片」
  并处理点击存卡（复用同一数据层，落盘后退出）；Chrome 用 service worker、
  Firefox 用 event page（`background.scripts`），菜单 API 差异
  （`chrome.contextMenus` / `browser.menus`）在 `src/context-menu.ts` 抹平。
  两版 manifest 其余差异只有 Firefox 多 `browser_specific_settings.gecko`
  （id + 最低版本 115）。存储 API 差异在 `src/storage.ts` 统一封装。

## 已知限制

- 真实站点填入效果待真机验证：沙盒只有模拟 DOM 实测（单测全过），
  7 站点选择器为基于公开页面结构的最佳努力候选，站点改版可能需要更新 `src/sites.ts`。
- Firefox 临时载入重启失效；正式签名分发未做。Chrome/Edge 未上架商店，手动加载有开发者模式提示。
- 弹窗版面板主操作是复制（弹窗无站点输入框）；页面内入口才是直接填入。
- 扩展与 skill 不自动同步，靠导入导出文件；与 DSH 插件的自动同步见上「数据与互通」。
- 与 DSH 版差异（宿主专属搬不了）：邮件 SMTP 备份需 DSH host 半体，扩展改「邮件发送导出」
  （下载 MD+JSON 后 mailto 唤起系统邮件客户端预填摘要，手动附上文件）+本地快照；
  AI 提示词格式需宿主模型，扩展用本地模板骨架；备份并更新 DSH 命令、宿主更新提示改为
  设置里外链 GitHub Releases 手动更新；AI 回复另存按钮改为页面选区右键存卡。
  拖拽排序暂未搬（固定+频率排序已对齐）。

## 隐私与反馈

本地优先、无遥测、无远程代码；网络只用于你开启的本地同步 / GitHub 私有备份。
Token、配对码永不进入同步数据与诊断文本。安全问题见仓库根目录 `SECURITY.md`；
提 Issue 请带版本号、站点与同步诊断（**切勿粘贴 Token、配对码、邮箱授权码**）。
变更记录见主仓 [CHANGELOG.md](https://github.com/Mougic/dsh-promptbox/blob/main/CHANGELOG.md)。
