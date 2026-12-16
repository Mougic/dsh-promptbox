// scripts/package.mjs — 把 dist/ 与 dist-firefox/ 打成 zip（本地分发用，zip 不提交进仓库）。
// 无第三方依赖：调用系统 zip；系统无 zip 时给出手动命令提示并以非零退出。
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));

for (const [dir, suffix] of [["dist", "chrome-edge"], ["dist-firefox", "firefox"]]) {
  const zipName = `promptbox-extension-v${pkg.version}-${suffix}.zip`;
  try {
    await run("zip", ["-r", "-q", path.join(root, zipName), "."], { cwd: path.join(root, dir) });
    console.log(`packaged ${zipName}`);
  } catch {
    console.error(`打包失败：系统无 zip 命令。可手动执行：cd ${dir} && zip -r ../${zipName} .`);
    process.exit(1);
  }
}
