# PromptBox 浏览器扩展（v3.2.2）

[English](README.en.md)

PromptBox（提示词盒子）的浏览器扩展版：Manifest V3，支持 Chrome / Edge / Firefox。
在 AI 对话页注入可拖动的「💡 提示词」入口（拖动任意放置、松手靠边吸附、位置全局记住），点击打开面板（分类 / 搜索 / 标签 /
收藏快捷区 / 预览 / 变量填充 / 新建编辑），选中卡片一键填入输入框。
数据与 DSH 插件、promptbox-skill 靠导入导出互通，不自动同步。

## 手动加载（当前分发方式）

先构建（仓库根已 `npm install` 时可直接构建，esbuild 自动复用根目录依赖）：

```bash
cd browser-extension
npm run build:ext     # 生成 dist/（Chrome/Edge）与 dist-firefox/（Firefox）
npm run validate      # manifest 合法性 + 权限最小化校验
npm test              # 单测 + 模拟 DOM 页实测
npm run package       # 可选：打 zip（本地分发，zip 不进仓库）
```

仓库里已提交构建好的 `dist/` 与 `dist-firefox/` 文本产物；图标 PNG 不提交二进制，加载前先跑一次 `npm run build:ext` 生成图标（一条命令，无需单独 install，仓库根有 esbuild 即可）。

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

## 支持站点（7 个，适配器配置化）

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
`{{$date}}` / `{{$time}}` 系统宏自动填。变量值有本机记忆（存扩展存储，不进导出文件）。

## 权限说明（最小化）

- `storage`：本地保存卡片库（`chrome.storage.local` / `browser.storage.local`）。
- 7 站点的 `host_permissions`（共 10 条域名规则）：只为在这些页面注入入口与填入。
- 不申请 `tabs`、`cookies`、`activeTab`、`scripting` 等任何其他权限；
  无 background 脚本、无远程代码、无网络请求、无数据上报。

## 数据与互通

- 首装自动注入 35 张预置卡（与 DSH 插件同口径）；之后升级不注入、不复活已删预置。
- 数据只存浏览器本地扩展存储；与 DSH 插件 / skill 靠文件导入导出互通：
  - **JSON**：与 DSH 插件导出格式完全一致，无损通道（分类 `parentId`/`url` 等扩展字段透传不丢）。
  - **Markdown**：DSH 插件格式 + 文件末尾一行分类元数据注释携带 `parentId`/`url`；
    DSH 插件导入会忽略该行。注意文件经 DSH 插件重新导出后该行消失，Markdown 不是无损通道。
  - **skill**：可导入 `presets.json`（对象）与 `custom-cards.json`（卡片数组）。
- 导入支持合并（按 id 去重）与覆盖（保留预置卡）两种方式，导入前二次确认。
- 多级分类（`parentId`）在扩展里只做缩进展示与透传，链接分类（`url`）显示 ↗ 外链；
  层级编辑 UI 在 DSH 插件本体，扩展不重复实现。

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
- 无 background 脚本：数据装配在 content script / 弹窗内完成，
  因此避开 Chrome MV3 service worker 与 Firefox event page 的分歧；
  两版 manifest 唯一差异是 Firefox 版多 `browser_specific_settings.gecko`
  （id + 最低版本 115），其余完全一致。存储 API 差异（`browser.*` Promise
  与 `chrome.*`）在 `src/storage.ts` 统一封装。

## 已知限制

- 真实站点填入效果待真机验证：沙盒只有模拟 DOM 实测（单测 12/12），
  7 站点选择器为基于公开页面结构的最佳努力候选，站点改版可能需要更新 `src/sites.ts`。
- Firefox 临时载入重启失效；正式签名分发未做。Chrome/Edge 未上架商店，手动加载有开发者模式提示。
- 弹窗版面板主操作是复制（弹窗无站点输入框）；页面内入口才是直接填入。
- 扩展与 DSH 插件/skill 不自动同步，靠导入导出文件。
- 面板暂无拖拽排序、批量操作、邮件备份、AI 润色（DSH 版功能未搬，数据格式兼容不受影响）。
