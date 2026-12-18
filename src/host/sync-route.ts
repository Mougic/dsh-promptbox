// sync-route.ts — host 半体：PromptBox 卡片同步的本地接口。
// 三条路由：
//   local     DSH 客户端同源读写合并快照（loopback guard，同润色/邮件口径）
//   pair      DSH 客户端生成 6 位配对码（内存、5 分钟有效，不落盘）
//   extension 浏览器扩展跨源：配对码换 token，之后 Bearer token 读写合并快照
// 存储 ~/.dsh/promptbox-sync.json（0600，目录 0700）：只存 token 的 sha256 hash
// 与合并后的快照，原始 token 只在配对成功那一次响应里出现。
// 错误只回固定 code，不泄漏内部 message；响应 no-store。
import type { IncomingMessage, ServerResponse } from "node:http";
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import {
  SYNC_SCHEMA_VERSION,
  mergeSyncSnapshots,
  validateSyncSnapshot,
} from "../core/sync.ts";
import {
  guardRequest,
  isLoopbackAddress,
  isLoopbackHostHeader,
  readJsonBody,
  sendBodyError,
  sendJson,
} from "./http-guard.ts";
import { resolveService } from "./polish-route.ts";

export { SYNC_SCHEMA_VERSION };

export const SYNC_LOCAL_PATH = "/promptbox/sync/local";
export const SYNC_PAIR_PATH = "/promptbox/sync/pair";
export const SYNC_EXT_PATH = "/promptbox/sync/extension";

/** 快照 body 上限 4MB（卡片库 JSON，远超润色/邮件的上限） */
export const SYNC_MAX_BODY = 4 * 1024 * 1024;
/** 配对码有效期 5 分钟 */
export const SYNC_PAIR_TTL_MS = 5 * 60 * 1000;

type SyncSnapshot = NonNullable<ReturnType<typeof validateSyncSnapshot>>;
type Handler = (req: IncomingMessage, res: ServerResponse) => Promise<void>;

export interface SyncRouteInstallResult {
  registered: boolean;
  reason?: string;
  dispose?: () => void;
}

export interface SyncHandlers {
  local: Handler;
  pair: Handler;
  extension: Handler;
}

interface SyncStore {
  tokenHash?: string;
  snapshot?: SyncSnapshot;
}

/** 注册三条同步路由；宿主没有 webServer 服务时安静跳过（模式同 installMailRoute）。 */
export function installSyncRoute(ctx: any): SyncRouteInstallResult {
  const server = resolveService(ctx, "webServer");
  if (!server || typeof server.register !== "function") {
    return { registered: false, reason: "NO_WEB_SERVER" };
  }
  // 三条路由共用同一组 handler：配对码状态在 pair 与 extension 之间共享
  const handlers = createSyncHandlers();
  const disposers: (() => void)[] = [];
  try {
    for (const route of [
      { path: SYNC_LOCAL_PATH, handler: handlers.local },
      { path: SYNC_PAIR_PATH, handler: handlers.pair },
      { path: SYNC_EXT_PATH, handler: handlers.extension },
    ]) {
      const dispose = server.register({ kind: "exact", path: route.path, handler: route.handler });
      if (typeof dispose === "function") disposers.push(dispose);
    }
    return {
      registered: true,
      dispose: () => {
        for (const dispose of disposers.splice(0)) {
          try { dispose(); } catch { /* 释放失败不影响卸载 */ }
        }
      },
    };
  } catch {
    // 部分注册成功后失败：回滚已注册的，避免留半套路由且重试时撞重复路径
    for (const dispose of disposers.splice(0)) {
      try { dispose(); } catch { /* 同上 */ }
    }
    return { registered: false, reason: "REGISTER_FAILED" };
  }
}

/**
 * 创建三条同步 handler。dir 可注入供测试（默认 ~/.dsh），
 * now 可注入供测试配对码过期（默认 Date.now，毫秒）。
 */
export function createSyncHandlers(opts?: { dir?: string; now?: () => number }): SyncHandlers {
  const dir = opts?.dir ?? path.join(homedir(), ".dsh");
  const now = opts?.now ?? Date.now;
  const file = path.join(dir, "promptbox-sync.json");

  // 配对码只存内存：新码覆盖旧码，换 token 成功后作废，进程重启即失效
  let pairState: { code: string; expiresAt: number } | null = null;

  // 存储的读-改-写串行化：local / extension 并发 POST 合并、配对换 token
  // 都走同一把锁，避免互相覆盖 tokenHash 或丢合并结果
  let queue: Promise<unknown> = Promise.resolve();
  function withLock<T>(work: () => Promise<T>): Promise<T> {
    const run = queue.then(work);
    queue = run.then(() => undefined, () => undefined);
    return run;
  }

  async function readStore(): Promise<SyncStore> {
    try {
      const parsed = JSON.parse(await readFile(file, "utf8"));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
      const store: SyncStore = {};
      if (typeof parsed.tokenHash === "string" && /^[0-9a-f]{64}$/i.test(parsed.tokenHash)) {
        store.tokenHash = parsed.tokenHash.toLowerCase();
      }
      if (parsed.snapshot !== undefined) {
        // 落盘快照读回时再清洗一遍：文件被手改塞进的字段不进响应
        const snapshot = validateSyncSnapshot(parsed.snapshot);
        if (snapshot) store.snapshot = snapshot;
      }
      return store;
    } catch {
      return {};
    }
  }

  async function writeStore(store: SyncStore): Promise<boolean> {
    const tmp = path.join(dir, `.promptbox-sync.json.${process.pid}.${randomBytes(6).toString("hex")}.tmp`);
    try {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await chmod(dir, 0o700).catch(() => undefined);
      // 先写临时文件再 rename：读方永远看到完整旧版或完整新版
      await writeFile(tmp, JSON.stringify(store, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
      await chmod(tmp, 0o600).catch(() => undefined);
      await rename(tmp, file);
      await chmod(file, 0o600).catch(() => undefined);
      return true;
    } catch {
      await rm(tmp, { force: true }).catch(() => undefined);
      return false;
    }
  }

  /** 锁内调用：incoming 与存储快照合并后落盘，返回合并结果；写失败返回 null */
  async function mergeAndStore(store: SyncStore, incoming: SyncSnapshot): Promise<SyncSnapshot | null> {
    const merged = store.snapshot ? mergeSyncSnapshots(store.snapshot, incoming) : incoming;
    const ok = await writeStore({ ...store, snapshot: merged });
    return ok ? merged : null;
  }

  // ---------- local：DSH 客户端同源 ----------

  const local: Handler = async (req, res) => {
    try {
      const method = (req.method || "").toUpperCase();
      const guard = guardRequest(req, method === "GET" ? "GET" : "POST", SYNC_MAX_BODY);
      if (guard) return sendJson(res, guard.status, { code: guard.code });

      if (method === "GET") {
        const store = await readStore();
        return sendJson(res, 200, { ok: true, snapshot: store.snapshot ?? null });
      }

      let raw: any;
      try {
        raw = await readJsonBody(req, SYNC_MAX_BODY);
      } catch (error: any) {
        return sendBodyError(res, error);
      }
      const incoming = validateSyncSnapshot(raw?.snapshot);
      if (!incoming) return sendJson(res, 400, { code: "BAD_SNAPSHOT" });

      const merged = await withLock(async () => mergeAndStore(await readStore(), incoming));
      if (!merged) return sendJson(res, 500, { code: "SYNC_WRITE_FAILED" });
      return sendJson(res, 200, { ok: true, snapshot: merged });
    } catch {
      return sendJson(res, 500, { code: "SYNC_FAILED" });
    }
  };

  // ---------- pair：生成配对码 ----------

  const pair: Handler = async (req, res) => {
    try {
      const guard = guardRequest(req, "POST", SYNC_MAX_BODY);
      if (guard) return sendJson(res, guard.status, { code: guard.code });

      const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
      const expiresAt = now() + SYNC_PAIR_TTL_MS;
      pairState = { code, expiresAt }; // 新码覆盖旧码
      return sendJson(res, 200, { ok: true, code, expiresAt });
    } catch {
      return sendJson(res, 500, { code: "SYNC_FAILED" });
    }
  };

  // ---------- extension：浏览器扩展跨源 ----------

  const extension: Handler = async (req, res) => {
    try {
      const method = (req.method || "").toUpperCase();
      // 跨源也只服务本机：remoteAddress 与 Host 仍必须是 loopback（挡 DNS rebinding）
      if (!isLoopbackAddress(req.socket?.remoteAddress) || !isLoopbackHostHeader(req.headers?.host)) {
        return sendJson(res, 403, { code: "FORBIDDEN" });
      }
      const origin = typeof req.headers?.origin === "string" ? req.headers.origin : "";
      if (!isExtensionOrigin(origin)) {
        // 非扩展 Origin：不给任何 CORS 头，GET/POST/OPTIONS 一律 403
        return sendJson(res, 403, { code: "FORBIDDEN_ORIGIN" });
      }
      setCorsHeaders(res, origin);

      if (method === "OPTIONS") {
        res.statusCode = 204;
        res.setHeader("Cache-Control", "no-store");
        res.end();
        return;
      }
      if (method !== "GET" && method !== "POST") {
        return sendJson(res, 405, { code: "METHOD_NOT_ALLOWED" });
      }
      const len = Number(req.headers?.["content-length"] ?? 0);
      if (Number.isFinite(len) && len > SYNC_MAX_BODY) {
        return sendJson(res, 413, { code: "BODY_TOO_LARGE" });
      }

      const authorization = typeof req.headers?.authorization === "string"
        ? req.headers.authorization.trim()
        : "";

      if (method === "GET") {
        if (!authorization) return sendJson(res, 401, { code: "BAD_TOKEN" });
        const store = await readStore();
        if (!tokenMatches(authorization, store.tokenHash)) {
          return sendJson(res, 401, { code: "BAD_TOKEN" });
        }
        return sendJson(res, 200, { ok: true, snapshot: store.snapshot ?? null });
      }

      let raw: any;
      try {
        raw = await readJsonBody(req, SYNC_MAX_BODY);
      } catch (error: any) {
        return sendBodyError(res, error);
      }

      // 配对换 token 与带 token 合并都进锁：与 local 合并、重新配对互斥
      const outcome = await withLock(async (): Promise<{ status: number; body: any }> => {
        if (!authorization) {
          // 无 Authorization 的 POST 只做配对码兑换
          if (!pairCodeMatches(raw?.code, pairState, now())) {
            return { status: 401, body: { code: "BAD_PAIR_CODE" } };
          }
          const token = randomBytes(32).toString("hex");
          const store = await readStore();
          const ok = await writeStore({ ...store, tokenHash: hashToken(token) });
          if (!ok) return { status: 500, body: { code: "SYNC_WRITE_FAILED" } };
          pairState = null; // 配对码用过即作废（新 token 同时使旧 token 失效）
          return { status: 200, body: { ok: true, token } };
        }

        const store = await readStore();
        if (!tokenMatches(authorization, store.tokenHash)) {
          return { status: 401, body: { code: "BAD_TOKEN" } };
        }
        const incoming = validateSyncSnapshot(raw?.snapshot);
        if (!incoming) return { status: 400, body: { code: "BAD_SNAPSHOT" } };
        const merged = await mergeAndStore(store, incoming);
        if (!merged) return { status: 500, body: { code: "SYNC_WRITE_FAILED" } };
        return { status: 200, body: { ok: true, snapshot: merged } };
      });
      return sendJson(res, outcome.status, outcome.body);
    } catch {
      return sendJson(res, 500, { code: "SYNC_FAILED" });
    }
  };

  return { local, pair, extension };
}

// ---------- 公共 ----------

/** 仅浏览器扩展的 Origin 放行 CORS；要求是干净的 scheme://host 形态，不反射杂串 */
function isExtensionOrigin(origin: string): boolean {
  if (!origin.startsWith("chrome-extension://") && !origin.startsWith("moz-extension://")) return false;
  try {
    const url = new URL(origin);
    return url.host.length > 0 && origin === `${url.protocol}//${url.host}`;
  } catch {
    return false;
  }
}

function setCorsHeaders(res: ServerResponse, origin: string): void {
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Authorization,Content-Type");
  // 扩展页 fetch 本机 loopback 属于 Private Network Access，预检必须显式放行
  res.setHeader("Access-Control-Allow-Private-Network", "true");
  res.setHeader("Vary", "Origin");
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Authorization: Bearer <token> 与存储 hash 定长比对；无存储 token 一律不通过 */
function tokenMatches(authorization: string, storedHash?: string): boolean {
  if (!storedHash) return false;
  const match = /^Bearer\s+(.+)$/i.exec(authorization);
  if (!match) return false;
  const actual = Buffer.from(hashToken(match[1].trim()), "hex");
  const expected = Buffer.from(storedHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function pairCodeMatches(
  code: unknown,
  pairState: { code: string; expiresAt: number } | null,
  at: number,
): boolean {
  if (!pairState || at >= pairState.expiresAt) return false;
  if (typeof code !== "string") return false;
  const actual = Buffer.from(code);
  const expected = Buffer.from(pairState.code);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
