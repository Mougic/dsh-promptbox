// sites.ts — 7 个 AI 对话站点的适配器配置（纯数据 + 主机名匹配，无 DOM 依赖）。
// 每个站点独立配置：域名、输入框选择器候选（按优先级）、注入锚点候选、
// 注入位置、事件触发方式。站点改版时只改这里，不动注入/填入逻辑。
// 选择器为基于公开页面结构的最佳努力候选，真实站点效果待真机验证（见 README）。

export type InjectPosition = "before" | "after" | "floating";
/** 输入框的事件模型：填入逻辑（src/client/dom.ts）按元素类型自动适配，此字段仅作配置说明与降级参考 */
export type EventMode = "prosemirror" | "textarea" | "richtext" | "generic";

export interface SiteAdapter {
  id: string;
  name: string;
  /** 主机名（精确或子域名后缀匹配） */
  hosts: string[];
  /** manifest host_permissions / content_scripts matches（与 hosts 一一对应） */
  matches: string[];
  /** 输入框选择器候选，按优先级从高到低；全部落空时走通用探测，再落空走浮层入口 */
  composerSelectors: string[];
  /** 入口按钮锚点候选：找到后把入口插到锚点 before/after；找不到时锚定输入框父级 */
  anchorSelectors: string[];
  injectPosition: InjectPosition;
  eventMode: EventMode;
  notes: string;
}

export const SITE_ADAPTERS: SiteAdapter[] = [
  {
    id: "chatgpt",
    name: "ChatGPT",
    hosts: ["chatgpt.com", "chat.openai.com"],
    matches: ["https://chatgpt.com/*", "https://chat.openai.com/*"],
    composerSelectors: [
      '#prompt-textarea[contenteditable="true"]',
      "#prompt-textarea",
      'div[contenteditable="true"][data-virtualkeyboard]',
      "form textarea",
      "textarea",
    ],
    anchorSelectors: ["form", '[data-testid="composer"]'],
    injectPosition: "before",
    eventMode: "prosemirror",
    notes: "新版输入框为 ProseMirror contenteditable（#prompt-textarea），旧版为 textarea；填入走选区还原 + insertText，失败降级赋值 + input 事件。",
  },
  {
    id: "claude",
    name: "Claude",
    hosts: ["claude.ai"],
    matches: ["https://claude.ai/*"],
    composerSelectors: [
      'div[contenteditable="true"].ProseMirror',
      '[data-testid="chat-input"] div[contenteditable="true"]',
      'div[contenteditable="true"][aria-label*="Claude" i]',
      'div[contenteditable="true"]',
    ],
    anchorSelectors: ["fieldset", "form"],
    injectPosition: "before",
    eventMode: "prosemirror",
    notes: "ProseMirror 编辑器；直接改 textContent 会被框架回滚，必须走 insertText 路径，降级赋值仅作兜底并如实提示。",
  },
  {
    id: "gemini",
    name: "Gemini",
    hosts: ["gemini.google.com"],
    matches: ["https://gemini.google.com/*"],
    composerSelectors: [
      "rich-textarea .ql-editor[contenteditable]",
      ".ql-editor[contenteditable]",
      'rich-textarea div[contenteditable="true"]',
      'div[contenteditable="true"][aria-label*="prompt" i]',
    ],
    anchorSelectors: ["rich-textarea", ".input-area-container"],
    injectPosition: "before",
    eventMode: "richtext",
    notes: "Quill 富文本（.ql-editor）；填入后以规范化校验判定在场，框架重排 Markdown 不误报失败。",
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    hosts: ["chat.deepseek.com"],
    matches: ["https://chat.deepseek.com/*"],
    composerSelectors: [
      "textarea#chat-input",
      'textarea[placeholder*="DeepSeek" i]',
      "textarea",
    ],
    anchorSelectors: ["textarea#chat-input"],
    injectPosition: "before",
    eventMode: "textarea",
    notes: "原生 textarea（受控组件）；用原生 setter / setRangeText 写入并派发 input，框架才能感知。",
  },
  {
    id: "doubao",
    name: "豆包",
    hosts: ["www.doubao.com"],
    matches: ["https://www.doubao.com/*"],
    composerSelectors: [
      'div[contenteditable="true"][data-testid*="input" i]',
      "textarea",
      'div[contenteditable="true"]',
    ],
    anchorSelectors: ["textarea", 'div[contenteditable="true"]'],
    injectPosition: "before",
    eventMode: "generic",
    notes: "输入框形态随版本在 textarea / contenteditable 间变化，候选两者都覆盖；找不到时浮层入口 + 剪贴板兜底。",
  },
  {
    id: "kimi",
    name: "Kimi",
    hosts: ["www.kimi.com", "kimi.moonshot.cn"],
    matches: ["https://www.kimi.com/*", "https://kimi.moonshot.cn/*"],
    composerSelectors: [
      'div[contenteditable="true"][class*="editor" i]',
      "textarea",
      'div[contenteditable="true"]',
    ],
    anchorSelectors: ['div[contenteditable="true"]', "textarea"],
    injectPosition: "before",
    eventMode: "generic",
    notes: "新版 kimi.com 与旧版 kimi.moonshot.cn 双域名；编辑器为 contenteditable 时走选区路径。",
  },
  {
    id: "tongyi",
    name: "通义千问",
    hosts: ["tongyi.aliyun.com", "www.qianwen.com"],
    matches: ["https://tongyi.aliyun.com/*", "https://www.qianwen.com/*"],
    composerSelectors: [
      "textarea",
      'div[contenteditable="true"]',
    ],
    anchorSelectors: ["textarea", 'div[contenteditable="true"]'],
    injectPosition: "before",
    eventMode: "generic",
    notes: "通义千问双域名（tongyi.aliyun.com / qianwen.com）；选择器候选较宽，靠可见性 + 最靠下规则收敛。",
  },
];

/** 全部 match patterns（manifest 生成与校验的单一事实来源） */
export const ALL_MATCHES: string[] = SITE_ADAPTERS.flatMap((s) => s.matches);

/** 按主机名找适配器：精确匹配或子域名后缀匹配；未知站点返回 null（不注入） */
export function adapterForHost(hostname: string): SiteAdapter | null {
  const host = String(hostname || "").toLowerCase();
  if (!host) return null;
  for (const site of SITE_ADAPTERS) {
    for (const h of site.hosts) {
      if (host === h || host.endsWith("." + h)) return site;
    }
  }
  return null;
}

/** 自定义站点通用适配器：通用输入框探测（textarea/contenteditable），找不到走剪贴板兜底 */
export function genericAdapter(hostname: string): SiteAdapter {
  return {
    id: "custom",
    name: hostname,
    hosts: [hostname],
    matches: [`https://${hostname}/*`],
    composerSelectors: [
      'div[contenteditable="true"]',
      "textarea",
      'input[type="text"]',
    ],
    anchorSelectors: ["textarea", 'div[contenteditable="true"]'],
    injectPosition: "floating",
    eventMode: "generic",
    notes: "用户授权的自定义站点：通用探测填入，找不到输入框时剪贴板兜底。",
  };
}
