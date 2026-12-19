// sync-route.ts — host 半体：PromptBox 卡片同步的本地接口。
// 四条路由：
//   local     DSH 客户端同源读写合并快照（loopback guard，同润色/邮件口径）
//   pair      DSH 客户端生成 6 位配对码（内存、5 分钟有效、5 次输错作废+延迟限速）
//   unpair    DSH 客户端吊销已配对 token（host 侧立即失效）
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
  snapshotContentHash,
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
export const SYNC_UNPAIR_PATH = "/promptbox/sync/unpair";

/** 快照 body 上限 16MB（仅 loopback；1000 卡紧凑 JSON 约 0.55MB） */
export const SYNC_MAX_BODY = 16 * 1024 * 1024;
/** 配对码有效期 5 分钟 */
export const SYNC_PAIR_TTL_MS = 5 * 60 * 1000;
/** 配对码输错上限：达到即作废并锁定兑换 60 秒 */
export const SYNC_PAIR_MAX_ATTEMPTS = 5;
export const SYNC_PAIR_LOCK_MS = 60 * 1000;
/** 配对 token 有效期 180 天，过期需重新配对 */
export const SYNC_TOKEN_TTL_MS = 180 * 24 * 3600 * 1000;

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
  unpair: Handler;
  extension: Handler;
}

interface SyncStore {
  tokenHash?: string;
  tokenIssuedAt?: number;
  tokenExpiresAt?: number;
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
      { path: SYNC_UNPAIR_PATH, handler: handlers.unpair },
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
export function createSyncHandlers(opts?: {
  dir?: string;
  now?: () => number;
  /** 配对失败延迟（测试注入免等待）；默认真实 setTimeout */
  sleep?: (ms: number) => Promise<void>;
}): SyncHandlers {
  const dir = opts?.dir ?? path.join(homedir(), ".dsh");
  const now = opts?.now ?? Date.now;
  const sleep = opts?.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const file = path.join(dir, "promptbox-sync.json");

  // 配对码只存内存：新码覆盖旧码，换 token 成功后作废，进程重启即失效。
  // 输错计数随码走；无码时的乱猜单独计数，5 次同样锁定兑换。
  let pairState: { code: string; expiresAt: number; attempts: number } | null = null;
  let pairFailures = { count: 0, windowStart: 0 };
  let pairLockUntil = 0;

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
        if (Number.isFinite(parsed.tokenIssuedAt)) store.tokenIssuedAt = parsed.tokenIssuedAt;
        if (Number.isFinite(parsed.tokenExpiresAt)) store.tokenExpiresAt = parsed.tokenExpiresAt;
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
    const merged = store.snapshot ? mergeSyncSnapshots(store.snapshot, incoming, now()) : incoming;
    const next: SyncStore = { ...store, snapshot: merged };
    // 旧版 token 无过期字段：首次写盘时补 180 天期限（迁移安全，不立即失效）
    if (next.tokenHash && !next.tokenExpiresAt) {
      next.tokenIssuedAt = now();
      next.tokenExpiresAt = now() + SYNC_TOKEN_TTL_MS;
    }
    const ok = await writeStore(next);
    return ok ? merged : null;
  }

  /** 哈希探活裁决：无变更短路、仅 host 变了直接下发、否则要求全量 */
  function probeOutcome(store: SyncStore, raw: any): { status: number; body: any } | null {
    if (typeof raw?.snapshotHash !== "string" || raw.snapshot !== undefined) return null;
    const storedHash = store.snapshot ? snapshotContentHash(store.snapshot) : "";
    const baseHash = typeof raw.baseHash === "string" ? raw.baseHash : "";
    if (storedHash && raw.snapshotHash === storedHash) {
      return { status: 200, body: { ok: true, unchanged: true, snapshotHash: storedHash } };
    }
    if (baseHash && raw.snapshotHash === baseHash && storedHash && storedHash !== baseHash) {
      return { status: 200, body: { ok: true, snapshot: store.snapshot, snapshotHash: storedHash } };
    }
    return { status: 200, body: { ok: true, needSnapshot: true, snapshotHash: storedHash } };
  }

  /** 全量合并响应：合并结果与客户端所发内容一致时只回哈希，不回全量 */
  function mergedOutcome(merged: SyncSnapshot, clientHash: unknown): { status: number; body: any } {
    const hash = snapshotContentHash(merged);
    if (typeof clientHash === "string" && clientHash && clientHash === hash) {
      return { status: 200, body: { ok: true, unchanged: true, snapshotHash: hash } };
    }
    return { status: 200, body: { ok: true, snapshot: merged, snapshotHash: hash } };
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
      const outcome = await withLock(async (): Promise<{ status: number; body: any }> => {
        const store = await readStore();
        const probe = probeOutcome(store, raw);
        if (probe) return probe;
        const incoming = validateSyncSnapshot(raw?.snapshot, now());
        if (!incoming) return { status: 400, body: { code: "BAD_SNAPSHOT" } };
        const merged = await mergeAndStore(store, incoming);
        if (!merged) return { status: 500, body: { code: "SYNC_WRITE_FAILED" } };
        return mergedOutcome(merged, raw?.snapshotHash);
      });
      return sendJson(res, outcome.status, outcome.body);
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
      pairState = { code, expiresAt, attempts: 0 }; // 新码覆盖旧码并重置限速（生成端已过 loopback 守卫）
      pairFailures = { count: 0, windowStart: 0 };
      pairLockUntil = 0;
      return sendJson(res, 200, { ok: true, code, expiresAt });
    } catch {
      return sendJson(res, 500, { code: "SYNC_FAILED" });
    }
  };

  // ---------- unpair：DSH 侧吊销 token ----------

  const unpair: Handler = async (req, res) => {
    try {
      const guard = guardRequest(req, "POST", SYNC_MAX_BODY);
      if (guard) return sendJson(res, guard.status, { code: guard.code });
      const ok = await withLock(async () => {
        pairState = null;
        const store = await readStore();
        const { tokenHash: _h, tokenIssuedAt: _i, tokenExpiresAt: _e, ...rest } = store;
        return writeStore(rest);
      });
      if (!ok) return sendJson(res, 500, { code: "SYNC_WRITE_FAILED" });
      return sendJson(res, 200, { ok: true, unpaired: true });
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
        const auth = tokenAuthState(authorization, store, now());
        if (auth !== "ok") return sendJson(res, 401, { code: auth });
        return sendJson(res, 200, {
          ok: true,
          snapshot: store.snapshot ?? null,
          snapshotHash: store.snapshot ? snapshotContentHash(store.snapshot) : "",
        });
      }

      let raw: any;
      try {
        raw = await readJsonBody(req, SYNC_MAX_BODY);
      } catch (error: any) {
        return sendBodyError(res, error);
      }

      // 配对换 token 与带 token 合并都进锁：与 local 合并、重新配对互斥。
      // 失败延迟在锁外执行，避免限速睡眠堵住正常同步。
      const outcome = await withLock(async (): Promise<{ status: number; body: any; delayMs?: number }> => {
        if (!authorization) {
          const at = now();
          if (at < pairLockUntil) {
            return {
              status: 429,
              body: { code: "PAIR_RATE_LIMITED", retryAfterMs: pairLockUntil - at },
            };
          }
          if (!pairCodeMatches(raw?.code, pairState, at)) {
            let attempts: number;
            if (pairState && at < pairState.expiresAt) {
              pairState.attempts += 1;
              attempts = pairState.attempts;
            } else {
              if (at - pairFailures.windowStart > SYNC_PAIR_TTL_MS) {
                pairFailures = { count: 0, windowStart: at };
              }
              pairFailures.count += 1;
              attempts = pairFailures.count;
            }
            const delayMs = Math.min(100 * 2 ** (attempts - 1), 1600);
            if (attempts >= SYNC_PAIR_MAX_ATTEMPTS) {
              pairState = null;
              pairLockUntil = at + SYNC_PAIR_LOCK_MS;
              return {
                status: 429,
                body: { code: "PAIR_RATE_LIMITED", retryAfterMs: SYNC_PAIR_LOCK_MS },
                delayMs,
              };
            }
            return { status: 401, body: { code: "BAD_PAIR_CODE" }, delayMs };
          }
          const token = randomBytes(32).toString("hex");
          const store = await readStore();
          const tokenExpiresAt = at + SYNC_TOKEN_TTL_MS;
          const ok = await writeStore({
            ...store,
            tokenHash: hashToken(token),
            tokenIssuedAt: at,
            tokenExpiresAt,
          });
          if (!ok) return { status: 500, body: { code: "SYNC_WRITE_FAILED" } };
          pairState = null;
          pairFailures = { count: 0, windowStart: 0 };
          return { status: 200, body: { ok: true, token, tokenExpiresAt } };
        }

        const store = await readStore();
        const auth = tokenAuthState(authorization, store, now());
        if (auth !== "ok") return { status: 401, body: { code: auth } };
        if (raw?.action === "unpair") {
          const { tokenHash: _h, tokenIssuedAt: _i, tokenExpiresAt: _e, ...rest } = store;
          const ok = await writeStore(rest);
          if (!ok) return { status: 500, body: { code: "SYNC_WRITE_FAILED" } };
          return { status: 200, body: { ok: true, unpaired: true } };
        }
        const probe = probeOutcome(store, raw);
        if (probe) return probe;
        const incoming = validateSyncSnapshot(raw?.snapshot, now());
        if (!incoming) return { status: 400, body: { code: "BAD_SNAPSHOT" } };
        const merged = await mergeAndStore(store, incoming);
        if (!merged) return { status: 500, body: { code: "SYNC_WRITE_FAILED" } };
        return mergedOutcome(merged, raw?.snapshotHash);
      });
      if (outcome.delayMs) await sleep(outcome.delayMs);
      return sendJson(res, outcome.status, outcome.body);
    } catch {
      return sendJson(res, 500, { code: "SYNC_FAILED" });
    }
  };

  return { local, pair, unpair, extension };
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

/** token 校验三态：ok / BAD_TOKEN（不匹配或已吊销）/ TOKEN_EXPIRED（匹配但过期） */
function tokenAuthState(
  authorization: string,
  store: { tokenHash?: string; tokenExpiresAt?: number },
  at: number,
): "ok" | "BAD_TOKEN" | "TOKEN_EXPIRED" {
  if (!tokenMatches(authorization, store.tokenHash)) return "BAD_TOKEN";
  if (store.tokenExpiresAt && at >= store.tokenExpiresAt) return "TOKEN_EXPIRED";
  return "ok";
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
