// scripts/sync-standalone.mjs — 把扩展 + 共享核心镜像到独立仓 promptbox-browser。
//
// 同步口径：原仓 browser-extension/ 为开发源；每次发版后运行本脚本生成独立仓内容
// （快照镜像），独立仓根目录即扩展工程，可独立 `npm install && npm run build:ext`。
// 共享核心 src/core/*（除 mail.ts，扩展不用且依赖 nodemailer）+ src/client/logic.ts、
// dom.ts 镜像到独立仓 core/（client 两文件在 core/client/），引用改写为自包含相对路径。
// 清单 SYNC-MANIFEST.json 记录版本与每文件映射+sha256，供双仓一致性抽查。
// 用法：node scripts/sync-standalone.mjs [--target <dir>]（默认同级 ../promptbox-browser，
// 相对仓库根的上一级）。目标目录的 .git 保留，其余内容全量重建（防旧文件残留）。
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const extRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(extRoot, "..");
const argTarget = process.argv.indexOf("--target");
const target =
  argTarget >= 0 && process.argv[argTarget + 1]
    ? path.resolve(process.argv[argTarget + 1])
    : path.resolve(repoRoot, "..", "promptbox-browser");

const pkg = JSON.parse(await readFile(path.join(extRoot, "package.json"), "utf8"));
const manifest = { name: "promptbox-browser", version: pkg.version, source: "Mougic/dsh-promptbox browser-extension/", files: [] };

async function emit(relTarget, content, relSource) {
  const dest = path.join(target, relTarget);
  await mkdir(path.dirname(dest), { recursive: true });
  await writeFile(dest, content);
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(content);
  manifest.files.push({
    target: relTarget,
    source: relSource,
    sha256: createHash("sha256").update(buf).digest("hex"),
    bytes: buf.length,
  });
}

/** 引用改写：原仓跨目录引用 → 独立仓自包含引用 */
function rewriteImports(text) {
  return text
    .replaceAll("../../src/core/", "../core/")
    .replaceAll("../../src/client/", "../core/client/");
}

/** core/client/logic.ts 专用：其 ../core/* 在独立仓 core/client/ 下应为 ../* */
function rewriteClientImports(text) {
  return text.replaceAll("../core/", "../");
}

async function copyTree(srcDir, relTargetDir, relSourceDir, rewrite) {
  for (const entry of await readdir(srcDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const raw = await readFile(path.join(srcDir, entry.name));
    const isText = /\.(ts|js|mjs|json|md|html)$/.test(entry.name);
    const content = isText && rewrite ? rewriteImports(raw.toString("utf8")) : raw;
    await emit(path.join(relTargetDir, entry.name), content, path.join(relSourceDir, entry.name));
  }
}

// 清空目标（保留 .git）
await mkdir(target, { recursive: true });
for (const entry of await readdir(target)) {
  if (entry === ".git") continue;
  await rm(path.join(target, entry), { recursive: true, force: true });
}

// 扩展源码 / 脚本（同步脚本本身不进独立仓）/ 测试
await copyTree(path.join(extRoot, "src"), "src", "browser-extension/src", true);
for (const script of ["build.mjs", "validate.mjs", "package.mjs"]) {
  const raw = await readFile(path.join(extRoot, "scripts", script), "utf8");
  await emit(path.join("scripts", script), raw, path.join("browser-extension/scripts", script));
}
await copyTree(path.join(extRoot, "tests"), "tests", "browser-extension/tests", true);

// 共享核心 core/（排除 mail.ts：扩展无 SMTP 通道且依赖 nodemailer）
const coreDir = path.join(repoRoot, "src", "core");
for (const entry of await readdir(coreDir, { withFileTypes: true })) {
  if (!entry.isFile() || entry.name === "mail.ts") continue;
  const raw = await readFile(path.join(coreDir, entry.name), "utf8");
  await emit(path.join("core", entry.name), raw, path.join("src/core", entry.name));
}
for (const file of ["logic.ts", "dom.ts"]) {
  const raw = await readFile(path.join(repoRoot, "src", "client", file), "utf8");
  await emit(path.join("core", "client", file), rewriteClientImports(raw), path.join("src/client", file));
}

// dist/ 与 dist-firefox/ 文本产物（manifest 无图标声明，源码包选 dist 即可加载；
// icons/*.png 二进制不镜像，打包 zip 时由 package.mjs 注入）
for (const dir of ["dist", "dist-firefox"]) {
  for (const f of ["manifest.json", "content.js", "popup.js", "background.js", "popup.html"]) {
    await emit(path.join(dir, f), await readFile(path.join(extRoot, dir, f)), path.join("browser-extension", dir, f));
  }
}

// README（中英）：构建口径改独立仓根目录
for (const [file, zh] of [["README.md", true], ["README.en.md", false]]) {
  let text = await readFile(path.join(extRoot, file), "utf8");
  text = text
    .replace("cd browser-extension\nnpm run build:ext", "npm install\nnpm run build:ext")
    .replace("先构建（仓库根已 `npm install` 时可直接构建，esbuild 自动复用根目录依赖）：", "先构建：")
    .replace("**① GitHub 源码包**：下载解压后直接选 `browser-extension/dist/` 加载即可，不用构建",
      "**① GitHub 源码包**：下载解压后直接选根目录下的 `dist/` 加载即可，不用构建")
    .replace("`browser-extension/` 为开发源，发版时同步脚本镜像到独立仓，问题反馈两仓均可",
      "本仓由原仓 `browser-extension/` 同步脚本镜像生成，问题反馈两仓均可");
  await emit(file, text, path.join("browser-extension", file));
}

// LICENSE / .gitignore / tsconfig / package.json
await emit("LICENSE", await readFile(path.join(repoRoot, "LICENSE")), "LICENSE");
await emit(
  ".gitignore",
  "node_modules/\ndist/icons/\ndist-firefox/icons/\n.package/\n*.zip\n",
  "(generated)",
);
await emit(
  "tsconfig.json",
  JSON.stringify(
    {
      compilerOptions: {
        allowImportingTsExtensions: true,
        forceConsistentCasingInFileNames: true,
        lib: ["ES2022", "DOM", "DOM.Iterable"],
        module: "ESNext",
        moduleResolution: "Bundler",
        noEmit: true,
        noImplicitAny: false,
        resolveJsonModule: true,
        skipLibCheck: true,
        strict: true,
        target: "ES2022",
      },
      exclude: ["node_modules", "dist", "dist-firefox", "tests"],
      include: ["src/**/*.ts", "core/**/*.ts"],
    },
    null,
    2,
  ) + "\n",
  "(generated)",
);
await emit(
  "package.json",
  JSON.stringify(
    {
      name: "promptbox-browser",
      version: pkg.version,
      description: pkg.description,
      type: "module",
      license: "MIT",
      repository: { type: "git", url: "git+https://github.com/Mougic/promptbox-browser.git" },
      homepage: "https://github.com/Mougic/promptbox-browser#readme",
      bugs: { url: "https://github.com/Mougic/promptbox-browser/issues" },
      scripts: {
        build: "node --experimental-strip-types scripts/build.mjs",
        "build:ext": "node --experimental-strip-types scripts/build.mjs",
        package: "node --experimental-strip-types scripts/package.mjs",
        test: 'node --experimental-strip-types --test "tests/*.test.ts"',
        typecheck: "tsc -p tsconfig.json --noEmit",
        validate: "node --experimental-strip-types scripts/validate.mjs",
      },
      devDependencies: { esbuild: "^0.28.2", typescript: "^7.0.2" },
    },
    null,
    2,
  ) + "\n",
  "(generated from browser-extension/package.json)",
);

// docs/invariants.md（扩展不变量随独立仓走）
const invariants = path.join(repoRoot, "docs", "invariants.md");
if (existsSync(invariants)) {
  await emit(path.join("docs", "invariants.md"), await readFile(invariants), "docs/invariants.md");
}

manifest.files.sort((a, b) => a.target.localeCompare(b.target));
await writeFile(path.join(target, "SYNC-MANIFEST.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(
  `synced promptbox-browser v${pkg.version} -> ${target} (${manifest.files.length} files + SYNC-MANIFEST.json)`,
);
