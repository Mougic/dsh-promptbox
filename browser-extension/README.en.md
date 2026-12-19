# PromptBox Browser Extension


Standalone repo: [Mougic/promptbox-browser](https://github.com/Mougic/promptbox-browser) (MIT),
kept at the same version as [Mougic/dsh-promptbox](https://github.com/Mougic/dsh-promptbox);
`browser-extension/` in the original repo is the development source, mirrored here on each release.
[中文](README.md)

Browser extension edition of PromptBox: Manifest V3 for Chrome / Edge / Firefox.
It injects a draggable "💡 提示词" (Prompt) entry on AI chat pages (drag to place it anywhere; it snaps to the nearest edge and remembers its position);
clicking it opens a panel (categories / search / tags / quick favorites / preview /
variable filling / create & edit) and inserts the selected card into the composer.
Cards auto-sync with the DSH plugin, together with language and category order only
(local direct connection + optional GitHub private backup; all other settings stay
per-device). Type `//` in the composer to invoke the picker inline.
promptbox-skill interoperates via import/export files (no automatic sync).

## Manual installation (current distribution)

Build first (if the repo root already ran `npm install`, esbuild is reused from there):

```bash
cd browser-extension
npm run build:ext     # produces dist/ (Chrome/Edge) and dist-firefox/ (Firefox)
npm run validate      # manifest validity + least-privilege checks
npm test              # unit tests + simulated-DOM page test
npm run package       # optional: zip for local distribution (zips are not committed)
```

Two ways to install: **(1) GitHub source archive** — unzip and load `browser-extension/dist/` directly, no build needed (the repo manifest declares no icon files, so the toolbar shows the browser default icon; functionality is unaffected); **(2) packaged zip** — unzip and load the extracted root folder, with full icons. Icon PNGs are binaries, not committed; they are generated at build time and injected into the zip when packaging.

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

## Updating (important: do not delete or move the folder)

A manually loaded extension is identified by its **folder path**. Deleting the old
folder, or unpacking a new version into a different folder and loading that, makes
the browser treat it as a **new extension** — your cards, pairing and settings look
lost (they still belong to the old extension entry).

1. Export a JSON backup from the old version first (Settings → Data → Export).
2. Unzip the new release **over the same folder** (same path; do not create a new
   folder and do not remove/uninstall the extension first).
3. Open `chrome://extensions` (Edge: `edge://extensions`) and click **Reload** on PromptBox.
4. Refresh open AI chat pages and confirm the entry, cards and sync status are intact.
5. Firefox temporary add-ons: overwrite the same folder, then load again.

Already moved folders and data looks gone? Do not delete the old folder — reload the
old extension, export JSON, and import it into the new one.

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
- `contextMenus`: the "存为提示词卡片" (Save as prompt card) page context menu,
  shown only for text selections; the selected text is handed over by the
  browser via the menu event — the extension never reads page content.
  This requires a minimal background script (Chrome service worker /
  Firefox event page) that only registers and handles that menu click.
- `host_permissions` for the 7 sites (10 host patterns): only to inject the
  entry and insert text on those pages.
- `scripting`: only to dynamically register the content script on custom sites you authorize.
- `optional_host_permissions: https://*/*`: not granted at install; adding a domain in
  Settings prompts for that domain only, and removing the site revokes it. Unlike tools
  that pre-request `*://*/*`, this extension never asks for blanket all-sites access.
- No `tabs`, `cookies`, `activeTab` or any other permission.
  `http://127.0.0.1/*` / `http://localhost/*` reach your local DSH for card sync
  (pairing required); `https://api.github.com/*` is used only if you enable the
  GitHub private backup. No remote code, no telemetry. Upgrading to a version
  with a new permission may ask you to re-confirm in the browser.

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
- Nested categories (`parentId`) and link categories (`url`) are fully
  manageable in the extension (create/edit/move/delete/link), same rules as
  the DSH plugin; bookmark import/browsing/search included.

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
- Minimal background (`src/background.ts`): only registers the page
  context menu and saves the selection as a card (same data layer, flushes
  storage before exiting). Chrome uses a service worker, Firefox an event
  page (`background.scripts`); menu API differences
  (`chrome.contextMenus` / `browser.menus`) are normalized in
  `src/context-menu.ts`. The only other manifest difference is Firefox's
  `browser_specific_settings.gecko` (id + minimum version 115).

## Known limitations

- Real-site insertion is pending on-device verification: only simulated-DOM
  tests ran in the sandbox (see test suite). The 7 sites' selectors are best-effort
  candidates based on public page structure; redesigns may require updating
  `src/sites.ts`.
- Firefox temporary add-ons vanish on restart; no signed distribution yet.
  Chrome/Edge builds are not in the stores; manual loading shows developer-mode UI.
- The popup panel's primary action is copy (no composer in a popup);
  use the in-page entry for direct insertion.
- **Card sync**: Settings → Card sync. Cards (text/titles/categories/tags/favorites/pin & order/variables) plus only language and category order; site toggles, entry position and mail config stay per-device. Local direct connection first (pair with a code from DSH Settings; reconciles when the panel opens, local cache while DSH is closed, last-writer-wins per card, tombstones prevent resurrection); GitHub private backup second (off by default; syncs `cards.json` to your private repo, one commit per sync; token stays on this device). Your data stays yours — sync needs no server of ours.
- Differences from the DSH plugin (host-only, cannot move): SMTP mail backup
  needs the DSH host — the extension uses export downloads + local snapshots;
  AI prompt formatting needs the host model — the extension uses the local
  template skeleton; the DSH backup-and-update command and host update hints
  become a GitHub Releases link in Settings; "save reply as prompt" becomes
  the page-selection context menu. Long-press drag reorders cards/categories in the main list; in search/filter views dragging into a category still works.

## Privacy & feedback

Local-first, no telemetry, no remote code; network only for local sync / GitHub
private backup you enable. Tokens and pairing codes never enter synced data or
diagnostics. See `SECURITY.md` at the repo root; when filing an issue include the
version, site and sync diagnostic (**never paste tokens, pairing codes or mail
authorization codes**). Changelog: [CHANGELOG.md](https://github.com/Mougic/dsh-promptbox/blob/main/CHANGELOG.md).
