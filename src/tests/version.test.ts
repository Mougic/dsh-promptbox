// version.test.ts — 版本号与升级判定
import test from "node:test";
import assert from "node:assert/strict";
import { compareVersions, PLUGIN_VERSION_STRING } from "../core/version.ts";
import pkg from "../../package.json" with { type: "json" };

test("插件版本号与 package.json 一致", () => {
  assert.equal(PLUGIN_VERSION_STRING, pkg.version);
});

test("compareVersions：语义化比较", () => {
  assert.equal(compareVersions("2.6.0", "2.5.0"), 1);
  assert.equal(compareVersions("v2.6.0", "2.5.9"), 1);
  assert.equal(compareVersions("2.5.0", "2.5.0"), 0);
  assert.equal(compareVersions("2.4.9", "2.5.0"), -1);
  assert.equal(compareVersions("2.5", "2.5.0"), 0);
  assert.equal(compareVersions("2.10.0", "2.9.9"), 1);
  assert.equal(compareVersions("2.5.0-beta.1", "2.5.0"), 0);
  assert.equal(compareVersions("", "2.5.0"), -1);
});
