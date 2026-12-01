// index.ts — DSH client bundle 入口（浏览器半体）
// 构建后由 lib/client.js 的 window.__ModuleLoader__.load({ id, factory }) 包裹，
// factory 返回的对象上必须有 apply(ctx)；id 必须等于 package.json 的 name。
import { App, createApp } from "./app.ts";

export const name = "promptbox";

/**
 * 插件挂载点。返回的 disposer 会通过 ctx.effect 注册，
 * 宿主卸载/热重载插件时撤销全部监听与 DOM，不留残留（标准 §4.2.1）。
 */
export function apply(ctx: any) {
  if (typeof document === "undefined" || !document.body) return null;
  const app = createApp(ctx);
  const mount = app.mount();
  if (ctx && typeof ctx.effect === "function") {
    ctx.effect(() => () => mount.dispose(), "promptbox: ui");
  }
  return mount;
}

export { App, createApp };
export * from "./logic.ts";
export { findComposer, insertIntoComposer, composerText, readMessageText } from "./dom.ts";
