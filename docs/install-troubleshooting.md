# 安装问题排查

## 一、最常见报错：「这个包没有声明组合包，不能作为插件管理」

### 报错原文与含义

```
插件安装失败
这个包没有声明组合包，不能作为插件管理
```

这句话的意思是：**DSH 在 `package.json` 里没找到它认识的「组合包声明」。**

不是网络问题，不是权限问题，也不是仓库不存在——是**清单文件的字段名写错了**。

### 根因

DSH 判断「这个包是不是组合包」，只看 `package.json` 里的 `dsh.bundle` 字段。

| 概念 | 写在哪儿 | 回答什么问题 |
|---|---|---|
| **组合包（bundle）** | **包的** `package.json` → `dsh.bundle` | 这个包贡献什么？ |
| 配置档（profile） | `DSHHOME/profiles/<name>/package.json` → `dsh.profile` | 这套配置由哪些包按什么顺序组成？ |

**v1.0.0 的错误写法**（复数 `bundles` + 指向 `.ts` 源码）：

```json
"dsh": {
  "bundles": { "host": null, "client": "./src/client/index.ts" }
}
```

- `bundles`（复数）→ DSH 根本不认识这个键
- `"./src/client/index.ts"` → 浏览器不能直接跑 TypeScript
- 没有 `cordis.patch.yml` → patch 层无处挂载

**v2.0.0 修复后的写法**：

```json
"dsh": {
  "bundle": {
    "patch": "./cordis.patch.yml"
  },
  "client": {
    "platform": "web"
  }
}
```

---

## 二、DSH 插件包最小正确结构

```
dsh-promptbox/
  package.json          # 清单：dsh.bundle.patch + exports["./client"]
  cordis.patch.yml      # patch 层：往宿主 Loader 插一行
  lib/
    index.js            # host 半体：Node 端，export function apply(ctx)
    client.js           # client 半体：IIFE + window.__ModuleLoader__.load 包裹
  icon.svg              # 插件图标（可选）
```

### `package.json` 关键字段（v2.0.0）

```json
{
  "name": "dsh-promptbox",
  "version": "2.0.0",
  "type": "module",
  "main": "lib/index.js",
  "exports": {
    ".": "./lib/index.js",
    "./client": "./lib/client.js",
    "./cordis.patch.yml": "./cordis.patch.yml",
    "./package.json": "./package.json"
  },
  "files": [
    "lib",
    "cordis.patch.yml",
    "README.md",
    "LICENSE"
  ],
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": { "platform": "web" }
  }
}
```

### `cordis.patch.yml`

```yaml
- insert:
    - id: dsh-promptbox
      name: dsh-promptbox
```

`id` / `name` / `package.json.name` 三处必须完全一致。

### `lib/client.js` 格式

必须用 DSH 约定的加载器包裹：

```js
window.__ModuleLoader__.load("dsh-promptbox", function () {
  // factory 返回的对象必须有 apply(ctx)
  return {
    inject: [],
    apply(ctx) {
      // 副作用一律用 ctx.effect 包起来
      ctx.effect(() => { /* 清理函数 */ });
    }
  };
});
```

---

## 三、四个必须记住的约束

| 约束 | 正确值 | 错误后果 |
|---|---|---|
| manifest 键名 | `dsh.bundle`（单数） | **「这个包没有声明组合包」** |
| patch 的 `name` | 等于包名 | 宿主解析不到模块，插件行加载失败 |
| 客户端子路径 | `exports["./client"]` | 整个 client 侧「不存在」，界面不出现 |
| `lib/client.js` 格式 | `__ModuleLoader__.load({ id, factory })` | 变成裸 ES module → 模块系统抛错 |

另外一条容易忽略的：

> **git 安装拉的是源码，宿主不会跑 build。**
> 所以 `lib/` 构建产物**必须提交进仓库**。只提交 `.ts` 源码，安装后浏览器拿到的是没法执行的 TypeScript。

---

## 四、验证清单

装之前先本地验证，省得 DSH 报模糊错误：

```bash
# 1. 跑完整检查
npm run typecheck      # 类型检查
npm test               # 142 项单测
npm run build          # 重建 lib/
npm run verify         # manifest/patch/产物/id 一致性

# 2. 确认 package.json 关键字段存在
node -e "
  const p = require('./package.json');
  const ok = {
    bundlePatch: !!p.dsh?.bundle?.patch,
    hasExports: !!p.exports?.['./client'],
    hasMain: p.main === 'lib/index.js',
    hasFiles: Array.isArray(p.files),
    patchPath: p.dsh?.bundle?.patch,
    name: p.name,
  };
  console.log(JSON.stringify(ok, null, 2));
"

# 3. 确认产物里有加载器包裹 + id 一致
grep -c '__ModuleLoader__' lib/client.js   # 应该输出 1
grep -o 'id: "[^"]*"' lib/client.js        # 应该是 id: "dsh-promptbox"
```

---

## 五、安装步骤

```bash
# Git 安装（带 tag 锁定版本）
dsh plugin --profile web add dsh-promptbox@github:Mougic/dsh-promptbox#v2.7.0

# 验证配置层生效
dsh --profile web --dump-config
# 输出里应该能看到 # dsh-promptbox 这一行

# 完全重启 DSH
dsh --profile web
```

---

## 六、装上了但界面没出现

按层排查：

| 现象 | 原因 | 处理 |
|---|---|---|
| `--dump-config` 里**看不到** `# dsh-promptbox` | patch 层没被加载 | 检查 `dsh.bundle.patch` 路径、`cordis.patch.yml` 是否在 `files` 白名单 |
| 配置层有，但浏览器里没入口 | `exports["./client"]` 找不到产物 | 确认 `lib/client.js` 在 `files` 里、exports 路径正确 |
| 产物加载了但报错 | `__ModuleLoader__` 格式不对 | 检查 `lib/client.js` 是不是被 `__ModuleLoader__.load` 包裹 |
| 入口出现但点不出面板 | DOM 选择器没找到宿主按钮 | 看 `docs/open-questions.md` 里真机确认点 |
| AI 润色按钮一直「本地整理」 | 宿主没有 `llm` 或 `webServer` | 降级是预期行为，等宿主补了模型通道就自动启用 |

### DSH 浏览器控制台辅助查询

```js
// 看已加载的客户端模块
Object.keys(window.__ModuleLoader__?.modules || {})

// 看侧边栏插槽
// Slots 检查器（如果宿主暴露了）
```

---

## 七、其它常见报错

### `pnpm 不是内部或外部命令`

```bash
npm install -g pnpm
```

装完**完全重启 DSH**（它继承的是启动时的环境变量）。

### 装上了但完全不生效

按「层」排查，而不是凭感觉猜：

```bash
dsh --profile web --dump-config
```

- **层不在** → 包压根没被激活 → 查 `dsh.bundle.patch` 和 `cordis.patch.yml`
- **层在、配置不对** → 被后面的层覆盖 → 在 profile 自己的 `cordis.patch.yml` 里按 id 覆盖
- **层在、配置对、功能不工作** → 查 browser console + 重启 DSH

### 想停用某一层（不卸载）

在 profile 自己的 `cordis.patch.yml` 里：

```yaml
- id: dsh-promptbox
  disabled: true
```
