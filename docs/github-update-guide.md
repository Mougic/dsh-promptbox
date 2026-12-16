# 在 GitHub 上修改 dsh-promptbox

> 面向：已经把仓库推到 `github:Mougic/dsh-promptbox` 的你。
>
> 本文覆盖两种改法：
> - **A. 只改少量文件**（换文案、加预置卡、改 README）→ 网页界面直接改
> - **B. 改需要重新构建的文件**（`src/client/*.ts`、`src/host/*.ts`、`src/core/*.ts`）→ 必须本地改 + 重建 `lib/` + Git 推送

---

## 先搞清楚一件事：为什么提交前必须跑 build

DSH 用 `git` 拉取源码安装插件，**全程不会执行任何构建命令**。

所以 `src/client/views.ts`（TypeScript）这样的文件，浏览器是无法直接执行的——必须有人提前把它编译成 `lib/client.js` 并提交进仓库。

**这就是 `lib/` 必须和源码一起提交的原因。** 你在网页上改完 TypeScript 后如果不重建 `lib/`，插件装了也不会变。

CI 会自动检查这件事：`git diff --exit-code -- lib` 在构建后应该是干净的。如果 CI 红了，就是你改了源码但忘了重跑 build。

---

## 方案 A：只改少量文件（推荐给小改动）

适合：改 README、换文案、加预置卡（只改 `src/core/presets.ts` 且不影响结构）、换图标。

### 步骤

1. 打开仓库 → `https://github.com/Mougic/dsh-promptbox`
2. 找到要改的文件 → 点铅笔图标 ✏️
3. 在网页编辑器里改内容
4. 页面底部填 **commit message**（例如 `docs: 更新安装说明`）
5. 选 **Commit changes directly to the `main` branch**
6. 点 **Commit changes**

### 必须跑 build 的情况

如果你动的是下面这些文件，改完**必须**回到方案 B 重跑一遍（至少要重建并提交 `lib/`）：

| 文件 | 为什么要重建 |
|---|---|
| `src/client/*.ts` | 浏览器半体源码，被编译进 `lib/client.js` |
| `src/host/*.ts` | Node 半体源码，被编译进 `lib/index.js` |
| `src/core/*.ts` | 核心逻辑，可能被 client 和 host 同时引用 |
| `src/i18n/*.json` | 国际化文案被内联进 bundle |
| `package.json` | `dsh` 声明、`exports`、版本号改了之后宿主会重新加载，但产物本身不受影响 |

> `package.json` 的 `dsh` 声明或 `cordis.patch.yml` 改了之后**必须重启 DSH**，光刷新页面不够。

---

## 方案 B：改需要重新构建的代码（完整流程）

### 步骤 1：拉取最新代码

```bash
cd ~/projects            # 换成你习惯的目录
git clone https://github.com/Mougic/dsh-promptbox.git
cd dsh-promptbox
git pull --rebase origin main
```

### 步骤 2：装依赖（只有构建和 typecheck 需要）

```bash
npm install
```

依赖很小：`esbuild` + `typescript` + `@types/node`，总计 7 packages。

### 步骤 3：改代码

改完先跑全套检查：

```bash
npm run typecheck     # tsc 双配置：host/核心 与 client 分开
npm test              # 142 项单测 + 性能基准
npm run verify        # manifest / patch / 产物 / id 一致性自检
```

### 步骤 4：重建并确认产物已更新

```bash
npm run build         # esbuild 产出 lib/index.js + lib/client.js
```

关键：**必须确认 `git diff lib/` 有内容**。如果 build 后 lib 和之前一样，说明你改的文件没被编译进去（检查 import 链路）。

### 步骤 5：提交并推送

```bash
git add -A
git commit -m "feat: 优化提示词库界面"
git push origin main
```

> `git push` 可能要求认证。GitHub 已禁用密码推送，使用 Personal Access Token：
> GitHub 头像 → Settings → Developer settings → Personal access tokens → Generate new token，勾选 `repo`。

### 步骤 6：让 DSH 用上新版

```bash
# 1. 卸载旧版
dsh plugin --profile web remove dsh-promptbox

# 2. 重新安装（用 tag 锁定版本，避免拉到不完整的 HEAD）
dsh plugin --profile web add dsh-promptbox@github:Mougic/dsh-promptbox#v3.2.3

# 3. 完全退出 DSH 再启动（改了 package.json / patch 层必须重启）
dsh --profile web
```

---

## 常见问题

### Q：`git push` 报 `fatal: Authentication failed`

用 Personal Access Token（不是 GitHub 登录密码）。获取方式见上。

### Q：报错 `Updates were rejected because the remote contains work that you don't have locally`

远端有你本地没有的提交。先同步再推：

```bash
git pull --rebase origin main
git push origin main
```

### Q：本地改了，但 DSH 里没变化

按顺序排查：

1. `lib/` 重建了吗？`git status` 里有没有 `lib/` 的改动？
2. `lib/` 提交推送了吗？
3. DSH 重启了吗？改了 `package.json` / `cordis.patch.yml` **必须**重启。
4. 看配置层对不对：

```bash
dsh --profile web --dump-config
```

应该能看到 `# dsh-promptbox` 这一层。看不到 = 包没激活。

### Q：`dsh plugin` 报 `pnpm 不是内部或外部命令`

```bash
npm install -g pnpm
```

装完**完全重启 DSH**。

### Q：插件安装失败「无法从依赖变更中确定安装了哪一个包」

用裸 Git 仓库 URL（如 `https://github.com/Mougic/dsh-promptbox.git`）重装已装过的插件时，依赖规格没有变化，DSH 安装器无法从依赖变更判断装了哪个包。改用带版本标签的规格更新（标签变化才产生依赖变更）：

```bash
dsh plugin --profile web add dsh-promptbox@github:Mougic/dsh-promptbox#v3.2.3
```

或先卸载旧版再用裸 URL 安装。装完完全重启 DSH。

---

## 文件速查

| 想改什么 | 改哪个文件 | 要重建 `lib/` 吗 |
|---|---|---|
| 预置提示词内容 | `src/core/presets.ts` | 要 |
| 界面布局与样式 | `src/client/views.ts` + `src/client/styles.ts` | 要 |
| DOM 定位策略 | `src/client/dom.ts` | 要 |
| AI 润色路由 | `src/host/polish-route.ts` | 要 |
| 导入导出格式 | `src/core/transfer.ts` | 要 |
| 界面文案 | `src/i18n/zh.json` / `en.json` | 要 |
| 插件图标 | `icon.svg` | 不要 |
| README / CHANGELOG | `README.md` / `CHANGELOG.md` | 不要 |
| 插件行 id、停用开关 | `cordis.patch.yml` | 不要（但要重启 DSH） |

---

## 提交前自检清单

```bash
npm run typecheck       # 类型检查双配置
npm test                # 142 项单测 + 性能基准
npm run build           # 重建 lib/
npm run verify          # manifest / patch / 产物 / id 一致性
git status              # 确认 lib/ 已更新且没有意外文件
npm run pack            # 确认打包产物 6 文件 ~37KB
```

CI 会跑上面全套。如果 push 后 CI 红了，看哪一步挂了回滚到上一版：

```bash
git revert <坏提交的sha>
git push
```
