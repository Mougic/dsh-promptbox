// panel.ts — Shadow DOM 面板组件（content script 浮层与扩展弹窗共用）。
// 数据/逻辑复用 core Store + client/logic；视图为扩展适配层（见 panel-view.ts 说明）。
// 宿主差异只经 PanelHost 注入：content script 填入站点输入框，popup 复制到剪贴板。
import type { Store } from "../../src/core/store.ts";
import {
  allTags,
  applySystemMacros,
  cardPromptText,
  fillVariables,
  loadVarMemory,
  promptableVariables,
  saveVarMemory,
  shouldPromptVars,
  visibleCards,
  type VarMemoryStorage,
} from "../../src/client/logic.ts";
import {
  cardListHtml,
  categoryRailHtml,
  editorHtml,
  previewHtml,
  quickStripHtml,
  tagChipsHtml,
  variableFormHtml,
  variablePreviewHtml,
} from "./panel-view.ts";
import {
  exportExtJson,
  exportExtMarkdown,
  importIntoStore,
  mdFilename,
  parseImportFile,
} from "./transfer-ext.ts";
import type { InsertOutcome } from "./inject.ts";

export interface PanelHost {
  /** 主操作文案：content script 为「填入」，popup 为「复制」 */
  insertLabel: string;
  /** 执行填入/复制；返回结果供面板 Toast 并决定是否关闭 */
  onInsert(text: string, mode: "replace" | "append", card: any): Promise<InsertOutcome>;
  /** 填入成功后请求关闭面板（content script 浮层用；popup 可忽略） */
  onClose?: () => void;
}

const CSS = `
:host { all: initial; }
* { box-sizing: border-box; font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; }
.pb-root { width: min(680px, 94vw); max-height: min(640px, 88vh); display: flex; flex-direction: column;
  background: #f5f5f7; color: #1d1d1f; border-radius: 14px; box-shadow: 0 12px 40px rgba(0,0,0,.28);
  overflow: hidden; font-size: 13px; }
.pb-head { display: flex; gap: 8px; align-items: center; padding: 10px 12px; background: #fff; border-bottom: 1px solid #e5e5ea; }
.pb-logo { font-weight: 600; white-space: nowrap; }
.pb-search { flex: 1; min-width: 80px; padding: 6px 10px; border: 1px solid #d1d1d6; border-radius: 8px; font-size: 13px; }
.pb-btn { padding: 5px 12px; border: 1px solid #d1d1d6; border-radius: 8px; background: #fff; cursor: pointer; font-size: 13px; white-space: nowrap; }
.pb-btn:hover { background: #f0f0f5; }
.pb-btn.primary { background: #0071e3; border-color: #0071e3; color: #fff; }
.pb-btn.danger { color: #d70015; border-color: #f3c2c8; }
.pb-quick { display: flex; gap: 6px; align-items: center; padding: 8px 12px 0; overflow-x: auto; }
.pb-quick-label { color: #6e6e73; white-space: nowrap; }
.pb-chip { padding: 3px 10px; border: 1px solid #d1d1d6; border-radius: 999px; background: #fff; cursor: pointer; white-space: nowrap; font-size: 12px; }
.pb-chip:hover { border-color: #0071e3; color: #0071e3; }
.pb-main { display: flex; flex: 1; min-height: 0; }
.pb-rail { width: 150px; flex-shrink: 0; overflow-y: auto; padding: 8px 4px; border-right: 1px solid #e5e5ea; }
.pb-cat { display: flex; align-items: center; gap: 4px; padding: 6px 8px; border-radius: 8px; cursor: pointer; }
.pb-cat:hover { background: #ececf1; }
.pb-cat.active { background: #0071e3; color: #fff; }
.pb-cat-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pb-cat-count { color: #86868b; font-size: 11px; }
.pb-cat.active .pb-cat-count { color: #d6e9fb; }
.pb-cat-link { color: inherit; text-decoration: none; font-size: 11px; opacity: .75; }
.pb-body { flex: 1; min-width: 0; overflow-y: auto; padding: 8px 12px 12px; }
.pb-tags { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
.pb-tag { padding: 2px 9px; border: 1px solid #d1d1d6; border-radius: 999px; background: #fff; cursor: pointer; font-size: 12px; }
.pb-tag.active { background: #0071e3; border-color: #0071e3; color: #fff; }
.pb-card { background: #fff; border-radius: 10px; padding: 10px 12px; margin-bottom: 8px; }
.pb-card-head { display: flex; align-items: center; gap: 4px; }
.pb-card-title { flex: 1; text-align: left; border: 0; background: none; font-size: 14px; font-weight: 600; cursor: pointer; padding: 0; color: inherit; }
.pb-card-title:hover { color: #0071e3; }
.pb-icon { border: 0; background: none; cursor: pointer; font-size: 14px; color: #86868b; padding: 2px 4px; }
.pb-icon.fav { color: #d70015; }
.pb-badges { display: flex; flex-wrap: wrap; gap: 4px; margin: 6px 0 0; }
.pb-badge { background: #f0f0f5; color: #6e6e73; border-radius: 6px; padding: 1px 7px; font-size: 11px; }
.pb-card-body { color: #424245; margin-top: 6px; line-height: 1.5; word-break: break-word; }
.pb-card-actions { display: flex; gap: 8px; margin-top: 8px; }
.pb-empty { color: #86868b; text-align: center; padding: 32px 0; }
.pb-sheet { background: #fff; border-radius: 10px; padding: 14px; }
.pb-sheet-title { font-size: 15px; font-weight: 600; margin-bottom: 12px; }
.pb-field { display: block; margin-bottom: 10px; }
.pb-field span { display: block; color: #6e6e73; margin-bottom: 4px; font-size: 12px; }
.pb-field input, .pb-field select, .pb-field textarea { width: 100%; padding: 7px 10px; border: 1px solid #d1d1d6; border-radius: 8px; font-size: 13px; background: #fff; color: inherit; }
.pb-preview { white-space: pre-wrap; word-break: break-word; background: #f5f5f7; border-radius: 8px; padding: 12px; line-height: 1.6; max-height: 320px; overflow-y: auto; font-family: inherit; }
.pb-note { color: #86868b; font-size: 12px; margin: 4px 0 10px; }
.pb-var-preview-label { color: #6e6e73; font-size: 12px; margin: 10px 0 4px; }
.pb-var-preview { white-space: pre-wrap; word-break: break-word; background: #f5f5f7; border-radius: 8px; padding: 10px 12px; line-height: 1.6; max-height: 180px; overflow-y: auto; font-size: 13px; }
.pb-var-unfilled { background: #fff3cd; color: #7a5b00; border-radius: 4px; padding: 0 2px; }
.pb-sheet-actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 12px; flex-wrap: wrap; }
.pb-foot { display: flex; gap: 8px; align-items: center; padding: 8px 12px; background: #fff; border-top: 1px solid #e5e5ea; }
.pb-toast { flex: 1; color: #424245; min-height: 16px; }
.pb-toast.error { color: #d70015; }
@media (prefers-color-scheme: dark) {
  .pb-root { background: #1c1c1e; color: #f5f5f7; }
  .pb-head, .pb-foot, .pb-card, .pb-sheet { background: #2c2c2e; border-color: #38383a; }
  .pb-rail { border-color: #38383a; }
  .pb-cat:hover { background: #38383a; }
  .pb-search, .pb-btn, .pb-chip, .pb-tag, .pb-field input, .pb-field select, .pb-field textarea { background: #1c1c1e; border-color: #48484a; color: #f5f5f7; }
  .pb-btn:hover { background: #38383a; }
  .pb-badge { background: #38383a; color: #aeaeb2; }
  .pb-card-body, .pb-toast { color: #d1d1d6; }
  .pb-preview, .pb-var-preview { background: #1c1c1e; }
  .pb-var-unfilled { background: #4a3d00; color: #ffd60a; }
}
`;

type Sheet =
  | { kind: "list" }
  | { kind: "preview"; cardId: string }
  | { kind: "vars"; cardId: string; mode: "replace" | "append" }
  | { kind: "editor"; cardId: string | null };

export interface Panel {
  element: HTMLElement;
  refresh(): void;
  toast(message: string, isError?: boolean): void;
  destroy(): void;
}

export function createPanel(
  store: Store,
  host: PanelHost,
  varMemoryStorage: VarMemoryStorage,
): Panel {
  const rootEl = document.createElement("div");
  rootEl.setAttribute("data-promptbox-root", "1");
  const shadow = rootEl.attachShadow({ mode: "open" });
  shadow.innerHTML = `<style>${CSS}</style>
  <div class="pb-root">
    <div class="pb-head">
      <span class="pb-logo">💡 PromptBox</span>
      <input class="pb-search" type="search" placeholder="搜索标题 / 正文 / 标签">
      <button class="pb-btn" data-action="new">＋ 新建</button>
      <button class="pb-btn" data-action="close" title="关闭">✕</button>
    </div>
    <div class="pb-quick-slot"></div>
    <div class="pb-main">
      <div class="pb-rail"></div>
      <div class="pb-body"></div>
    </div>
    <div class="pb-foot">
      <span class="pb-toast"></span>
      <button class="pb-btn" data-action="import">导入</button>
      <button class="pb-btn" data-action="export-md">导出 MD</button>
      <button class="pb-btn" data-action="export-json">导出 JSON</button>
      <input type="file" class="pb-file" accept=".md,.markdown,.json,.txt" hidden>
    </div>
  </div>`;

  const searchInput = shadow.querySelector(".pb-search") as HTMLInputElement;
  const quickSlot = shadow.querySelector(".pb-quick-slot") as HTMLElement;
  const rail = shadow.querySelector(".pb-rail") as HTMLElement;
  const body = shadow.querySelector(".pb-body") as HTMLElement;
  const toastEl = shadow.querySelector(".pb-toast") as HTMLElement;
  const fileInput = shadow.querySelector(".pb-file") as HTMLInputElement;

  let categoryId = "cat_quick";
  let query = "";
  let tag = "";
  let sheet: Sheet = { kind: "list" };
  let toastTimer: ReturnType<typeof setTimeout> | null = null;

  const toast = (message: string, isError = false) => {
    toastEl.textContent = message;
    toastEl.classList.toggle("error", isError);
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.textContent = "";
    }, 4000);
  };

  const cardById = (id: string) => store.state.cards.find((c: any) => c.id === id && !c.deletedAt);

  function render(): void {
    const state: any = store.state;
    quickSlot.innerHTML = quickStripHtml(state);
    rail.innerHTML = categoryRailHtml(state, categoryId);
    if (sheet.kind === "preview") {
      const card = cardById(sheet.cardId);
      body.innerHTML = card ? previewHtml(state, card, host.insertLabel) : "";
      return;
    }
    if (sheet.kind === "vars") {
      const card = cardById(sheet.cardId);
      if (!card) {
        sheet = { kind: "list" };
        return render();
      }
      const prompt = cardPromptText(card, state.cards);
      body.innerHTML = variableFormHtml(
        card,
        promptableVariables(prompt),
        loadVarMemory(varMemoryStorage, card.id),
        prompt,
      );
      return;
    }
    if (sheet.kind === "editor") {
      body.innerHTML = editorHtml(state, sheet.cardId ? cardById(sheet.cardId) : null);
      return;
    }
    const cards = visibleCards(state, { categoryId, query, tag });
    const favoriteIds = new Set<string>(
      state.cards
        .filter((c: any) => !c.deletedAt && c.categoryId === "cat_quick" && c.sourceCardId)
        .map((c: any) => c.sourceCardId as string),
    );
    body.innerHTML =
      tagChipsHtml(allTags(state).slice(0, 24), tag) +
      cardListHtml(state, cards, { insertLabel: host.insertLabel, favoriteIds });
  }

  async function doInsert(card: any, text: string, mode: "replace" | "append"): Promise<void> {
    const outcome = await host.onInsert(text, mode, card);
    toast(outcome.message, !outcome.ok);
    if (outcome.ok) {
      try {
        store.recordUsage(card.id);
      } catch {
        /* 使用计数失败不阻断填入结果 */
      }
      sheet = { kind: "list" };
      render();
      host.onClose?.();
    }
  }

  /** 选中卡片：需要变量填充时先开表单，否则直接填入（系统宏始终自动替换） */
  function selectCard(card: any, mode: "replace" | "append"): void {
    const prompt = cardPromptText(card, store.state.cards);
    if (shouldPromptVars({ manualVars: card.manualVars, prompt }) && promptableVariables(prompt).length) {
      sheet = { kind: "vars", cardId: card.id, mode };
      render();
      return;
    }
    void doInsert(card, applySystemMacros(prompt), mode);
  }

  function download(filename: string, text: string, type: string): void {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleImport(file: File): Promise<void> {
    try {
      const text = await file.text();
      const parsed = parseImportFile(text);
      if (!parsed.ok) {
        toast("导入失败：文件格式无法识别，未改动现有数据", true);
        return;
      }
      const replace = window.confirm(
        `解析到 ${parsed.data.cards.length} 张卡片。\n确定 = 合并导入（按 id 去重）；取消后可选择覆盖导入。`,
      );
      let mode: "merge" | "replace" = "merge";
      if (!replace) {
        if (!window.confirm("改为覆盖导入？将清空现有用户卡片（预置卡保留）。取消则放弃导入。")) return;
        mode = "replace";
      }
      const result = importIntoStore(store, parsed.data, mode);
      sheet = { kind: "list" };
      render();
      toast(`导入完成：新增 ${result.added} 张，跳过 ${result.skipped.length} 张`);
    } catch {
      toast("导入失败，未改动现有数据", true);
    }
  }

  const onClick = (event: Event) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-action]");
    if (!target) return;
    const action = target.dataset.action || "";
    const id = target.dataset.id || "";
    const card = id ? cardById(id) : undefined;
    switch (action) {
      case "close":
        host.onClose?.();
        break;
      case "category":
        categoryId = id;
        sheet = { kind: "list" };
        render();
        break;
      case "cat-link":
        event.stopPropagation(); // 外链跳转不切换分类
        break;
      case "tag":
        tag = tag === target.dataset.tag ? "" : target.dataset.tag || "";
        render();
        break;
      case "fill":
        if (card) selectCard(card, "replace");
        break;
      case "append":
        if (card) selectCard(card, "append");
        break;
      case "preview":
        sheet = { kind: "preview", cardId: id };
        render();
        break;
      case "edit":
        sheet = { kind: "editor", cardId: id };
        render();
        break;
      case "new":
        sheet = { kind: "editor", cardId: null };
        render();
        break;
      case "back":
        sheet = { kind: "list" };
        render();
        break;
      case "favorite": {
        if (!card) break;
        try {
          if (card.categoryId === "cat_quick") {
            store.removeCard(card.id);
            toast("已移出快捷区");
          } else {
            const existing = store.state.cards.find(
              (c: any) => !c.deletedAt && c.categoryId === "cat_quick" && c.sourceCardId === card.id,
            );
            if (existing) {
              store.unfavoriteCard(card.id);
              toast("已取消收藏");
            } else {
              store.favoriteCard(card.id);
              toast("已收藏到快捷区");
            }
          }
        } catch {
          toast("收藏操作失败", true);
        }
        render();
        break;
      }
      case "fill-raw":
        if (card) void doInsert(card, applySystemMacros(cardPromptText(card, store.state.cards)), sheet.kind === "vars" ? sheet.mode : "replace");
        break;
      case "vars-fill":
      case "vars-append": {
        if (!card) break;
        const values: Record<string, string> = {};
        shadow.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-var]").forEach((input) => {
          values[input.dataset.var || ""] = input.value;
        });
        saveVarMemory(varMemoryStorage, card.id, values);
        const text = fillVariables(cardPromptText(card, store.state.cards), values);
        void doInsert(card, text, action === "vars-append" ? "append" : "replace");
        break;
      }
      case "save": {
        const title = (shadow.querySelector("#pb-edit-title") as HTMLInputElement)?.value.trim();
        if (!title) {
          toast("标题必填", true);
          break;
        }
        const category = (shadow.querySelector("#pb-edit-category") as HTMLSelectElement)?.value;
        const tags = ((shadow.querySelector("#pb-edit-tags") as HTMLInputElement)?.value || "")
          .split(/[,，]/)
          .map((t) => t.trim())
          .filter(Boolean);
        const prompt = (shadow.querySelector("#pb-edit-prompt") as HTMLTextAreaElement)?.value || "";
        const manualRaw = (shadow.querySelector("#pb-edit-manual") as HTMLSelectElement)?.value;
        const manualVars = manualRaw === "true" ? true : manualRaw === "false" ? false : undefined;
        try {
          if (id && card) {
            store.updateCard(id, {
              title,
              prompt,
              categoryId: category,
              tags,
              manualVars: manualVars === undefined ? null : manualVars,
            });
            toast("已保存");
          } else {
            store.addCard({ title, prompt, categoryId: category, tags, manualVars });
            toast("已新建");
          }
          sheet = { kind: "list" };
          render();
        } catch {
          toast("保存失败（存储可能已满）", true);
        }
        break;
      }
      case "delete":
        if (card && window.confirm(`删除卡片「${card.title}」？`)) {
          store.removeCard(card.id);
          sheet = { kind: "list" };
          render();
          toast("已删除");
        }
        break;
      case "import":
        fileInput.click();
        break;
      case "export-md":
        download(mdFilename(), exportExtMarkdown(store.state), "text/markdown");
        toast("已导出 Markdown");
        break;
      case "export-json":
        download("promptbox-export.json", exportExtJson(store.state), "application/json");
        toast("已导出 JSON");
        break;
    }
  };

  shadow.addEventListener("click", onClick);
  const syncVarPreview = () => {
    if (sheet.kind !== "vars") return;
    const card = cardById(sheet.cardId);
    const previewEl = shadow.querySelector("[data-var-preview]");
    if (!card || !previewEl) return;
    const values: Record<string, string> = {};
    shadow.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-var]").forEach((input) => {
      values[input.dataset.var || ""] = input.value;
    });
    previewEl.innerHTML = variablePreviewHtml(cardPromptText(card, store.state.cards), values);
  };
  shadow.addEventListener("input", syncVarPreview);
  shadow.addEventListener("change", syncVarPreview);
  searchInput.addEventListener("input", () => {
    query = searchInput.value;
    if (sheet.kind !== "list") sheet = { kind: "list" };
    render(); // 只重渲染列表区，搜索框焦点不丢
  });
  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (file) void handleImport(file);
  });

  render();
  return {
    element: rootEl,
    refresh: render,
    toast,
    destroy: () => {
      shadow.removeEventListener("click", onClick);
      shadow.removeEventListener("input", syncVarPreview);
      shadow.removeEventListener("change", syncVarPreview);
      rootEl.remove();
    },
  };
}
