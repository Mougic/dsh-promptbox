// index.ts — DSH host 半体入口（Node 侧）
// 浏览器的界面全部在 src/client；这里只提供「插件已被宿主加载」的锚点，
// 以及可选的 AI 润色 / 邮件本地路由。宿主缺少对应服务时安静降级，不阻断启动。
//
// v2.9：apply 时 webServer 服务可能尚未就绪（插件先于 web 服务加载），
// 此时 install 返回 NO_WEB_SERVER——有限次退避重试注册，成功后挂 ctx.effect 释放；
// 卸载时先取消未触发的重试，避免插件已卸路由又被注册回来。
// REGISTER_FAILED（路径重复等）不重试：重试只会重复撞同一错误。
import { installPolishRoute, type RouteInstallResult } from "./polish-route.ts";
import { installMailRoute, type MailRouteInstallResult } from "./mail-route.ts";
import { installSyncRoute, type SyncRouteInstallResult } from "./sync-route.ts";

export const name = "dsh-promptbox";

/** webServer 未就绪时的重试间隔（毫秒），共 5 次、约 15.5 秒内完成 */
export const ROUTE_RETRY_DELAYS = [500, 1000, 2000, 4000, 8000];

type InstallResult = RouteInstallResult | MailRouteInstallResult | SyncRouteInstallResult;

interface RouteState {
  registered: boolean;
  reason?: string;
  dispose?: () => void;
  timer: ReturnType<typeof setTimeout> | null;
  cancelled: boolean;
}

function installWithRetry(
  ctx: any,
  label: string,
  install: (ctx: any) => InstallResult,
): RouteState {
  const state: RouteState = { registered: false, timer: null, cancelled: false };

  const attempt = (retryIndex: number): void => {
    if (state.cancelled || state.registered) return;
    let result: InstallResult;
    try {
      result = install(ctx);
    } catch {
      result = { registered: false, reason: "REGISTER_FAILED" };
    }
    state.registered = result.registered;
    state.reason = result.reason;
    state.dispose = result.dispose;
    if (result.registered) return;
    if (result.reason !== "NO_WEB_SERVER" || retryIndex >= ROUTE_RETRY_DELAYS.length) return;
    state.timer = setTimeout(() => {
      state.timer = null;
      attempt(retryIndex + 1);
    }, ROUTE_RETRY_DELAYS[retryIndex]);
    // 重试不应拖住宿主进程退出
    (state.timer as any)?.unref?.();
  };

  attempt(0);

  // 路由必须挂到当前 fiber 上，插件卸载/热重载时才能释放（否则第二次加载会撞重复路径）；
  // 重试待触发时同样要挂，卸载先取消重试再释放已注册的路由。
  const pendingRetry = !state.registered && state.timer !== null;
  if ((state.registered && state.dispose) || pendingRetry) {
    if (typeof ctx?.effect === "function") {
      ctx.effect(
        () => () => {
          state.cancelled = true;
          if (state.timer !== null) {
            clearTimeout(state.timer);
            state.timer = null;
          }
          try {
            state.dispose?.();
          } catch {
            /* 释放失败不影响卸载 */
          }
          state.registered = false;
          state.dispose = undefined;
        },
        `promptbox: ${label} route`,
      );
    }
  }
  return state;
}

export function apply(ctx: any) {
  const polish = installWithRetry(ctx, "polish", installPolishRoute);
  const mail = installWithRetry(ctx, "mail", installMailRoute);
  const sync = installWithRetry(ctx, "sync", installSyncRoute);
  // getter：重试异步成功后，外部再读返回值能看到最新注册状态
  return {
    get polishRoute() { return polish.registered; },
    get mailRoute() { return mail.registered; },
    get polishReason() { return polish.reason; },
    get mailReason() { return mail.reason; },
    get syncRoute() { return sync.registered; },
    get syncReason() { return sync.reason; },
    // 兼容旧字段：优先报邮件路由的失败原因（v2.8 只报 polish 的，用户侧误判来源）
    get reason() { return mail.reason ?? polish.reason; },
  };
}
