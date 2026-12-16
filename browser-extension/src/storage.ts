// storage.ts — chrome.storage.local / browser.storage.local 兼容封装。
//
// core 的 Store/bootstrapState 依赖同步 StorageLike（localStorage 语义），
// 扩展存储是异步的。适配方式：启动时把 storage.local 全量载入内存镜像，
// getItem 同步读镜像；setItem 先写镜像再异步落盘（写失败经 onError 如实上报，
// 不假装已保存）。storage.onChanged 把其他标签页/弹窗的写入同步回镜像，
// 上层据 revision 决定是否 reload（与 DSH 版多标签冲突口径一致）。
import type { StorageLike } from "../../src/core/store.ts";

/** 归一化后的异步存储接口（Chrome / Firefox 共用） */
export interface ExtStorageApi {
  getAll(): Promise<Record<string, any>>;
  set(items: Record<string, any>): Promise<void>;
  remove(keys: string[]): Promise<void>;
  onChanged(cb: (changes: Record<string, { newValue?: any; oldValue?: any }>) => void): void;
}

/**
 * 取得扩展存储 API：Firefox 优先 browser.*（Promise 原生），
 * Chrome 用 chrome.*（MV3 起同样返回 Promise；老版本回调式做兼容兜底）。
 */
export function extStorageApi(): ExtStorageApi | null {
  const g: any = globalThis as any;
  const ns = g.browser?.storage?.local ? g.browser : g.chrome?.storage?.local ? g.chrome : null;
  if (!ns) return null;
  const area = ns.storage.local;
  const call = (fn: (...args: any[]) => any, ...args: any[]): Promise<any> =>
    new Promise((resolve, reject) => {
      try {
        const maybePromise = fn.call(area, ...args, (result: any) => {
          const err = ns.runtime?.lastError;
          if (err) reject(new Error(err.message || "STORAGE_ERROR"));
          else resolve(result);
        });
        // MV3 Promise 式：返回值是 Promise 时以它为准（回调不会再触发）
        if (maybePromise && typeof maybePromise.then === "function") {
          maybePromise.then(resolve, reject);
        }
      } catch (e) {
        reject(e);
      }
    });
  return {
    getAll: () => call(area.get, null).then((r) => (r && typeof r === "object" ? r : {})),
    set: (items) => call(area.set, items).then(() => undefined),
    remove: (keys) => call(area.remove, keys).then(() => undefined),
    onChanged: (cb) => {
      try {
        ns.storage.onChanged.addListener((changes: any, areaName: string) => {
          if (areaName === "local") cb(changes || {});
        });
      } catch {
        /* 监听不可用时静默：本页镜像仍可用，只是跨页同步失效 */
      }
    },
  };
}

/** 同步镜像：实现 core 的 StorageLike，异步落盘到扩展存储 */
export class ExtStorageMirror implements StorageLike {
  private map = new Map<string, string>();
  private api: ExtStorageApi;
  private externalListeners = new Set<(key: string) => void>();
  private pending = new Set<Promise<void>>();
  /** 最近一次落盘失败（上层 Toast 用）；成功后清零 */
  lastError: string | null = null;
  onError: ((message: string) => void) | null = null;

  private constructor(api: ExtStorageApi) {
    this.api = api;
  }

  /** 全量载入镜像并开始监听跨页变更。非字符串值（理论上不存在）忽略，保护 core 的 JSON 解析口径 */
  static async load(api: ExtStorageApi): Promise<ExtStorageMirror> {
    const mirror = new ExtStorageMirror(api);
    const all = await api.getAll();
    for (const [k, v] of Object.entries(all || {})) {
      if (typeof v === "string") mirror.map.set(k, v);
    }
    api.onChanged((changes) => mirror.applyExternal(changes));
    return mirror;
  }

  getItem(k: string): string | null {
    return this.map.has(k) ? (this.map.get(k) as string) : null;
  }

  setItem(k: string, v: string): void {
    const value = String(v);
    if (this.map.get(k) === value) return;
    this.map.set(k, value);
    this.persist(() => this.api.set({ [k]: value }));
  }

  removeItem(k: string): void {
    if (!this.map.has(k)) return;
    this.map.delete(k);
    this.persist(() => this.api.remove([k]));
  }

  /** 其他页面（标签页/弹窗）写入时回调，参数为变化的键 */
  onExternalChange(cb: (key: string) => void): () => void {
    this.externalListeners.add(cb);
    return () => this.externalListeners.delete(cb);
  }

  private persist(op: () => Promise<void>): void {
    const task = op().then(
      () => {
        this.lastError = null;
      },
      (e: any) => {
        // 落盘失败：镜像已更新但磁盘没有，必须如实上报，不能假装保存成功
        this.lastError = String(e?.message || e || "STORAGE_ERROR");
        try {
          this.onError?.(this.lastError);
        } catch {
          /* 上报回调失败不影响存储层 */
        }
      },
    );
    this.pending.add(task);
    void task.finally(() => this.pending.delete(task));
  }

  /** 等全部异步落盘完成（background 存卡后防 service worker 提前休眠丢写） */
  async flush(): Promise<void> {
    while (this.pending.size) await Promise.all([...this.pending]);
  }

  private applyExternal(changes: Record<string, { newValue?: any }>): void {
    for (const [k, change] of Object.entries(changes || {})) {
      const next = change?.newValue;
      const current = this.map.get(k);
      if (typeof next === "string") {
        if (current === next) continue; // 自己写入的回声，忽略
        this.map.set(k, next);
      } else {
        if (!this.map.has(k)) continue;
        this.map.delete(k);
      }
      for (const fn of this.externalListeners) {
        try {
          fn(k);
        } catch {
          /* 监听方异常不阻断同步 */
        }
      }
    }
  }
}
