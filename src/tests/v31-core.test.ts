// v31-core.test.ts — v3.1 修复回归：邮件状态机分类、自动退避、填入规范化校验、
// 变量新语法（默认值/单选/系统宏）、语言键对齐与预置本地化。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classifyMailError, classifyMailSendFailure, MAIL_CLIENT_SEND_TIMEOUT_MS, MAIL_HOST_TIMEOUT_MS,
} from "../core/mail.ts";
import {
  clearMailAutoFailure, defaultBackupRecord, mailAutoBackoffActive,
  recordMailAutoFailure, shouldAttemptMailAuto,
} from "../core/prefs.ts";
import {
  applySystemMacros, cardBadges, cardTitle, extractVariables, fillVariables, formatTime,
  localizedCardPrompt, macroValue, parseVariables, promptableVariables, shouldPromptVars,
} from "../client/logic.ts";
import {
  composerContainsInserted, insertIntoComposer, insertedTextPresent,
  normalizeForInsertCheck, type Composer,
} from "../client/dom.ts";
import { withMailTimeout } from "../host/mail-route.ts";
import { promptTemplate } from "../core/polish.ts";
import zh from "../i18n/zh.json" with { type: "json" };
import en from "../i18n/en.json" with { type: "json" };

// ---------- 1. 邮件发送失败分类：只看本次尝试，探活 ok 不冒充 ----------
test("classifyMailSendFailure：抛错/超时/HTTP/code 全分类", () => {
  assert.equal(classifyMailSendFailure({ threw: true, errorName: "TypeError" }), "unreachable");
  assert.equal(classifyMailSendFailure({ threw: true, errorName: "TimeoutError" }), "timeout");
  assert.equal(classifyMailSendFailure({ threw: true, errorName: "AbortError" }), "timeout");
  assert.equal(classifyMailSendFailure({ timedOut: true, threw: true }), "timeout");
  assert.equal(classifyMailSendFailure({ status: 404 }), "not-registered");
  assert.equal(classifyMailSendFailure({ status: 403 }), "guard-blocked");
  assert.equal(classifyMailSendFailure({ status: 501, code: "MAIL_UNAVAILABLE" }), "mail-unavailable");
  assert.equal(classifyMailSendFailure({ status: 502, code: "MAIL_AUTH_FAILED" }), "auth");
  assert.equal(classifyMailSendFailure({ status: 502, code: "MAIL_CONNECT_FAILED" }), "connect");
  assert.equal(classifyMailSendFailure({ status: 502, code: "MAIL_TLS_FAILED" }), "tls");
  assert.equal(classifyMailSendFailure({ status: 400, code: "BAD_TLS_COMBO" }), "tls");
  assert.equal(classifyMailSendFailure({ status: 502, code: "MAIL_REJECTED" }), "rejected");
  assert.equal(classifyMailSendFailure({ status: 502, code: "MAIL_TIMEOUT" }), "timeout");
  assert.equal(classifyMailSendFailure({ status: 409, code: "NO_SAVED_CONFIG" }), "no-saved-config");
  assert.equal(classifyMailSendFailure({ status: 413, code: "BODY_TOO_LARGE" }), "too-large");
  assert.equal(classifyMailSendFailure({ status: 400, code: "BAD_SMTP" }), "bad-request");
  assert.equal(classifyMailSendFailure({ status: 500, code: "SEND_FAILED" }), "http-error");
  assert.equal(classifyMailSendFailure({}), "send-failed");
});

test("属性：发送分类与探活结果无关（抛错永不分类为正常类）", () => {
  // 分类函数根本不接受探活 category：无论探活是否 ok，抛错只能是 unreachable/timeout
  for (const errorName of ["TypeError", "Error", "NetworkError", undefined]) {
    const kind = classifyMailSendFailure({ threw: true, errorName });
    assert.ok(kind === "unreachable" || kind === "timeout", String(errorName));
  }
});

test("classifyMailError：host 总超时单独分类，ETIMEDOUT 仍归连接", () => {
  assert.equal(classifyMailError({ code: "MAIL_TIMEOUT" }), "MAIL_TIMEOUT");
  assert.equal(classifyMailError({ code: "ETIMEDOUT" }), "MAIL_CONNECT_FAILED");
});

test("withMailTimeout：超时抛 MAIL_TIMEOUT，正常结果透传", async () => {
  await assert.rejects(
    withMailTimeout(new Promise(() => {}), 20),
    (err: any) => err.code === "MAIL_TIMEOUT" && classifyMailError(err) === "MAIL_TIMEOUT",
  );
  assert.equal(await withMailTimeout(Promise.resolve(42), 1000), 42);
  // 客户端发送超时必须大于 host 总超时，才能先拿到 host 的 JSON 分类
  assert.ok(MAIL_CLIENT_SEND_TIMEOUT_MS > MAIL_HOST_TIMEOUT_MS);
});

// ---------- 1b. 自动备份失败退避 ----------
test("自动退避：失败当天不重试、次日再试、手动成功清除", () => {
  const day1 = new Date(2026, 11, 16, 9, 0).getTime();
  const day1Later = new Date(2026, 11, 16, 23, 59).getTime();
  const day2 = new Date(2026, 11, 17, 0, 1).getTime();
  let rec: any = { ...defaultBackupRecord(), mailAutoFrequency: "daily", lastMailBackupAt: day1 - 86400000 };
  assert.equal(shouldAttemptMailAuto(rec, day1), true, "到期可尝试");
  rec = recordMailAutoFailure(rec, "unreachable", day1);
  assert.equal(rec.mailAutoFailAt, day1);
  assert.equal(rec.mailAutoFailReason, "unreachable");
  assert.equal(mailAutoBackoffActive(rec, day1Later), true);
  assert.equal(shouldAttemptMailAuto(rec, day1Later), false, "失败当天不重试（不刷屏）");
  assert.equal(shouldAttemptMailAuto(rec, day2), true, "次日再试");
  rec = clearMailAutoFailure(rec);
  assert.equal(rec.mailAutoFailAt, 0);
  assert.equal(rec.mailAutoFailReason, "");
  assert.equal(shouldAttemptMailAuto(rec, day1Later), true, "手动成功清除后恢复");
});

test("属性：退避只在失败同一自然日生效", () => {
  let seed = 0xC0FFEE;
  const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let i = 0; i < 200; i++) {
    const failAt = new Date(2026, 0, 1 + Math.floor(rand() * 28), Math.floor(rand() * 24)).getTime();
    const rec: any = { ...defaultBackupRecord(), mailAutoFailAt: failAt };
    assert.equal(mailAutoBackoffActive(rec, failAt), true, `#${i} 同刻退避`);
    assert.equal(mailAutoBackoffActive(rec, failAt + 86400000), false, `#${i} 次日解除`);
    assert.equal(mailAutoBackoffActive(rec, failAt - 86400000), false, `#${i} 前一天不退避`);
  }
});

// ---------- 2. 填入规范化校验 ----------
test("normalizeForInsertCheck：markdown/空白/智能标点差异抹平", () => {
  assert.equal(
    normalizeForInsertCheck("# 标题\n\n**加粗** 与 `代码`\n- 列表项\n> 引用\n[链接](https://example.com)"),
    normalizeForInsertCheck("标题 加粗与代码 • 列表项 引用 链接"),
  );
  assert.equal(normalizeForInsertCheck("“引号” — 破折号…"), normalizeForInsertCheck('"引号"-破折号...'));
  assert.equal(normalizeForInsertCheck("a\u00a0 b\r\n\r\nc"), "abc");
});

test("insertedTextPresent：已在场判定与追加同文计数", () => {
  const inserted = "**要求**：\n- 第一\n- 第二";
  assert.equal(insertedTextPresent("要求：• 第一 • 第二", inserted), true, "宿主渲染后仍在场");
  assert.equal(insertedTextPresent("别的内容", inserted), false);
  // 追加同文：旧文本已有一次、实际仍只有一次 → 不能误判新的一次已写入
  assert.equal(insertedTextPresent("你好", "你好", undefined, "你好"), false);
  assert.equal(insertedTextPresent("你好\n你好", "你好", undefined, "你好"), true);
  // 预期全文在场直接成功
  assert.equal(insertedTextPresent("前缀 目标 后缀", "目标", "前缀 **目标** 后缀", "前缀"), true);
});

test("属性：markdown 包裹随机文本规范化后恒相等", () => {
  let seed = 12345;
  const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const words = ["alpha", "目标", "beta", "要求", "gamma", "输出"];
  for (let i = 0; i < 200; i++) {
    const picked = Array.from({ length: 3 }, () => words[Math.floor(rand() * words.length)]);
    const plain = picked.join(" ");
    const wrapped = `# ${picked[0]}\n\n**${picked[1]}**  \`${picked[2]}\``;
    assert.equal(normalizeForInsertCheck(wrapped), normalizeForInsertCheck(plain), `#${i}`);
    assert.equal(insertedTextPresent(plain, wrapped), true, `#${i} 在场`);
  }
});

test("insertIntoComposer：宿主规范化渲染后仍报成功（不误报失败）", () => {
  // 模拟富文本编辑器：execCommand 后把 markdown 渲染成纯文本
  const el: any = {
    textContent: "",
    focus() {},
    dispatchEvent() {},
    ownerDocument: {
      execCommand(cmd: string, _ui: boolean, val?: string) {
        if (cmd === "insertText") el.textContent = "标题\n加粗内容\n• 列表项";
        return true;
      },
    },
  };
  const r = insertIntoComposer(
    { el, kind: "editable" } as Composer,
    "# 标题\n**加粗内容**\n- 列表项",
    "replace",
  );
  assert.equal(r.ok, true);
  assert.equal(r.degraded, false);
  assert.equal(composerContainsInserted({ el, kind: "editable" } as Composer, "**加粗内容**"), true);
});

// ---------- 7. 变量新语法 ----------
test("parseVariables：默认值/单选/系统宏/旧语法兼容", () => {
  const specs = parseVariables("{{主题}} {{语气=专业}} {{格式=[表格|清单|段落]}} {{$date}} {{$time}} {{主题}}");
  assert.deepEqual(specs.map((s) => [s.name, s.kind]), [
    ["主题", "text"], ["语气", "text"], ["格式", "choice"], ["$date", "macro"], ["$time", "macro"],
  ]);
  assert.equal(specs[1].defaultValue, "专业");
  assert.deepEqual(specs[2].options, ["表格", "清单", "段落"]);
  assert.deepEqual(extractVariables("{{a}} {{$date}} {{b=1}}"), ["a", "b"], "宏不进填写清单");
  assert.deepEqual(promptableVariables("{{$date}}"), []);
  // 默认值可含 = 与 |；同名混写合并默认值
  assert.equal(parseVariables("{{公式=a=b|c}}")[0].defaultValue, "a=b|c");
  assert.equal(parseVariables("{{x}} 与 {{x=默认}}")[0].defaultValue, "默认");
  // 空选项退回普通变量
  assert.equal(parseVariables("{{x=[]}}")[0].kind, "text");
});

test("fillVariables：默认值/单选首项/宏自动填，未填普通变量保留", () => {
  const now = new Date(2026, 11, 16, 9, 5);
  assert.equal(macroValue("date", now), "2026-12-16");
  assert.equal(macroValue("time", now), "09:05");
  assert.equal(
    fillVariables("{{语气=专业}} {{格式=[表格|清单]}} {{$date}} {{缺失}}", {}, now),
    "专业 表格 2026-12-16 {{缺失}}",
  );
  assert.equal(
    fillVariables("{{语气=专业}} {{格式=[表格|清单]}}", { 语气: "活泼", 格式: "清单" }, now),
    "活泼 清单",
  );
  assert.equal(fillVariables("{{x=默认}}", { x: "" }, now), "", "显式空串照常替换");
  assert.equal(applySystemMacros("{{$date}} {{变量}}", now), "2026-12-16 {{变量}}");
});

test("shouldPromptVars：只有系统宏不弹窗，manualVars=false 不弹窗", () => {
  assert.equal(shouldPromptVars({ prompt: "今天 {{$date}}" }), false);
  assert.equal(shouldPromptVars({ prompt: "{{主题}} {{$date}}" }), true);
  assert.equal(shouldPromptVars({ manualVars: false, prompt: "{{主题}}" }), false);
  assert.equal(shouldPromptVars({ manualVars: true, prompt: "{{主题=默认}}" }), true);
});

test("属性：变量新语法填充后无残留占位符", () => {
  let seed = 999;
  const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let i = 0; i < 200; i++) {
    const n = 1 + Math.floor(rand() * 4);
    const parts: string[] = [];
    const values: Record<string, string> = {};
    for (let j = 0; j < n; j++) {
      const kind = Math.floor(rand() * 4);
      if (kind === 0) { parts.push(`{{v${j}}}`); values[`v${j}`] = `值${j}`; }
      else if (kind === 1) parts.push(`{{v${j}=默认${j}}}`);
      else if (kind === 2) parts.push(`{{v${j}=[甲${j}|乙${j}]}}`);
      else parts.push("{{$date}}");
    }
    const filled = fillVariables(parts.join(" "), values, new Date(2026, 0, 2));
    assert.ok(!filled.includes("{{"), `#${i} ${filled}`);
  }
});

// ---------- 5. 语言：键对齐 / 英文无中文残留 / 预置本地化 ----------
test("i18n：中英键对齐，英文文案无中文残留（语言自称除外）", () => {
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort());
  for (const [key, value] of Object.entries(en)) {
    if (key === "settings.languageZh") continue; // 语言自称「中文」是标准写法
    assert.ok(!/[\u4e00-\u9fff]/.test(String(value)), `en 残留中文: ${key}`);
  }
});

test("预置本地化：英文用官方英文，自定义不翻译，收藏副本回退源卡", () => {
  const preset: any = {
    id: "p1", presetId: "x", title: "总结", titleEn: "Summary",
    prompt: "请总结", promptEn: "Summarize", badges: ["通用"], badgesEn: ["General"],
    tags: [], categoryId: "cat_learn", order: 1, createdAt: 1, updatedAt: 1, usageCount: 0,
  };
  const custom: any = { ...preset, id: "c1", presetId: undefined, titleEn: undefined, promptEn: undefined };
  const fav: any = { ...preset, id: "f1", presetId: undefined, sourceCardId: "p1", prompt: "", promptEn: undefined };
  assert.equal(cardTitle(preset, "en"), "Summary");
  assert.equal(cardTitle(preset, "zh"), "总结");
  assert.equal(localizedCardPrompt(preset, "en"), "Summarize");
  assert.deepEqual(cardBadges(preset, "en"), ["General"]);
  assert.equal(cardTitle(custom, "en"), "总结", "自定义不翻译");
  assert.equal(localizedCardPrompt(custom, "en"), "请总结");
  assert.equal(localizedCardPrompt(fav, "en", [preset, fav]), "Summarize", "收藏副本回退源卡英文");
  assert.equal(cardTitle(fav, "en", [preset, fav]), "Summary");
});

test("formatTime：英文格式跟随语言，中文保持数字格式", () => {
  const ts = new Date(2026, 0, 2, 15, 4).getTime();
  assert.match(formatTime(ts, "zh"), /^2026-01-02 15:04$/);
  const enText = formatTime(ts, "en");
  assert.ok(/2026/.test(enText) && !/^2026-01-02/.test(enText), enText);
});

test("polish 模板：英文骨架无中文，中文骨架不变", () => {
  const enTemplate = promptTemplate("", "en");
  assert.ok(!/[\u4e00-\u9fff]/.test(enTemplate), enTemplate);
  assert.ok(promptTemplate("").includes("{{输入内容}}"));
  assert.ok(promptTemplate("hello", "en").includes("{{Input}}:\nhello"));
});
