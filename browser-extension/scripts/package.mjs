// scripts/package.mjs — 把 dist/ 与 dist-firefox/ 打成 zip（本地分发用，zip 不提交进仓库）。
// 仓库内 dist 的 manifest 不声明图标（PNG 二进制不进仓库，保证 GitHub 源码包
// 选 dist 即可加载）；打包时在 .package/ 暂存目录注入完整 icons 声明并带上
// 构建生成的图标 PNG，正式 zip 图标不丢。无第三方依赖：调用系统 zip。
import { execFile } from "node:child_process";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));

const ICONS = {
  16: "icons/icon16.png",
  32: "icons/icon32.png",
  48: "icons/icon48.png",
  128: "icons/icon128.png",
};

for (const [dir, suffix] of [["dist", "chrome-edge"], ["dist-firefox", "firefox"]]) {
  const srcDir = path.join(root, dir);
  if (!existsSync(path.join(srcDir, "manifest.json"))) {
    console.error(`打包失败：${dir}/manifest.json 不存在，先运行 npm run build:ext`);
    process.exit(1);
  }
  const stageDir = path.join(root, ".package", suffix);
  await rm(stageDir, { recursive: true, force: true });
  await mkdir(stageDir, { recursive: true });
  await cp(srcDir, stageDir, { recursive: true });
  for (const rel of Object.values(ICONS)) {
    if (!existsSync(path.join(stageDir, rel))) {
      console.error(`打包失败：${dir}/${rel} 缺失，先运行 npm run build:ext 生成图标`);
      process.exit(1);
    }
  }
  const manifest = JSON.parse(await readFile(path.join(stageDir, "manifest.json"), "utf8"));
  manifest.icons = ICONS;
  manifest.action = {
    ...manifest.action,
    default_icon: { 16: ICONS[16], 32: ICONS[32] },
  };
  await writeFile(
    path.join(stageDir, "manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
    "utf8",
  );

  const zipName = `promptbox-extension-v${pkg.version}-${suffix}.zip`;
  const zipPath = path.join(root, zipName);
  await rm(zipPath, { force: true });
  try {
    await run("zip", ["-r", "-q", zipPath, "."], { cwd: stageDir });
    console.log(`packaged ${zipName}（含图标声明与 icons/*.png）`);
  } catch {
    console.error(`打包失败：系统无 zip 命令。可手动压缩 ${stageDir} 内容为 ${zipName}`);
    process.exit(1);
  }
}
