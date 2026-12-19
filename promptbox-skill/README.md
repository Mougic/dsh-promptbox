# promptbox-skill

DSH-PromptBox 的 skill 版：把提示词卡片库从 DSH 插件搬到 Muse 自定义 skill，任何对话里都能调用。

## 安装位置

本目录是 dsh-promptbox 仓库内的 skill 版源码，与插件/扩展同版本号同步（当前 v3.6.0）。装到 Muse 自定义 skill 目录后生效：把整个 `promptbox-skill/` 复制到 `~/workspace/custom-skills/promptbox-skill/`，Muse 会按 SKILL.md 的 description 在相关场景自动触发。

> ⚠️ 覆盖警告：整目录覆盖更新会覆盖 `data/custom-cards.json`（自定义卡丢失）。更新前先备份该文件、覆盖后放回，或只覆盖 SKILL.md/README.md/scripts/data/presets.json。

## 包含什么

- **35 张预置卡**（8 分类：⚡快捷区 5 / 📖学习理解 4 / ✍内容创作 4 / 🔍分析判断 6 / 💡构思设计 4 / ⚙工程执行 4 / 🔧拆解复刻 4 / 🎓教学表达 4，中英标题/正文/标签），从插件源码 `src/core/presets.ts` 程序化抽取到 `data/presets.json`。
- **自定义卡**：增删改存 `data/custom-cards.json`，跨对话保留。
- **变量填充**：`{{变量}}` 可留空、`{{变量!}}` 必填缺值拦截；`{{变量=默认}}` 默认值、`{{变量=[选项1|选项2]}}` 单选、`{{$date}}` / `{{$time}}` / `{{$selection}}`（`--selection=`）系统宏、`{cursor}`/秘密注释剥离、`--profile=` 全局前缀，与插件同口径，`fill` 自动处理。
- **AI提示词格式**：把内容整理成标准模板骨架，空内容直接给骨架。
- **导入导出**：Markdown/JSON 与 DSH 插件格式兼容，可互通备份。

## 用法示例（直接对 Muse 说）

- 「用专家会诊提示词，问题是……」
- 「列一下提示词库里分析判断类有哪些」
- 「搜一下带『复盘』的提示词」
- 「用苏格拉底提问陪我理一下这个困惑：……」
- 「把这段话存成一张提示词卡，叫『周报模板』」
- 「把提示词库导出成 JSON」

也可以直接跑脚本：

```bash
cd ~/workspace/custom-skills/promptbox-skill
node scripts/promptbox.mjs list
node scripts/promptbox.mjs search 专家
node scripts/promptbox.mjs show 专家会诊
node scripts/promptbox.mjs fill 翻译转换 --粘贴内容="hello" --目标语言=中文
```

## 与 DSH 插件的关系

- 同源预置：两边 35 张预置内容一致（skill 版抽自插件源码）。
- 数据手动互通：插件导出的 Markdown/JSON 可 `import` 进 skill，skill `export` 的文件可导入插件。
- **不自动同步**：两边各自存数据，改了一边要手动导入导出到另一边，避免冲突。

## 不包含的功能

面板 UI、快捷卡片区、悬浮/预览浏览界面、选区替换/追加、邮件备份、自动邮件备份——这些依赖 DSH 宿主环境，skill 里没有对应场景，未搬运。
