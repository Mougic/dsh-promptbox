# PromptBox Browser Extension (v3.2.2)

[中文](README.md)

Browser extension edition of PromptBox: Manifest V3 for Chrome / Edge / Firefox.
It injects a draggable "💡 提示词" (Prompt) entry on AI chat pages (drag to place it anywhere; it snaps to the nearest edge and remembers its position);
clicking it opens a panel (categories / search / tags / quick favorites / preview /
variable filling / create & edit) and inserts the selected card into the composer.
Data interoperates with the DSH plugin and promptbox-skill via import/export files;
there is no automatic sync.

## Manual installation (current distribution)

Build first (if the repo root already ran `npm install`, esbuild is reused from there):

```bash
cd browser-extension
npm run build:ext     # produces dist/ (Chrome/Edge) and dist-firefox/ (Firefox)
npm run validate      # manifest validity + least-privilege checks
npm test              # unit tests + simulated-DOM page test
npm run package       # optional: zip for local distribution (zips are not committed)
```

Prebuilt `dist/` and `dist-firefox/` text artifacts are committed; icon PNGs are generated at build time (no binaries in the repo), so run `npm run build:ext` once before loading.

### Chrome / Edge

1. Open `chrome://extensions` (Edge: `edge://extensions`).
2. Enable "Developer mode".
3. Click "Load unpacked" and select the `dist/` folder in this directory.
4. Open a supported site (e.g. ChatGPT): a "💡 提示词" entry appears on the page
   (bottom-right by default, draggable with edge snapping). The toolbar icon opens the popup panel (primary action: copy).

### Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Click "Load Temporary Add-on" and select `dist-firefox/manifest.json`.
3. Note: temporary add-ons are removed when Firefox restarts; permanent
   distribution requires Mozilla signing (AMO), not done in this release.

## Supported sites (7, config-driven adapters)

| Site | Hosts | Composer type |
|---|---|---|
| ChatGPT | chatgpt.com, chat.openai.com | ProseMirror contenteditable (legacy textarea) |
| Claude | claude.ai | ProseMirror contenteditable |
| Gemini | gemini.google.com | Quill rich text (.ql-editor) |
| DeepSeek | chat.deepseek.com | textarea |
| Doubao | www.doubao.com | textarea / contenteditable |
| Kimi | www.kimi.com, kimi.moonshot.cn | contenteditable / textarea |
| Tongyi Qianwen | tongyi.aliyun.com, www.qianwen.com | textarea / contenteditable |

Each site's hosts, composer selector candidates, injection anchor and event mode
live in [`src/sites.ts`](src/sites.ts); site redesigns only need config changes.
If no composer is found, nothing breaks: the entry stays draggable and selected
cards are copied to the clipboard for manual pasting.

Insert semantics match the DSH plugin: the composer selection is snapshotted
before the panel opens — a manual selection is replaced in place, no selection
means full replace, "Append" adds to the end. Inserts are verified with
normalized text checks; if the page framework rolls the text back, a delayed
recheck falls back to the clipboard and says so honestly.

While filling variables, a live preview shows the completed prompt; unfilled variables stay highlighted.
Variable syntax: `{{name}}`, `{{name=default}}`, `{{name=[option1|option2]}}`
(single choice), `{{$date}}` / `{{$time}}` system macros. Variable values are
remembered locally (extension storage, never exported).

## Permissions (least privilege)

- `storage`: local card library (`chrome.storage.local` / `browser.storage.local`).
- `host_permissions` for the 7 sites (10 host patterns): only to inject the
  entry and insert text on those pages.
- No `tabs`, `cookies`, `activeTab`, `scripting` or any other permission.
  No background script, no remote code, no network requests, no telemetry.

## Data & interoperability

- First install seeds the same 35 preset cards as the DSH plugin; upgrades never
  re-seed or resurrect deleted presets.
- Data lives only in local extension storage. Interop is file-based:
  - **JSON**: identical to the DSH plugin export; lossless, including category
    `parentId`/`url` extension fields.
  - **Markdown**: DSH plugin format plus one trailing category-metadata comment
    carrying `parentId`/`url` (ignored by the DSH plugin on import). Re-exporting
    from the DSH plugin drops that line, so Markdown is not lossless.
  - **skill**: imports `presets.json` (object) and `custom-cards.json` (card array).
- Import supports merge (dedupe by id) and replace (presets kept), with confirmation.
- Nested categories (`parentId`) are shown indented and passed through; link
  categories (`url`) show an ↗ link. Hierarchy editing lives in the DSH plugin.

## Architecture & reuse

- Reused as-is via esbuild (no copied logic): `src/core` store / presets /
  transfer / bootstrap, `src/client/logic.ts` (search, sorting, variables),
  `src/client/dom.ts` (selection snapshot, replace/append, normalized
  verification, clipboard fallback).
- Adapter layer (new here): async extension storage → synchronous mirror
  (`src/storage.ts`), site adapters (`src/sites.ts`), injection/insert
  orchestration (`src/inject.ts`), `parentId`/`url` passthrough
  (`src/transfer-ext.ts`).
- View layer rewritten (`src/panel.ts` + `src/panel-view.ts`, Shadow DOM):
  the DSH `views.ts`/`app.ts` are tightly coupled to the DSH host (host ctx,
  mail/polish routes, direct localStorage, global styles) and cannot be moved
  into an extension as-is, so only the view is rewritten while data and pure
  logic are fully reused. Shadow DOM isolates panel and page styles.
- No background script: data setup happens inside the content script / popup,
  avoiding the Chrome MV3 service-worker vs Firefox event-page split. The only
  manifest difference is Firefox's `browser_specific_settings.gecko`
  (id + minimum version 115). `browser.*` vs `chrome.*` storage differences are
  normalized in `src/storage.ts`.

## Known limitations

- Real-site insertion is pending on-device verification: only simulated-DOM
  tests ran in the sandbox (12/12). The 7 sites' selectors are best-effort
  candidates based on public page structure; redesigns may require updating
  `src/sites.ts`.
- Firefox temporary add-ons vanish on restart; no signed distribution yet.
  Chrome/Edge builds are not in the stores; manual loading shows developer-mode UI.
- The popup panel's primary action is copy (no composer in a popup);
  use the in-page entry for direct insertion.
- No automatic sync with the DSH plugin / skill; use import/export files.
- No drag sorting, batch operations, mail backup or AI polish in the panel yet
  (DSH-only features; data format compatibility is unaffected).
