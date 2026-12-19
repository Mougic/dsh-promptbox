// github-sync.ts — 通过 GitHub Contents API 同步卡片快照（一个 JSON 文件）
//
// 流程：GET 远端文件（404=远端尚无文件）→ validateSyncSnapshot 清洗 →
// 与本地快照 merge → 合并内容与远端不同才 PUT（带 sha 防覆盖他人新提交），
// 相同则不推。Token 只放 Authorization 头，绝不进 URL、请求体与同步数据。
import {
  SYNC_SCHEMA_VERSION,
  mergeSyncSnapshots,
  snapshotContentHash,
  syncFailureMessage,
  validateSyncSnapshot,
  type SyncSnapshot,
  type SyncStage,
} from "./sync.ts";

export interface GithubSyncConfig {
  owner: string;
  repo: string;
  branch?: string;
  path?: string;
  token: string;
}

const GITHUB_API = "https://api.github.com";

type SyncError = Error & { stage: SyncStage; code?: number | string };

function syncError(stage: SyncStage, code?: number | string): SyncError {
  const err = new Error(syncFailureMessage(stage, code)) as SyncError;
  err.stage = stage;
  if (code !== undefined) err.code = code;
  return err;
}

/** HTTP 状态归阶段：401/403 一律 auth，其余归当前操作阶段。 */
function stageForStatus(status: number, fallback: SyncStage): SyncStage {
  return status === 401 || status === 403 ? "auth" : fallback;
}

// ---------- base64 UTF-8（浏览器/Node 通用，不依赖 Buffer） ----------

function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function decodeBase64Utf8(base64: string): string {
  const binary = atob(base64.replace(/\s+/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

/**
 * 与 GitHub 仓库里的同步文件做一次 pull-merge-push。
 * 返回合并后的快照（调用方用 applySyncSnapshot 写回本地）与是否实际推送。
 * 失败抛带 stage 属性的 Error（stage: auth/pull/push，401/403=auth），
 * message 为分阶段中文原因。fetchFn 可注入便于测试。
 */
export async function syncWithGithub(opts: {
  config: GithubSyncConfig;
  local: SyncSnapshot;
  fetchFn?: typeof fetch;
}): Promise<{ snapshot: SyncSnapshot; pushed: boolean }> {
  const { config } = opts;
  const fetchFn = opts.fetchFn ?? fetch;
  const owner = typeof config?.owner === "string" ? config.owner.trim() : "";
  const repo = typeof config?.repo === "string" ? config.repo.trim() : "";
  const branch = typeof config?.branch === "string" && config.branch.trim() ? config.branch.trim() : "main";
  const path = typeof config?.path === "string" && config.path.trim() ? config.path.trim() : "cards.json";
  const token = typeof config?.token === "string" ? config.token.trim() : "";
  if (!owner || !repo || !token) throw syncError("auth");

  // 本地快照先清洗：即使调用方误带 Token 等字段，也绝不推送出去
  const local = validateSyncSnapshot(opts.local);
  if (!local) throw syncError("merge", "invalid-local");

  const encodedPath = path.split("/").map(encodeURIComponent).join("/");
  const contentsUrl =
    `${GITHUB_API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}` +
    `/contents/${encodedPath}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };

  // ---- pull ----
  let remote: SyncSnapshot | null = null;
  let remoteSha: string | undefined;
  let getRes: any;
  try {
    getRes = await fetchFn(`${contentsUrl}?ref=${encodeURIComponent(branch)}`, {
      method: "GET",
      headers,
    });
  } catch (e: any) {
    // background 中转已分类的码（预检被拦/后台未响应）原样透传，不降级成含糊 network
    const code = String(e?.code || e?.message || "");
    throw syncError("pull", ["PREFLIGHT_FAILED", "CORS_BLOCKED", "BACKGROUND_UNAVAILABLE"].includes(code) ? code : "network");
  }

  if (getRes.status === 404) {
    remote = null; // 远端尚无同步文件，稍后创建
  } else if (getRes.status >= 200 && getRes.status < 300) {
    let body: any;
    try {
      body = await getRes.json();
    } catch {
      throw syncError("pull", "invalid-remote");
    }
    if (typeof body?.sha === "string" && body.sha) remoteSha = body.sha;
    let contentBase64 = typeof body?.content === "string" && body.encoding === "base64"
      ? body.content : "";
    if (!contentBase64) {
      // contents GET 对 >1MB 文件不返 content（encoding=none）：改走 blobs API（上限 100MB），
      // 不再误报「远端数据无效」；blobs 也拿不到才报明确的大文件文案。
      if (!remoteSha) throw syncError("pull", "invalid-remote");
      let blobRes: any;
      try {
        blobRes = await fetchFn(
          `${GITHUB_API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}` +
          `/git/blobs/${encodeURIComponent(remoteSha)}`,
          { method: "GET", headers },
        );
      } catch (e: any) {
        const code = String(e?.code || e?.message || "");
        throw syncError("pull", ["PREFLIGHT_FAILED", "CORS_BLOCKED", "BACKGROUND_UNAVAILABLE"].includes(code) ? code : "network");
      }
      if (!(blobRes.status >= 200 && blobRes.status < 300)) {
        throw syncError(stageForStatus(blobRes.status, "pull"), blobRes.status);
      }
      const blob = await blobRes.json().catch(() => null);
      if (!blob || typeof blob.content !== "string" || blob.encoding !== "base64" || !blob.content) {
        throw syncError("pull", "remote-too-large");
      }
      contentBase64 = blob.content;
    }
    let parsed: any;
    try {
      parsed = JSON.parse(decodeBase64Utf8(contentBase64));
    } catch {
      throw syncError("pull", "invalid-remote");
    }
    remote = validateSyncSnapshot(parsed);
    if (!remote) throw syncError("pull", "invalid-remote");
  } else {
    throw syncError(stageForStatus(getRes.status, "pull"), getRes.status);
  }

  // ---- merge ----
  const remoteOrEmpty: SyncSnapshot = remote ?? {
    schemaVersion: SYNC_SCHEMA_VERSION,
    exportedAt: 0,
    deviceId: "",
    categories: [],
    cards: [],
  };
  const merged = mergeSyncSnapshots(local, remoteOrEmpty);

  // ---- push（内容无变化不推） ----
  if (snapshotContentHash(merged) === snapshotContentHash(remoteOrEmpty)) {
    return { snapshot: merged, pushed: false };
  }

  // 紧凑 JSON（不美化）：1000 卡实测省约 16% 体积，推迟触顶 contents 上限
  const mergedJson = JSON.stringify(merged);
  if (mergedJson.length > 90 * 1024 * 1024) throw syncError("push", "remote-too-large");
  const putBody: Record<string, any> = {
    message: `PromptBox sync ${new Date().toISOString()}`,
    content: encodeBase64Utf8(mergedJson),
    branch,
  };
  if (remoteSha) putBody.sha = remoteSha;

  let putRes: any;
  try {
    putRes = await fetchFn(contentsUrl, {
      method: "PUT",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(putBody),
    });
  } catch (e: any) {
    const code = String(e?.code || e?.message || "");
    throw syncError("push", ["PREFLIGHT_FAILED", "CORS_BLOCKED", "BACKGROUND_UNAVAILABLE"].includes(code) ? code : "network");
  }
  if (!(putRes.status >= 200 && putRes.status < 300)) {
    throw syncError(stageForStatus(putRes.status, "push"), putRes.status);
  }
  return { snapshot: merged, pushed: true };
}
