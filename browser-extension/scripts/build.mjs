// scripts/build.mjs — 构建浏览器扩展：esbuild 打包引用 ../src/core 与可复用 client 模块，
// 生成 dist/（Chrome/Edge）与 dist-firefox/（Firefox）两份可手动加载目录。
// 版本号以本目录 package.json 为单一事实来源，写入两份 manifest。
// 站点 match patterns 来自 src/sites.ts（单一事实来源），不在此重复维护。
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { deflateSync } from "node:zlib";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { ALL_MATCHES } from "../src/sites.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(root, "..");
const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));

// esbuild：优先本目录 node_modules，其次仓库根 node_modules（仓库内开发免重复安装）
let esbuild;
try {
  esbuild = await import("esbuild");
} catch {
  const fallback = path.join(repoRoot, "node_modules", "esbuild", "lib", "main.js");
  if (!existsSync(fallback)) {
    console.error("找不到 esbuild：请先在仓库根或本目录执行 npm install");
    process.exit(1);
  }
  esbuild = await import(pathToFileURL(fallback).href);
}

function manifestFor(browser) {
  const manifest = {
    manifest_version: 3,
    name: "PromptBox 提示词盒子",
    version: pkg.version,
    description:
      "提示词库：分类/搜索/标签/收藏，在 ChatGPT、Claude、Gemini、DeepSeek、豆包、Kimi、通义对话页输入框旁一键填入，支持变量填充与 Markdown/JSON 导入导出。",
    default_locale: undefined,
    // 仓库内 dist 的 manifest 不声明 icons/default_icon：图标 PNG 是二进制、
    // 不进仓库（快照推送只支持 UTF-8），声明了缺失文件会让 Chrome/Edge
    // 从 GitHub 源码包加载时直接拒绝（Couldn't load icon）。无图标声明时
    // 浏览器用默认图标、功能不受影响；打包 zip 时 package.mjs 注入完整
    // icons 声明并带上构建生成的 PNG，正式包图标不丢。
    action: {
      default_title: "PromptBox 提示词盒子",
      default_popup: "popup.html",
    },
    // 权限最小化：storage + contextMenus（页面右键存卡）+ scripting
    // （仅动态注册用户授权的自定义站点）+ 7 站点 host 权限；
    // 任意站点走 optional_host_permissions，用户主动申请才授予，
    // 不预申请 <all_urls>/tabs/cookies/activeTab。
    permissions: ["storage", "contextMenus", "scripting"],
    optional_host_permissions: ["https://*/*"],
    commands: {
      "toggle-panel": {
        suggested_key: { default: "Alt+Shift+P" },
        description: "唤起/关闭 PromptBox 面板",
      },
    },
    background:
      browser === "firefox"
        ? { scripts: ["background.js"] } // Firefox MV3 event page
        : { service_worker: "background.js" }, // Chrome/Edge MV3 service worker
    // v3.4 卡片同步：loopback 连本机 DSH（配对令牌校验），api.github.com 做可选私有备份
    host_permissions: [...ALL_MATCHES, "http://127.0.0.1/*", "http://localhost/*", "https://api.github.com/*"],
    content_scripts: [
      {
        matches: ALL_MATCHES,
        js: ["content.js"],
        run_at: "document_idle",
      },
    ],
  };
  delete manifest.default_locale;
  if (browser === "firefox") {
    // Firefox MV3 差异：需要 gecko id 才能用 storage/menus 等 API 的稳定身份；
    // background 用 event page（scripts），与 Chrome service_worker 分开声明。
    manifest.browser_specific_settings = {
      gecko: {
        id: "promptbox@dsh-promptbox",
        strict_min_version: "115.0",
      },
    };
  }
  return manifest;
}


// 图标 PNG 由构建时程序化生成（黄灯泡圆+底座），仓库不提交二进制文件，
// 快照推送只支持 UTF-8；dist 里生成的 png 供浏览器直接加载。
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function iconPng(size) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  const cx = size / 2, cy = size * 0.44, r = size * 0.30;
  for (let y = 0; y < size; y++) {
    const row = y * (1 + size * 4);
    for (let x = 0; x < size; x++) {
      const i = row + 1 + x * 4;
      const d = Math.hypot(x - cx, y - cy);
      const base = Math.abs(x - cx) < size * 0.13 && y > size * 0.72 && y < size * 0.86;
      let rgba = [0, 0, 0, 0];
      if (d < r) rgba = [255, 193, 7, 255];
      else if (d < r + Math.max(1, size * 0.03)) rgba = [245, 124, 0, 255];
      else if (base) rgba = [97, 97, 97, 255];
      raw.set(rgba, i);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}
async function writeIcons(outDir) {
  const dir = path.join(outDir, "icons");
  await mkdir(dir, { recursive: true });
  for (const size of [16, 32, 48, 128]) {
    await writeFile(path.join(dir, `icon${size}.png`), iconPng(size));
  }
}

async function buildTarget(browser, outName) {
  const outDir = path.join(root, outName);
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });

  for (const entry of ["content", "popup", "background"]) {
    await esbuild.build({
      entryPoints: [path.join(root, "src", `${entry}.ts`)],
      outfile: path.join(outDir, `${entry}.js`),
      bundle: true,
  minify: true, // C2 产物压缩（源码包/zip 体积，行为不变）
      format: "iife",
      platform: "browser",
      target: "es2022",
      sourcemap: false,
      legalComments: "none",
      loader: { ".json": "json" },
      charset: "utf8",
      banner: { js: `// PromptBox browser extension ${entry} v${pkg.version} (${browser}) — generated by scripts/build.mjs, do not edit.` },
    });
  }

  await cp(path.join(root, "src", "popup.html"), path.join(outDir, "popup.html"));
  await writeIcons(outDir);
  await writeFile(
    path.join(outDir, "manifest.json"),
    JSON.stringify(manifestFor(browser), null, 2) + "\n",
    "utf8",
  );
  return outDir;
}

const chromeDir = await buildTarget("chrome", "dist");
const firefoxDir = await buildTarget("firefox", "dist-firefox");

for (const dir of [chromeDir, firefoxDir]) {
  const files = ["manifest.json", "content.js", "popup.js", "background.js", "popup.html"];
  for (const f of files) {
    const size = (await readFile(path.join(dir, f))).length;
    console.log(`${path.basename(dir)}/${f.padEnd(14)} ${(size / 1024).toFixed(1)} KB`);
  }
}
console.log(`built promptbox extension v${pkg.version} -> dist/ (Chrome/Edge), dist-firefox/ (Firefox)`);
