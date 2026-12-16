# 邮件备份排查（Mail troubleshooting）

邮件备份发不出去时，先按本文**分层排查**，不要一上来反复改邮箱配置。
历史上多轮真机故障证明：多数失败与 SMTP 配置、授权码无关，而是本地插件
路由、发送前生成备份等其他层的问题；盲目试配置只会浪费时间。

两条核心原则：

- **探活通 ≠ 发送通**。探活（probe）只证明浏览器能连到本机插件的邮件
  路由，不证明备份内容生成成功，更不证明 SMTP 已把邮件发出去。
- **不要反复试配置**。先看失败分类落在哪一层，再决定改什么。

## 第一步：看状态行与失败分类

打开「设置 → 数据 → 邮件备份」，看弹窗里的状态行和最近一次发送结果。
状态只留一处：绿色 = 正常/成功，红色 = 失败并附原因分类。

发送失败按**本次尝试的真实原因**分类，常见类别：

| 分类 | 含义 | 先查什么 |
|---|---|---|
| `export-failed` | 发送前生成备份内容失败，请求根本没发出去 | 与邮箱配置无关；看诊断的 stage，多为异常卡片数据，升级到最新版后重试 |
| `unreachable` | 浏览器连不上本机插件邮件路由 | 完全重启 DSH 后重试；确认插件已加载 |
| `not-registered`（404） | 邮件路由未注册（宿主半体未加载） | 完全重启 DSH |
| `guard-blocked`（403） | 安全拦截（非本机访问 / Origin 不合规） | 用本机地址打开 DSH，不要经代理转发 |
| `mail-unavailable` | 路由通但邮件组件（nodemailer）未装 | 重装插件依赖后重启 DSH |
| `timeout` | 发送或验证超时 | 网络/SMTP 服务器慢；稍后重试，看诊断 |
| `auth` | SMTP 认证失败 | 这时才查授权码（见下「配置配对」） |
| `connect` / `tls` | SMTP 连接 / TLS 失败 | 端口与 SSL 是否配对、网络是否拦截 |
| `rejected` | SMTP 服务器拒收 | 收件地址、发件人限制 |
| `no-saved-config` | 用已保存配置发送，但宿主无保存记录 | 重新填写并勾选「记住」保存 |
| `too-large` | 备份附件过大被拒 | 先导出清理大卡片，或改手动导出 |

## 第二步：看探活四分类

弹窗打开时会自动探活本地邮件路由，诊断 JSON 里的 `category` 是探活结果：

- `ok`：路由通且邮件组件可用（绿字）。只说明本地通道可达。
- `unreachable`：候选路径全失败，路径不可达 → 重启 DSH。
- `not-registered`（404）：路由未注册 → 重启 DSH。
- `guard-blocked`（403）：安全拦截 → 检查访问方式。
- `mail-unavailable`：邮件组件未装 → 重装依赖。
- `http-error`：其他 HTTP 状态 → 复制诊断发维护者。

探活 `ok` 但发送失败时，问题在探活之后的层（生成备份或 SMTP），
不要再纠结本地通道。

## 第三步：复制诊断，看 attempts 与 stage

点「复制诊断」，得到一份可粘贴的 JSON（邮箱已打码、不含授权码与正文）。
重点看两处：

1. **`attempts`**：探活/配置请求的记录。若发送失败但 `attempts` 里只有
   GET、**没有 POST `/promptbox/mail` 记录**，说明抛错发生在发送请求
   发出之前（生成备份/编码阶段），与 SMTP 配置、授权码无关。
2. **`sendAttempts`**：每次发送/验证尝试的时间、结果、失败分类
   （kind）、阶段（stage：`export` 生成备份 → `encode` 编码 →
   `serialize` 序列化 → `fetch` 发请求）、HTTP status/code 与脱敏错误。
   stage 在 fetch 之前 = 本地生成问题；kind 是 `auth`/`connect`/`tls`/
   `rejected` = SMTP 层问题，这时才需要查邮箱配置。

## 配置配对（确认是 SMTP 层问题时再查）

- **端口与 SSL 必须配对**：QQ 邮箱 465 开 SSL，或 587 关 SSL，二选一。
  改端口时界面会自动联动 SSL 开关；手动改乱会出现 TLS 类失败。
  其他邮箱（163 / 126 / Gmail / Outlook）用内置预设即可。
- **授权码不是邮箱密码**：QQ/163 等需在邮箱设置里开启 SMTP 服务后
  生成授权码，填授权码而不是登录密码。
- **先保存再发送**：勾选「记住」后，授权码由宿主保存到本机
  `~/.dsh/promptbox-mail.json`（权限 0600），不写入浏览器存储与导出
  文件；自动备份依赖这份已保存配置，没保存过自动发送必然失败。
- 先点「验证连接」：只验 SMTP 连接与认证，不生成备份；验证通过再
  手动发送，成功后邮箱应收到 Markdown + JSON 两个附件。

## 自动备份失败退避

自动邮件备份（每天 / 每周 / 每月）失败后会记录失败时间与原因，
**当天只提示一次、不反复重试**，次日打开插件时再试；手动发送成功
会清除失败状态。看到「今天不再重试」是正常退避，不是又坏了；
想立刻确认就手动发送一次，看明确的成功/失败反馈。

## 仍失败：把诊断发给维护者

按上面三步仍定位不了时，点「复制诊断」把整段 JSON 发给维护者
（已脱敏，可放心粘贴），并说明：插件版本、点了什么（验证/手动/
自动）、状态行原文。不要附授权码截图。

## 代码索引（维护者）

- 邮件核心/失败分类/分阶段/诊断脱敏：`src/core/mail.ts`
  （`classifyMailSendFailure`、`prepareMailAttachments`、
  `serializeMailPayload`、`sanitizeMailDiagnosticError`）
- host 路由/超时/配置保存：`src/host/mail-route.ts`
  （`withMailTimeout`）、`src/host/index.ts`
- 客户端探活/发送/诊断：`src/client/app.ts`（`mailFetch`）
- 导出容错/入库归一化：`src/core/transfer.ts`、`src/core/store.ts`
- 自动备份退避：`src/core/prefs.ts`
  （`shouldAttemptMailAuto` / `recordMailAutoFailure` /
  `clearMailAutoFailure`）
- 回归测试：`src/tests/mail.test.ts`、
  `src/tests/mail-export-failure.test.ts`
- 不变量：`docs/invariants.md` INV-46（状态分色）、INV-47（失败只按
  本次尝试分类）、INV-48（自动退避）、INV-53（超时有界）、
  INV-54（发送分阶段/导出永不抛错）
