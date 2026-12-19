# 贡献指南

感谢参与 PromptBox。

## 开发环境

- Node.js `^22.19 || >=24`（DSH 自身要求；`npm test` 依赖 Node 内置的类型剥离）
- `npm install` 只为构建与类型检查装 esbuild / typescript

## 命令

```bash
npm run build      # 产出 lib/index.js 与 lib/client.js
npm run typecheck  # tsc 双配置：host/核心 与 client 分开
npm test           # node --test
npm run verify     # manifest / patch / 产物 / id 一致性自检
npm run pack       # npm pack --dry-run
```

`npm test` 本身不需要任何依赖；其余命令需要 `npm install`。

## 关键约束

1. **`lib/` 是提交进仓库的产物。** 改了 `src/` 必须 `npm run build` 并把 `lib/` 一起提交，
   CI 会用 `git diff --exit-code -- lib` 拦下忘记的情况。用户从 Git 安装时不执行任何构建脚本。
2. **三方 id 必须一致**：`package.json.name` = `cordis.patch.yml` 的 `id`/`name` =
   `lib/client.js` 里 `__ModuleLoader__.load({ id })`。`npm run verify` 会校验，不要手改 `lib/`。
3. **不要猜测宿主 API**。DSH 的 UI 与模型接口在不同版本间会变；宿主差异只写在
   `src/client/dom.ts`（DOM）与 `src/host/polish-route.ts`（模型/路由），其余代码不得直接触碰。
4. **任何一种宿主能力都必须是「多级回退 + 不可用降级」**，不允许出现「猜一个方法名，猜错就炸」的实现。
5. **不要宣称产物里不存在的功能**：README 的功能列表必须与 `src/` 一一对应。

## 代码规范

- 源码为 TypeScript，优先纯函数、显式入参出参；除 esbuild/typescript 外不引入运行时依赖
- 注释说明「为什么这么做」而非复述代码；涉及规格条款处标注章节号
- 新增能力同时补单测；`src/tests/regressions.test.ts` 用于给已修缺陷加锚点，不要删旧锚点
- 用户内容一律 `textContent` / `createTextNode` 渲染，禁止拼 `innerHTML`

## 目录结构

| 路径 | 职责 |
|---|---|
| `src/core/` | 数据模型、store、导入导出、预置数据、偏好、润色纯逻辑（环境无关） |
| `src/host/` | Node 半体：润色路由、请求校验、模型通道探测 |
| `src/client/` | 浏览器半体：入口挂载、面板、编辑弹窗、DOM 适配 |
| `src/i18n/` | 中英文案（key 必须两侧对齐，单测校验） |
| `src/tests/` | 单元测试与性能基准 |
| `scripts/` | 构建与结构自检 |
| `docs/` | 宿主对接矩阵、待确认问题 |

## 安全与行为准则

- 安全问题按 [SECURITY.md](SECURITY.md) 报告；Issue/PR 里切勿粘贴 Token、配对码、邮箱授权码或个人卡片内容。
- 参与即同意 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)。
- 独立仓 promptbox-browser 是镜像：请向本仓提 PR，不要直接改独立仓（会被同步覆盖）。

## 提交信息

使用祈使句首行，标注影响范围，例如：`fix(store): 复制卡片不再重排整个分类`。
