# PromptBox · dsh-promptbox

[![CI](https://github.com/Mougic/dsh-promptbox/actions/workflows/ci.yml/badge.svg)](https://github.com/Mougic/dsh-promptbox/actions/workflows/ci.yml)
![License](https://img.shields.io/badge/license-MIT-blue)
![Node](https://img.shields.io/badge/node-%5E22.19%20%7C%7C%20%3D24-green)

[简体中文](README.zh-CN.md)

A prompt library plugin for the [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) web client.

Open your prompt library right beside the composer: browse by category, search, favorite, and insert in one click. Save any AI reply as a prompt. Import/export Markdown or JSON, with local backups. All data stays in browser localStorage — nothing is uploaded to any server.

![PromptBox panel](docs/images/panel.svg)

## Install

```bash
# From Git (prebuilt artifacts are committed; no build approval needed)
dsh plugin --profile web add dsh-promptbox@github:Mougic/dsh-promptbox#v3.6.0

# Local directory (development)
dsh plugin --profile web add link:/absolute/path/to/dsh-promptbox

# Confirm the plugin row is in the config tree
dsh --profile web --dump-config | grep dsh-promptbox
```

After restarting DSH, a “Prompts” entry appears next to the composer's AI control button; if that button is absent, PromptBox falls back to a floating entry at the composer's top-right corner.

> Always install from Git with a tag or commit. `pnpm` does not run build scripts for git dependencies by default, and this repo commits its `lib/` artifacts, so installation needs no approval; pointing at a branch HEAD may change the code you actually run.
>
> **Do not update by reinstalling the bare Git URL** (for example only `https://github.com/Mougic/dsh-promptbox.git`). If that URL is already installed, the dependency spec does not change and the DSH installer reports that it cannot determine which package was installed from the dependency change. Update with a version-tagged spec, `dsh-promptbox@github:Mougic/dsh-promptbox#vX.Y.Z`, or uninstall the old version first.

## Safe update

1. Open PromptBox, go to **Settings → Data → Back up and update**.
2. Enter the target version tag (for example `v3.6.0`) and choose **Back up and continue**.
3. PromptBox first saves Markdown + JSON local snapshots and downloads both files; allow multiple downloads if the browser asks. If backup fails, the flow stops and no update command is shown.
4. After confirming both files downloaded, copy the DSH command shown in the UI into a terminal, then fully restart DSH.

> The `dsh plugin` command forwards directly to `pnpm` and has no pre-update hook. Only the flow started from the entry above is covered by “back up first, then update”; running the CLI directly or using another host update entry is not intercepted by the web plugin.

## Features

- **Category panel**: ⚡ Quick / All / 8 preset categories / New imports / Recently deleted
- **Nested categories and links**: up to 5 category levels (indented, expand/collapse; a parent filter includes subcategory cards); any category can carry an http/https link that opens in a new window; the rail includes an "Image Prompts" external link
- **Browser bookmarks**: Settings → Data → Import Browser Bookmarks (Chrome/Edge/Firefox HTML); folders become nested categories and bookmarks become link items in a bookmarks section at the rail bottom; title/domain search returns links alongside cards (🔗), deduplicated by URL
- **Search and filters**: multi-keyword AND, case-insensitive, multi-tag AND filtering; results rank by a combined score (title > tag > body match, usage frequency, pinned, recency), with frequent/recent recommendations on an empty query
- **One-click insert**: click a card to write it into the composer; prompts with `{{variables}}` open a fill dialog first; existing composer content asks replace vs. append; a manual selection is replaced only in place, no selection replaces everything; a real write failure copies the text as a fallback and tells you to paste
- **Variables**: `{{name}}`, defaults `{{name=default}}`, single choice `{{name=[option 1|option 2]}}`, and system macros `{{$date}}` / `{{$time}}` that fill automatically without a dialog; the fill dialog previews the completed prompt live; last filled values are remembered per card
- **Preview**: the Preview button at a card's top-right opens a reading view — title and tags on top, editable body; after edits choose use once (default) / overwrite / save as a new card; Cancel / Append / Replace at the bottom; no variable dialog in this flow
- **Favorites and quick strip**: star copies a card to Quick; un-starring removes only the copy; pinned cards (by source card) come first, the rest sort by source-card usage frequency
- **Save as prompt**: an extra button on each AI reply's action row saves it as a prompt
- **Edit and organize**: create / edit / duplicate / move category / soft-delete and restore / permanent delete
- **Import/export**: Markdown (with metadata comments, round-trippable) and JSON, merge or overwrite
- **AI prompt formatting**: uses the host's configured model to structure content into the standard template (role / context / goal / input / constraints / output format / acceptance criteria); empty body inserts the template skeleton directly without AI; without a host model channel it applies the local template
- **Monthly backup snapshots**: the first open each month saves Markdown + JSON snapshots locally; view and export them under Settings → Data → Backups
- **Email backup**: send Markdown + JSON backups as attachments through your local SMTP server; QQ / 163 / 126 / Gmail / Outlook presets, connection verification, and optional daily / weekly / monthly automatic sending; a remembered authorization code is stored by the host in `~/.dsh/promptbox-mail.json` (0600), never in browser storage or export files; if sending fails, see the layered [mail troubleshooting guide](docs/mail-troubleshooting.md) before changing mailbox settings
- **Settings**: sync card pinned on top, then General / Data / About (sites, snapshots and advanced options folded; search expands matches). Only language and category order sync — see Card sync below
- **Inline invoke & variables**: type `//` (configurable, can be disabled) at line start or after whitespace to pick a card without leaving the composer; `{cursor}` sets the caret after insert, `{{name!}}` marks a required variable, `{{$selection}}` carries the current selection on both DSH and the extension
- **Keyboard help**: the help button in settings, or press `?`
- **Update notice**: the panel header flags a newer GitHub release (checked at most every 6 hours, silent offline)
- **Portable badge colors**: Markdown / JSON backups carry badge colors and restore them on import
- **Presets on first install only**: a fresh install gets 35 preset cards (8 categories, Chinese and English); upgrading never adds, updates, or badges presets — existing cards and categories stay untouched
- **Bilingual**: UI text and preset titles/bodies/tags follow the selected language; your own content is never translated

![Prompt preview](docs/images/preview.svg)

![Quick strip](docs/images/quick-strip.svg)

## Project layout

```
lib/                    # Build artifacts (committed; DSH loads these directly)
  index.js              # Host half: /promptbox/api/polish, /promptbox/mail, /promptbox/mail-config routes
  client.js             # Client half: wrapped in window.__ModuleLoader__.load
cordis.patch.yml        # Bundle patch layer (id matches package name)
src/
  core/                 # Environment-free: store, migrations, presets, import/export, prefs, polish logic
  host/                 # Node half: polish/mail routes, request guards, model channel probing
  client/               # Browser half: entry mounting, panel, dialogs, DOM adapter
  i18n/                 # zh.json / en.json / presets.en.json
  tests/                # Unit + property tests and performance benchmarks
scripts/
  build.mjs             # esbuild → lib/ (rerun and commit after source changes)
  verify-plugin.mjs     # Packaging compliance check (used by CI)
docs/
  capability-matrix.md  # Host integration and fallback paths
  open-questions.md     # Items still needing real-device confirmation
  images/               # README screenshots (clean demo data)
promptbox-skill/        # Muse skill edition (see below)
```

## Development

```bash
npm install          # Development only (esbuild / typescript)
npm run build        # Produce lib/ — required after source changes, commit it too
npm run typecheck    # Dual tsconfig: host/core and client separately
npm test             # node --test (zero-dependency runner)
npm run verify       # Manifest / patch / artifacts / id consistency check
npm run pack         # npm pack --dry-run
```

Conventions:

- `package.json.name`, the `id`/`name` in `cordis.patch.yml`, and the `__ModuleLoader__.load({ id })` in `lib/client.js` must match exactly; `npm run verify` checks this.
- Never hand-edit `lib/`; it is generated by `scripts/build.mjs`.
- Host DOM differences belong in `src/client/dom.ts` only; business logic does not query selectors directly.

## Skill edition

[`promptbox-skill/`](promptbox-skill/README.md) is the Muse skill edition: 35 preset cards + custom cards + variable filling (including defaults, single choice, and macros) + import/export, callable from any conversation. Data moves between the plugin and the skill by manual import/export; there is no automatic sync.

## Browser extension

[`browser-extension/`](browser-extension/README.en.md) is the Chrome / Edge / Firefox
extension (Manifest V3) for one-click prompt insertion on ChatGPT, Claude, Gemini,
DeepSeek, Doubao, Kimi, Qwen and any custom site you authorize (optional permissions).
It is also published standalone at
[Mougic/promptbox-browser](https://github.com/Mougic/promptbox-browser) (MIT),
kept at the same version as this repo: `browser-extension/` here is the development
source, mirrored to the standalone repo by the sync script on each release.

## Card sync

The DSH plugin and the browser extension automatically sync **card content**
(prompt text, titles, categories/tags, favorites, pin/order, variable definitions)
plus **only two shared settings: language and category order**. Everything else
stays per-device: site toggles, entry position, mail config, shortcuts, sort
preferences and recent usage are never synced. Deleted cards and categories
leave tombstones; concurrent edits of the same card keep the losing version as
a conflict copy (orange dot, no popup).
**Your data stays yours — sync needs no server of ours.**

- **Local direct connection (primary)**: the DSH plugin serves a sync endpoint on
  `127.0.0.1`. In DSH Settings → Card sync, generate a pairing code, then enter it in
  the extension Settings → Card sync (the pairing token stays on your device and keeps
  other web pages out). Edits then reconcile automatically (DSH every minute, the
  extension when its panel opens); while DSH is closed the extension uses its local
  cache and merges on reconnect. Conflicts resolve per card by update time; deletions
  leave tombstones so cards never resurrect.
- **GitHub private backup (secondary, off by default)**: enable it in Settings and
  provide your private repo and token; cards sync to `cards.json` in that repo, one
  commit per sync, fully revertible. The token stays on your device and never enters
  the synced data; scope it to that one repo. Use it to restore on another machine.
- Sync status is visible in Settings: 🟢 synced / 🟡 pending / 🔴 failed (with staged reason). Pairing codes lock after repeated wrong attempts; you can unpair to revoke a token immediately.

## Privacy

Local-first: cards live in your browser/extension storage. Network traffic only
happens for features you turn on — local sync to your own DSH on loopback,
GitHub private backup to your own repo (off by default), SMTP mail backup to
your own mailbox, and an update check against GitHub Releases. No telemetry,
no remote code, no account. Tokens and mail authorization codes stay on your
device and never enter synced data, exports or diagnostics. See
[SECURITY.md](SECURITY.md) for reporting and what never to paste into an issue.

## Changelog & contributing

- [CHANGELOG.md](CHANGELOG.md) — release notes (also pasted into each GitHub Release)
- [CONTRIBUTING.md](CONTRIBUTING.md) · [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) · [SECURITY.md](SECURITY.md)
- Maintainers: [docs/release-process.md](docs/release-process.md) (tag + Release + extension zips)

## Known limitations

1. The entry and “Save as prompt” buttons rely on DOM positioning (multi-level candidates + idempotent markers); a major DSH layout change requires updating `src/client/dom.ts`.
2. AI prompt formatting depends on the host `webServer` and `llm` services; without either, the button falls back to the local template without erroring.
3. Touch gestures, axe-core regression, and Safari export fallback are not implemented yet.

## License

[MIT](LICENSE)
