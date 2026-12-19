# 安全策略 / Security Policy

## 支持版本 / Supported versions

只维护最新发布版（双仓同版本号：`dsh-promptbox` 与 `promptbox-browser`）。
Only the latest release is supported (both repos share one version number).

## 报告漏洞 / Reporting

- 优先用 GitHub 的 **Security → Report a vulnerability**（私密报告）；
  若该入口不可用，开 Issue 时只写影响范围与复现条件，**不要**贴利用细节与任何密钥。
- 请附：版本号、运行环境（DSH / Chrome / Edge / Firefox 及版本）、站点（如适用）、
  同步/邮件诊断文本（程序生成的诊断已脱敏，可直接粘贴）。

## 切勿粘贴 / Never paste

以下内容**永远不要**贴进 Issue、PR、截图或日志附件：

- GitHub Token、配对码、配对令牌
- 邮箱授权码 / SMTP 密码
- 个人卡片正文、邮箱地址、备份文件（`cards.json` / 导出 JSON / Markdown）
- 浏览器 Cookie、扩展存储导出

若已误贴：立即吊销对应 Token/授权码（GitHub 设置里删除 Token、邮箱后台重置授权码），
在 PromptBox 里解除配对重新配对，并删除该 Issue/PR 中的内容（注意编辑历史仍可能可见，
吊销才是有效处置）。

## 设计口径（供审计）

- 本地优先、无遥测、无远程代码、无自有服务器；网络仅限用户开启的功能
  （loopback 本地同步、用户私有仓 GitHub 备份、用户 SMTP、Releases 更新检查）。
- 本地同步接口仅监听 loopback 并严格校验主机名；配对码短时有效、多次输错锁定作废；
  配对令牌只存本机、可解除配对立即吊销并有过期期限。
- Token 与邮箱授权码只存本机，永不进入同步快照、导出文件与诊断文本。
- 扩展权限最小化：自定义站点走可选权限逐域名授权，未授权零注入。
