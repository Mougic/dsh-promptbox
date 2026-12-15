// bootstrap.ts — 启动装配（加载 → 迁移 → 首装预置注入 → 条件写回）
// 安全原则（规格 2.3/2.4）：
//   迁移失败保留旧键，绝不覆盖用户原始数据；
//   写盘失败（存储满）不阻断启动，降级只读；
//   数据无实质变化时不写盘，revision 不空转。
// 预置口径（v3.0）：只在全新安装时注入一次。存储主键完全不存在（raw == null）
// 才算首装；主键只要存在——有效旧数据、旧结构迁移、损坏迁移失败——都不注入、
// 不更新预置，现有卡与分类不因预置变化，已删预置不复活。
import { KEYS, Store, migrate, emptyState, normalizeCategories, type StorageLike } from "./store.ts";
import { seedPresets } from "./presets.ts";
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
 *   presetInjected 本次为全新安装并注入了预置（仅首装为真）
 */
export function bootstrapState(storage: StorageLike, opts: { pluginVersion?: number } = {}): BootstrapResult {
  const raw = storage.getItem(KEYS.state);
  // 首装判定只看主键是否存在：存在即老用户（哪怕内容损坏/为空串），绝不注入预置。
  const isFreshInstall = raw == null;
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

  // 分类归一化必须在首装注入之前：清理空名/重复 id、补齐内置分类（幂等）。
  // 顺序反过来，归一化会把首装注入的 emoji 分类名覆盖掉；老用户则只补
  // 快捷区/全部/新导入三个内置分类，不新增任何预置内容分类。
  const normalizeChanged = normalizeCategories(state);

  if (isFreshInstall) {
    state = seedPresets(state, opts.pluginVersion ?? PLUGIN_VERSION).state;
    presetInjected = true;
  }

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

  // 写回条件：首装注入、旧结构迁移、分类归一化有实质修复——三者皆无则不写盘，
  // revision 不空转，老数据重启后存储内容逐字不变。
  if (presetInjected || migrated || normalizeChanged) {
    try {
      store.save(); // revision +1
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
