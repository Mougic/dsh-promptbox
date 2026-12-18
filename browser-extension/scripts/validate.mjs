// scripts/validate.mjs — manifest 合法性与权限最小化校验（构建后运行，CI/本地均可）。
// 校验：JSON 可解析、MV3、版本与 package.json 同步、权限白名单、
// host_permissions/content_scripts 与 src/sites.ts 一致、引用文件齐全、
// Firefox 含 gecko 设置而 Chrome 版不含、产物无远程代码引用。
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { ALL_MATCHES, SITE_ADAPTERS } from "../src/sites.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const errors = [];
const check = (cond, message) => {
  if (!cond) errors.push(message);
};

for (const [dirName, browser] of [["dist", "chrome"], ["dist-firefox", "firefox"]]) {
  const dir = path.join(root, dirName);
  const manifestPath = path.join(dir, "manifest.json");
  check(existsSync(manifestPath), `${dirName}/manifest.json 不存在（先运行 npm run build:ext）`);
  if (!existsSync(manifestPath)) continue;

  let manifest;
  try {
    manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  } catch (e) {
    errors.push(`${dirName}/manifest.json 不是合法 JSON：${e.message}`);
    continue;
  }

  check(manifest.manifest_version === 3, `${dirName}: manifest_version 必须为 3`);
  check(manifest.version === pkg.version, `${dirName}: manifest 版本 ${manifest.version} 与 package.json ${pkg.version} 不同步`);
  check(typeof manifest.name === "string" && manifest.name.length > 0, `${dirName}: 缺少 name`);
  check(
    JSON.stringify(manifest.permissions) === JSON.stringify(["storage", "contextMenus", "scripting"]),
    `${dirName}: permissions 必须仅为 ["storage", "contextMenus", "scripting"]，实际 ${JSON.stringify(manifest.permissions)}`,
  );
  for (const banned of ["tabs", "cookies", "activeTab", "webRequest", "<all_urls>"]) {
    check(!JSON.stringify(manifest).includes(`"${banned}"`), `${dirName}: 不应申请权限 ${banned}`);
  }
  // v3.4 卡片同步额外 host：loopback 连本机 DSH + api.github.com 可选备份，除此之外不许加
  const SYNC_HOSTS = ["http://127.0.0.1/*", "http://localhost/*", "https://api.github.com/*"];
  check(
    JSON.stringify(manifest.host_permissions) === JSON.stringify([...ALL_MATCHES, ...SYNC_HOSTS]),
    `${dirName}: host_permissions 与 src/sites.ts + 同步 host 不一致`,
  );
  const cs = manifest.content_scripts?.[0];
  check(cs && JSON.stringify(cs.matches) === JSON.stringify(ALL_MATCHES), `${dirName}: content_scripts.matches 与 sites.ts 不一致`);
  check(cs && JSON.stringify(cs.js) === JSON.stringify(["content.js"]), `${dirName}: content_scripts.js 应为 ["content.js"]`);
  check(manifest.action?.default_popup === "popup.html", `${dirName}: action.default_popup 应为 popup.html`);
  check(
    JSON.stringify(manifest.optional_host_permissions) === JSON.stringify(["https://*/*"]),
    `${dirName}: optional_host_permissions 应为 ["https://*/*"]（任意站点用户主动申请）`,
  );
  check(
    manifest.commands?.["toggle-panel"]?.suggested_key?.default === "Alt+Shift+P",
    `${dirName}: commands.toggle-panel 应为 Alt+Shift+P`,
  );
  check(
    browser === "firefox"
      ? JSON.stringify(manifest.background) === JSON.stringify({ scripts: ["background.js"] })
      : JSON.stringify(manifest.background) === JSON.stringify({ service_worker: "background.js" }),
    `${dirName}: background 应为最小右键菜单脚本（Chrome service_worker / Firefox event page）`,
  );

  if (browser === "firefox") {
    check(
      typeof manifest.browser_specific_settings?.gecko?.id === "string",
      `${dirName}: Firefox 版必须含 browser_specific_settings.gecko.id`,
    );
  } else {
    check(!manifest.browser_specific_settings, `${dirName}: Chrome 版不应含 browser_specific_settings`);
  }

  // 源码包可加载性：仓库 dist 的 manifest 不得声明未提交的图标 PNG
  // （二进制不进仓库，声明缺失文件会被 Chrome/Edge 拒绝加载）；
  // manifest 引用的每个文件都必须真实存在于 dist 中。
  check(!manifest.icons, `${dirName}: 仓库 manifest 不应声明 icons（图标由打包 zip 注入）`);
  check(!manifest.action?.default_icon, `${dirName}: 仓库 manifest 不应声明 action.default_icon`);
  const referenced = [
    manifest.action?.default_popup,
    manifest.background?.service_worker,
    ...(manifest.background?.scripts ?? []),
    ...(manifest.content_scripts ?? []).flatMap((s) => s.js ?? []),
    ...Object.values(manifest.icons ?? {}),
    ...Object.values(manifest.action?.default_icon ?? {}),
  ].filter(Boolean);
  for (const f of referenced) {
    check(existsSync(path.join(dir, f)), `${dirName}/${f} 被 manifest 引用但缺失（源码包将无法加载）`);
  }
  for (const f of ["content.js", "popup.js", "background.js", "popup.html"]) {
    check(existsSync(path.join(dir, f)), `${dirName}/${f} 缺失`);
  }
  // MV3 禁止远程代码：产物不应出现远程 script 引用
  for (const f of ["content.js", "popup.js", "background.js", "popup.html"]) {
    const text = await readFile(path.join(dir, f), "utf8");
    check(!/src\s*=\s*["']https?:\/\//.test(text), `${dirName}/${f} 含远程脚本引用`);
    check(!/\beval\s*\(/.test(text), `${dirName}/${f} 含 eval`);
  }
}

check(SITE_ADAPTERS.length === 7, `站点适配器应为 7 个，实际 ${SITE_ADAPTERS.length}`);

if (errors.length) {
  console.error(`validate FAILED (${errors.length}):`);
  for (const e of errors) console.error(" - " + e);
  process.exit(1);
}
console.log(`validate OK: manifest 合法，版本 ${pkg.version} 同步，权限仅 storage+contextMenus+scripting + ${ALL_MATCHES.length} 条站点 host + optional https 任意站点（用户申请），7 站点适配器齐全`);
