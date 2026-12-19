# 发版固定流程（维护者）

双仓同版本号：主仓 `Mougic/dsh-promptbox`（开发源，含 `browser-extension/`）
与独立仓 `Mougic/promptbox-browser`（同步脚本生成的镜像，勿直接改）。

## 1. 发版前（本地）

1. 版本号四处一致：根 `package.json`、`browser-extension/package.json`、
   `src/core/version.ts`、`promptbox-skill/`（SKILL.md + README）；README 安装命令里的标签同步。
2. `CHANGELOG.md` 顶部加本版条目（日期、Added/Changed/Fixed；只写实测成立的内容）。
3. 全量验证：
   - 主仓：`npm run typecheck && npm test && npm run build && npm run verify`
   - 扩展：`cd browser-extension && npm run typecheck && npm test && npm run build:ext && npm run validate`
   - `lib/` 与 `browser-extension/dist*/` 产物随源码一起提交。
4. 打包扩展 zip：`cd browser-extension && npm run package`
   产出 `promptbox-extension-vX.Y.Z-chrome-edge.zip` 与 `-firefox.zip`
   （含图标声明与 PNG；解压选根目录加载）。核对 zip 内 `manifest.json` 版本号。
5. 同步独立仓：运行同步脚本（`browser-extension` 下 `scripts` 目录中的 `sync-standalone.mjs`，无参数默认同步到同级独立仓目录）
   在独立仓跑 `npm install && npm run typecheck && npm test && npm run build:ext && npm run validate`，
   并核 `SYNC-MANIFEST.json` 哈希（CI 也会校验）。

## 2. 推送与标签

1. 双仓 `main` 推送（批准卡由维护者点）。
2. 维护者在双仓各建标签 `vX.Y.Z`（指向本次 main 提交）——连接器建不了标签，需手动。
   DSH 用户按带标签规格更新：`dsh-promptbox@github:Mougic/dsh-promptbox#vX.Y.Z`。

## 3. GitHub Release（标签建好后，维护者手动）

连接器无 Release 创建/资产上传工具，以下在 GitHub 网页完成，**不要假装已发**：

1. 主仓 Releases → Draft a new release → 选标签 `vX.Y.Z`，标题 `PromptBox vX.Y.Z`。
2. 正文粘贴 `CHANGELOG.md` 本版条目全文，末尾附：
   - DSH 更新命令（带标签规格）与「备份并更新」入口提示；
   - 扩展更新警告：覆盖原目录 + 重新加载，勿删勿换目录（见扩展 README）。
3. 上传资产：`promptbox-extension-vX.Y.Z-chrome-edge.zip`、
   `promptbox-extension-vX.Y.Z-firefox.zip` 两个 zip。
4. 独立仓同样建 Release（同标签、同正文、附同两个 zip）。
5. 发布后核对：Release 正文非空、双 zip 可下载、zip 内 manifest 版本正确；
   仓库 About 的描述与 topics 已填（见下）。

## 4. 仓库 About（一次性，维护者手动）

连接器改不了描述/topics，在各仓首页 About 齿轮里填：

- 主仓描述：`PromptBox 提示词盒子 — DeepSeek Harness (DSH) 插件 + 浏览器扩展：提示词库、快捷收藏、一键填入、卡片同步、Markdown/JSON 导入导出`
- 独立仓描述：`PromptBox 浏览器扩展（Chrome/Edge/Firefox MV3）：在 AI 对话页一键填入提示词，与 DSH 插件同步卡片（镜像仓，开发在 dsh-promptbox）`
- topics（两仓）：`prompt-library` `prompt-manager` `browser-extension` `manifest-v3`
  `deepseek-harness` `dsh-plugin` `local-first` `typescript`
- 截图：README 内置干净演示 SVG（`docs/images/`，预置演示数据、无个人卡/邮箱）；
  如换真实截图，先用演示库截图并检查无个人内容再提交。
