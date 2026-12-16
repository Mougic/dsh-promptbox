// site-permissions.ts — 自定义站点授权与动态注册（chrome.* / browser.* 兼容封装）。
// 口径：任意站点走 optional_host_permissions，用户在扩展页手势下主动申请才授予；
// 获批后 scripting.registerContentScripts 动态注册 content.js（persistAcrossSessions）。
// Firefox 差异抹平：优先 browser.* Promise API；scripting/permissions 不可用时
// 返回 false 明示失败（设置页文案已说明 Firefox 可能只支持默认 7 站点开关），不假装成功。
import { customScriptId, customSitePattern } from "./ext-prefs.ts";

export function extNamespace(): any | null {
  const g: any = globalThis as any;
  if (g.browser?.runtime?.id) return g.browser;
  if (g.chrome?.runtime?.id) return g.chrome;
  return g.browser || g.chrome || null;
}

async function callApi(fn: ((...args: any[]) => any) | undefined, thisArg: any, ...args: any[]): Promise<any> {
  if (typeof fn !== "function") throw new Error("API_UNAVAILABLE");
  const result = fn.apply(thisArg, args);
  if (result && typeof result.then === "function") return result;
  return result;
}

/** 是否具备动态注册能力（scripting + permissions） */
export function dynamicSiteSupported(): boolean {
  const ns = extNamespace();
  return Boolean(ns?.scripting?.registerContentScripts && ns?.permissions?.request);
}

/**
 * 申请自定义站点授权并动态注册。必须在扩展页用户手势中调用
 * （popup/授权页按钮点击），content script 里调用会被浏览器拒绝。
 */
export async function requestAndRegisterCustomSite(host: string): Promise<boolean> {
  const ns = extNamespace();
  if (!ns?.permissions?.request) return false;
  try {
    const granted = await callApi(ns.permissions.request, ns.permissions, {
      origins: [customSitePattern(host)],
    });
    if (!granted) return false;
  } catch {
    return false;
  }
  return registerCustomSite(host);
}

/** 注册单个自定义站点 content script（已注册则先注销再注册，保证 matches 最新） */
export async function registerCustomSite(host: string): Promise<boolean> {
  const ns = extNamespace();
  if (!ns?.scripting?.registerContentScripts) return false;
  const id = customScriptId(host);
  try {
    await unregisterCustomScript(id);
    await callApi(ns.scripting.registerContentScripts, ns.scripting, [
      {
        id,
        matches: [customSitePattern(host)],
        js: ["content.js"],
        runAt: "document_idle",
        persistAcrossSessions: true,
      },
    ]);
    return true;
  } catch {
    return false;
  }
}

async function unregisterCustomScript(id: string): Promise<void> {
  const ns = extNamespace();
  if (!ns?.scripting?.unregisterContentScripts) return;
  try {
    await callApi(ns.scripting.unregisterContentScripts, ns.scripting, { ids: [id] });
  } catch {
    /* 未注册时注销抛错属正常 */
  }
}

/** 移除自定义站点：注销动态脚本 + 撤销 host 权限（黑名单/撤销口径） */
export async function removeCustomSitePermission(host: string): Promise<void> {
  const ns = extNamespace();
  await unregisterCustomScript(customScriptId(host));
  try {
    if (ns?.permissions?.remove) {
      await callApi(ns.permissions.remove, ns.permissions, { origins: [customSitePattern(host)] });
    }
  } catch {
    /* 撤销失败不阻断本地列表移除；content 侧按列表零注入兜底 */
  }
}

/**
 * 启动/权限变化时同步动态注册：授权列表内的补注册，列表外的 pb-custom-* 注销。
 * 未授权站点零注入（INV）：注册表与授权列表严格一致。
 */
export async function syncCustomScripts(customSites: string[]): Promise<void> {
  const ns = extNamespace();
  if (!ns?.scripting?.getRegisteredContentScripts) return;
  try {
    const registered = (await callApi(
      ns.scripting.getRegisteredContentScripts,
      ns.scripting,
      {},
    )) as Array<{ id: string }>;
    const wanted = new Map(customSites.map((host) => [customScriptId(host), host]));
    const stale = (registered || [])
      .map((r) => r.id)
      .filter((id) => id.startsWith("pb-custom-") && !wanted.has(id));
    if (stale.length && ns.scripting.unregisterContentScripts) {
      await callApi(ns.scripting.unregisterContentScripts, ns.scripting, { ids: stale }).catch(
        () => undefined,
      );
    }
    const existing = new Set((registered || []).map((r) => r.id));
    for (const [id, host] of wanted) {
      if (!existing.has(id)) await registerCustomSite(host);
    }
  } catch {
    /* 同步失败静默：下次启动/权限变化再同步，默认 7 站点不受影响 */
  }
}
