// scripts/verify-sync-manifest.mjs — 独立仓镜像校验：SYNC-MANIFEST.json 中每文件
// sha256/字节数与实际一致、清单版本与 package.json 一致。独立仓 CI 运行；
// 主仓 browser-extension/ 下无 SYNC-MANIFEST.json 时直接报错（它只存在于镜像仓）。
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(await readFile(path.join(root, "SYNC-MANIFEST.json"), "utf8"));
const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
let bad = 0;
if (manifest.version !== pkg.version) {
  console.error(`版本不一致：SYNC-MANIFEST ${manifest.version} != package.json ${pkg.version}`);
  bad++;
}
for (const f of manifest.files) {
  let buf;
  try {
    buf = await readFile(path.join(root, f.target));
  } catch {
    console.error(`缺失：${f.target}`);
    bad++;
    continue;
  }
  const sha = createHash("sha256").update(buf).digest("hex");
  if (sha !== f.sha256 || buf.length !== f.bytes) {
    console.error(`哈希不一致（镜像被直接改过？请改主仓后重新同步）：${f.target}`);
    bad++;
  }
}
if (bad) {
  console.error(`verify-sync-manifest 失败：${bad} 项`);
  process.exit(1);
}
console.log(`verify-sync-manifest OK：v${manifest.version}，${manifest.files.length} 文件哈希一致`);
