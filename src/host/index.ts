// index.ts — DSH host 半体入口（Node 侧）
// 浏览器的界面全部在 src/client；这里只提供「插件已被宿主加载」的锚点，
// 以及可选的 AI 润色本地路由。宿主缺少对应服务时安静降级，不阻断启动。
import { installPolishRoute } from "./polish-route.ts";
import { installMailRoute } from "./mail-route.ts";

export const name = "dsh-promptbox";

export function apply(ctx: any) {
  const route = installPolishRoute(ctx);
  // 路由必须挂到当前 fiber 上，插件卸载/热重载时才能释放（否则第二次加载会撞重复路径）
  if (route.registered && route.dispose && typeof ctx?.effect === "function") {
    const dispose = route.dispose;
    ctx.effect(() => dispose, "promptbox: polish route");
  }
  const mail = installMailRoute(ctx);
  if (mail.registered && mail.dispose && typeof ctx?.effect === "function") {
    const dispose = mail.dispose;
    ctx.effect(() => dispose, "promptbox: mail route");
  }
  return { polishRoute: route.registered, mailRoute: mail.registered, reason: route.reason };
}
