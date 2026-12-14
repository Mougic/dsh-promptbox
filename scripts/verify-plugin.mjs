// scripts/verify-plugin.mjs — 打包合规自检（无第三方依赖，CI 与本地共用）
// 覆盖 DSH 插件标准里最容易翻车的结构性问题：
//   manifest 指向不存在的产物、patch 未随包发布、三方 id 不一致、client 半体缺失。
import { readFile, readdir, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const problems = [];
const ok = [];
const fail = (msg) => problems.push(msg);
const pass = (msg) => ok.push(msg);

const exists = async (rel) => {
  try {
    await access(path.join(root, rel));
    return true;
  } catch {
    return false;
  }
};

const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));

// 1. manifest 基本形状
if (pkg.type !== "module") fail('package.json 必须 "type": "module"');
if (!pkg.dsh?.bundle?.patch) fail("缺少 dsh.bundle.patch（DSH 正是靠它判定“是否组合包”）");
else pass("已声明 dsh.bundle.patch");

// 2. patch 文件真实存在且是顶层数组
const patchRel = (pkg.dsh?.bundle?.patch || "").replace(/^\.\//, "");
if (patchRel && !(await exists(patchRel))) {
  fail(`dsh.bundle.patch 指向的文件不存在: ${patchRel}`);
} else if (patchRel) {
  const yml = await readFile(path.join(root, patchRel), "utf8");
  const body = yml
    .split("\n")
    .filter((l) => l.trim() && !l.trim().startsWith("#"))
    .join("\n");
  if (!body.trimStart().startsWith("- ")) fail(`${patchRel} 顶层必须是 YAML 数组`);
  if (!body.includes(pkg.name)) fail(`${patchRel} 的 insert 行未引用包名 ${pkg.name}`);
  else pass("patch 顶层数组 + 包名引用正确");
}

// 3. 入口产物存在，且不得指向 .ts
const entries = [];
if (pkg.main) entries.push(["main", pkg.main]);
for (const [key, val] of Object.entries(pkg.exports || {})) {
  const target = typeof val === "string" ? val : val?.default;
  if (target) entries.push([`exports["${key}"]`, target]);
}
for (const [label, target] of entries) {
  if (target.endsWith(".ts")) fail(`${label} 指向 TypeScript 源码 ${target}，loader 无法加载`);
  else if (!(await exists(target.replace(/^\.\//, "")))) fail(`${label} 指向不存在的文件 ${target}`);
}
if (!problems.length) pass("所有入口产物均存在");

// 4. client 半体：exports["./client"] + dsh.client.platform 必须成对
const hasClientExport = Boolean(pkg.exports?.["./client"]);
if (hasClientExport && pkg.dsh?.client?.platform !== "web") {
  fail('声明了 exports["./client"] 却没有 dsh.client.platform = "web"');
}
if (hasClientExport) {
  const clientFile = path.join(root, (pkg.exports["./client"].default || "").replace(/^\.\//, ""));
  try {
    const js = await readFile(clientFile, "utf8");
    if (!js.includes("__ModuleLoader__.load")) fail("client 产物缺少 window.__ModuleLoader__.load 包裹");
    else if (!js.includes(JSON.stringify(pkg.name))) fail("client 产物的模块 id 与包名不一致");
    else pass("client 半体：加载器包裹 + id 一致");
  } catch {
    fail(`client 产物不存在: ${pkg.exports["./client"].default}`);
  }
}

// 5. files 白名单必须覆盖 patch 与产物
const files = pkg.files || [];
if (!files.includes(patchRel)) fail(`files 未包含 ${patchRel}，发布后会缺文件`);
if (!files.some((f) => f === "lib" || f.startsWith("lib/"))) fail("files 未包含 lib 产物目录");
else pass("files 覆盖 patch 与产物");

// 6. README 安装命令与包名一致
const readme = await readFile(path.join(root, "README.md"), "utf8").catch(() => "");
if (readme && !readme.includes(pkg.name)) fail("README 未出现包名，安装命令可能与实际不符");
else if (readme) pass("README 安装命令与包名一致");

// 7. 文档引用的仓库内路径必须真实存在（历史缺陷：文档指向已删除/改名的文件）
const docFiles = ["README.md"];
for (const f of (await readdir(path.join(root, "docs")).catch(() => []))) {
  if (f.endsWith(".md")) docFiles.push(path.join("docs", f));
}
const refPattern = /\b(?:src|scripts|docs|lib)\/[\w\-.]+(?:\.(?:ts|mjs|js|json|yml|md))/g;
const missingRefs = new Set();
for (const rel of docFiles) {
  const text = await readFile(path.join(root, rel), "utf8").catch(() => "");
  for (const hit of text.match(refPattern) || []) {
    if (!(await exists(hit))) missingRefs.add(`${rel} → ${hit}`);
  }
}
if (missingRefs.size) fail(`文档引用了不存在的路径：${[...missingRefs].join("；")}`);
else pass("文档引用的仓库路径均存在");

// 8. CI 与 Node 版本约束（历史缺陷：无 workflow 却挂 CI 徽章；engines 与官方不一致）
if (!(await exists(".github/workflows/ci.yml"))) fail("缺少 .github/workflows/ci.yml（README 的 CI 徽章会失效）");
else pass("CI workflow 存在");
if (pkg.engines?.node !== "^22.19 || >=24") fail(`engines.node 为 ${pkg.engines?.node}，与官方要求 ^22.19 || >=24 不一致`);
else pass("engines.node 符合官方要求");

// 输出
for (const line of ok) console.log(`  ok   ${line}`);
for (const line of problems) console.error(`  FAIL ${line}`);
console.log(problems.length ? `\nverify-plugin: ${problems.length} 项不合格` : "\nverify-plugin: 全部通过");
process.exit(problems.length ? 1 : 0);
