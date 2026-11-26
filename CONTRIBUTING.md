# 贡献指南

感谢参与 PromptBox。

## 开发环境

- Node.js ≥ 22（测试使用 Node 内置 `node:test` 与 TypeScript 类型剥离，无需构建步骤、无第三方运行时依赖）
- 无需 `npm install`

## 运行测试

```bash
npm test
```

等价的完整命令：

```bash
node --experimental-strip-types --test src/tests/*.test.ts
```

## 代码规范

- 源码为 TypeScript，优先纯函数、显式入参出参；避免引入运行时依赖
- 注释说明「为什么这么做」而非复述代码；涉及规格条款处标注章节号
- 宿主相关差异必须收敛在 `src/host/host-adapter.ts`，业务层不得直接触碰宿主 API
- 新增能力同时补充对应单测；性能相关改动需通过 `src/tests/benchmark.test.ts` 的预算

## 目录结构

| 路径 | 职责 |
|---|---|
| `src/core/` | 数据模型、store、导入导出、预置数据（环境无关，可单测） |
| `src/host/` | 宿主能力探测与三级回退 |
| `src/i18n/` | 中英文案 |
| `src/tests/` | 单元测试与性能基准 |
| `docs/` | 能力矩阵、待确认问题 |

## 提交信息

使用祈使句首行，标注影响范围，例如：`fix(store): 复制卡片不再重排整个分类`。
