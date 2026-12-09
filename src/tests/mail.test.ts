import test from "node:test";
import assert from "node:assert/strict";
import { validateMailConfig, validateMailPayload } from "../core/mail.ts";

const smtp = { host: "smtp.example.com", port: 465, secure: true, user: "me@example.com", pass: "secret" };
const files = [{ filename: "a.md", content: Buffer.from("hello").toString("base64") }];

test("validateMailPayload：合法参数返回规范化结果", () => {
  const out = validateMailPayload({ to: " you@example.com ", subject: "", text: "hi", smtp, attachments: files });
  assert.equal(out.ok, true);
  if (!out.ok) return;
  assert.equal(out.value.to, "you@example.com");
  assert.equal(out.value.subject, "PromptBox 备份");
  assert.equal(out.value.smtp?.port, 465);
  assert.equal(out.value.attachments.length, 1);
  assert.equal(out.value.useSaved, false);
});

test("validateMailPayload：useSaved 时不要求携带授权码", () => {
  const out = validateMailPayload({ to: "a@b.co", useSaved: true, attachments: files });
  assert.equal(out.ok, true);
  if (!out.ok) return;
  assert.equal(out.value.useSaved, true);
  assert.equal(out.value.smtp, undefined);
  assert.deepEqual(validateMailPayload({ to: "a@b.co", attachments: files }), { ok: false, code: "BAD_SMTP" });
});

test("validateMailPayload：拒绝非法收件人 / SMTP / 附件", () => {
  assert.deepEqual(validateMailPayload({ to: "bad", smtp, attachments: files }), { ok: false, code: "BAD_RECIPIENT" });
  assert.deepEqual(validateMailPayload({ to: "a@b.co", smtp: { ...smtp, port: 0 }, attachments: files }), { ok: false, code: "BAD_SMTP" });
  assert.deepEqual(validateMailPayload({ to: "a@b.co", smtp: { ...smtp, pass: "" }, attachments: files }), { ok: false, code: "BAD_SMTP" });
  assert.deepEqual(validateMailPayload({ to: "a@b.co", smtp, attachments: [] }), { ok: false, code: "BAD_ATTACHMENTS" });
  assert.deepEqual(validateMailPayload({ to: "a@b.co", smtp, attachments: [{ filename: "a.md", content: "not base64!" }] }), { ok: false, code: "BAD_ATTACHMENTS" });
});

test("validateMailPayload：附件名过滤路径字符并限制数量", () => {
  const out = validateMailPayload({
    to: "a@b.co",
    smtp,
    attachments: [{ filename: "../evil/name.md", content: files[0].content }],
  });
  assert.equal(out.ok, true);
  if (!out.ok) return;
  assert.ok(!out.value.attachments[0].filename.includes("/"));
});

test("validateMailConfig：保存 host 侧发件设置", () => {
  const out = validateMailConfig({ to: "me@example.com", smtp });
  assert.equal(out.ok, true);
  if (!out.ok) return;
  assert.equal(out.value.to, "me@example.com");
  assert.equal(out.value.smtp.host, "smtp.example.com");
  assert.deepEqual(validateMailConfig({ smtp: { ...smtp, host: "" } }), { ok: false, code: "BAD_SMTP" });
  assert.deepEqual(validateMailConfig({ to: "bad", smtp }), { ok: false, code: "BAD_RECIPIENT" });
  assert.deepEqual(validateMailConfig(null), { ok: false, code: "BAD_REQUEST" });
});
