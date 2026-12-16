// manifest-source-package.test.ts — 防复发：GitHub 源码包解压选 dist 必须能加载。
// 根因（v3.3.0 真机）：仓库 dist 的 manifest 声明 icons/*.png，但 PNG 二进制
// 不进仓库，源码包缺图标被 Chrome/Edge 拒绝加载。仓库 manifest 不得声明
// icons/default_icon（图标由打包 zip 注入），且引用的每个文件必须存在。
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const extRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(path.join(extRoot, "package.json"), "utf8"));

for (const dirName of ["dist", "dist-firefox"]) {
  test(`${dirName}: 源码包 manifest 无缺失图标声明且引用文件齐全`, () => {
    const dir = path.join(extRoot, dirName);
    const manifest = JSON.parse(readFileSync(path.join(dir, "manifest.json"), "utf8"));
    assert.equal(manifest.version, pkg.version, "manifest 版本与 package.json 同步");
    assert.equal(manifest.icons, undefined, "仓库 manifest 不应声明 icons（PNG 不进仓库）");
    assert.equal(
      manifest.action?.default_icon,
      undefined,
      "仓库 manifest 不应声明 action.default_icon",
    );
    const referenced = [
      manifest.action?.default_popup,
      manifest.background?.service_worker,
      ...(manifest.background?.scripts ?? []),
      ...(manifest.content_scripts ?? []).flatMap((s: { js?: string[] }) => s.js ?? []),
      ...Object.values(manifest.icons ?? {}),
      ...Object.values(manifest.action?.default_icon ?? {}),
    ].filter(Boolean) as string[];
    assert.ok(referenced.length >= 3, "manifest 应引用 popup/background/content");
    for (const rel of referenced) {
      assert.ok(
        existsSync(path.join(dir, rel)),
        `${dirName}/${rel} 被 manifest 引用但不存在，源码包将无法加载`,
      );
    }
  });
}
