// ext-store.ts — 扩展数据层装配：扩展存储镜像 → core bootstrapState。
// 首装（存储主键不存在）由 core seedPresets 注入 35 张预置，与 DSH 插件同口径；
// 老数据不注入、不复活已删预置。跨页变更经镜像同步，revision 更新时 reload。
import { bootstrapState } from "../../src/core/bootstrap.ts";
import { KEYS, type Store } from "../../src/core/store.ts";
import { ExtStorageMirror, extStorageApi } from "./storage.ts";

export interface ExtStoreHandle {
  store: Store;
  mirror: ExtStorageMirror;
  /** 本次启动是否为首装并注入了预置 */
  seeded: boolean;
  /** 注册外部变更回调（其他标签页/弹窗改了数据且已 reload 后触发） */
  onExternalReload(cb: () => void): void;
}

export async function initExtStore(): Promise<ExtStoreHandle> {
  const api = extStorageApi();
  if (!api) throw new Error("EXT_STORAGE_UNAVAILABLE");
  const mirror = await ExtStorageMirror.load(api);
  const store = bootstrapState(mirror);
  const reloadListeners = new Set<() => void>();

  mirror.onExternalChange((key) => {
    if (key !== KEYS.state) return;
    // 只接受 revision 更新的外部状态，避免旧页面覆盖新数据（core 冲突口径）
    try {
      const raw = mirror.getItem(KEYS.state);
      const external = raw ? JSON.parse(raw) : null;
      if (external && typeof external.revision === "number" && external.revision > store.state.revision) {
        if (store.reload()) {
          for (const fn of reloadListeners) {
            try {
              fn();
            } catch {
              /* 刷新回调失败不影响数据层 */
            }
          }
        }
      }
    } catch {
      /* 外部数据非法，忽略 */
    }
  });

  return {
    store,
    mirror,
    seeded: Boolean((store as any).presetInjected),
    onExternalReload: (cb) => {
      reloadListeners.add(cb);
    },
  };
}
