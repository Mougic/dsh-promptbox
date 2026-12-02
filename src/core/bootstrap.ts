// bootstrap.ts — 启动装配（加载 → 迁移 → 预置注入 → 条件写回）
// 安全原则（规格 2.3/2.4）：
//   迁移失败保留旧键，绝不覆盖用户原始数据；
//   写盘失败（存储满）不阻断启动，降级只读；
//   数据无实质变化时不写盘，revision 不空转。
import { KEYS, Store, migrate, emptyState, normalizeCategories, type StorageLike } from "./store.ts";
import { mergePresets } from "./presets.ts";
import { loadUI } from "./prefs.ts";
import { PLUGIN_VERSION } from "./version.ts";

export { PLUGIN_VERSION };

export interface BootstrapResult extends Store {
  migrated: boolean;
  migrateFailed: boolean;
  storageFull: boolean;
  presetInjected: boolean;
  persistSuppressed: boolean;
}

/**
 * 一站式启动：返回就绪的 Store 实例。
 * 返回对象上带标记位供 UI 决定 Toast：
 *   migrated       本次执行了旧数据迁移
 *   migrateFailed  迁移失败（旧键已保留到 v0.backup，主键未动）
 *   storageFull    写盘失败，store 处于只读态
 *   presetInjected 本次有预置变化（首装或升级）才写盘
 */
export function bootstrapState(storage: StorageLike, opts: { pluginVersion?: number } = {}): BootstrapResult {
  const raw = storage.getItem(KEYS.state);
  let state = Store.load(storage);
  let migrateFailed = false;
  let migrated = false;
  let presetInjected = false;

  if (!state) {
    // 主键存在但无法解析为新结构：可能是旧结构或损坏数据
    if (raw) {
      // 先把原始内容保全到备份键（无论后续迁移成败，原始数据不丢）
      try {
        if (!storage.getItem(KEYS.v0Backup)) storage.setItem(KEYS.v0Backup, raw);
      } catch {
        /* 备份失败不阻断 */
      }
      const m = migrate(raw, storage);
      if (m) {
        state = m;
        migrated = true;
      } else {
        // 迁移失败：主键保持原样（不写回空状态），以空库启动
        migrateFailed = true;
        state = emptyState();
      }
    } else {
      state = emptyState();
    }
  }

  // 分类归一化：清理空名/重复 id，补齐内置分类（幂等；有改动即触发写盘）
  normalizeCategories(state);

  const before = JSON.stringify(state);
  const result = mergePresets(state, opts.pluginVersion ?? PLUGIN_VERSION);
  state = result.state;
  presetInjected = JSON.stringify(state) !== before; // 预置有实质变化才需要写盘

  const store = new Store(storage, state) as BootstrapResult;
  store.migrateFailed = migrateFailed;
  store.migrated = migrated;
  store.presetInjected = presetInjected;

  if (migrateFailed) {
    // 迁移失败：主键保留原始内容，不写盘。UI Toast「数据迁移失败，已保留原始数据…」。
    // 当前实例可用但本次会话不持久化（避免覆盖原始数据）。
    store.persistSuppressed = true;
    return store;
  }

  if (presetInjected) {
    try {
      store.save(); // 仅预置实质变化时写盘（revision +1）
      store.repairDanglingCards(); // 悬空校正（内部仅在需要时写盘）
    } catch {
      store.storageFull = true; // 存储满：降级只读，不阻断启动（规格 2.4）
      store.readOnly = true;
    }
  }
  return store;
}

// UI 偏好随启动加载（供面板读当前分类、语言等）
export function bootstrapUI(storage: StorageLike) {
  return loadUI(storage);
}
