# Chrome Extension

Vanilla JS Chrome MV3 extension. No build step — load the `packages/extension/` directory as unpacked in Chrome.

## Architecture

```
Chrome Extension → HTTP API → vibe-annotations-server (port 3846) → MCP ← AI Coding Agents
```

### Key directories

- `content/modules/` — IIFE modules loaded via manifest.json in order. Use `var` for cross-file globals.
- `content/content.js` — Orchestrator, initializes all modules.
- `background/background.js` — Service worker: storage CRUD, API sync, badge management. Content-script injection/registration specs live in `lib/background/content-scripts.js`: `content.js` and the MAIN-world `bridge.js` always run in the same frames (all frames).
- `../server/` — NPM package for the MCP server (separate install, `npm i -g vibe-annotations-server`). Lives at `packages/server/` in the monorepo root.

### Content script module load order (matters!)

```
event-bus → styles → shadow-host → theme-manager → api-bridge →
shadow-dom-utils → element-context → badge-manager → inspection-mode →
popover-panels → annotation-popover → toolbar-docs → floating-toolbar →
bridge-handler → content.js
```

### Module responsibilities

| Module | Lines | What it does |
|--------|-------|-------------|
| `popover-panels.js` | ~1500 | Design panel builders, wirers, shared controls (extracted from popover) |
| `annotation-popover.js` | ~680 | Core popover show/dismiss/position, save/delete handlers |
| `floating-toolbar.js` | ~1370 | Toolbar UI, settings, view-all panel, clipboard, import/export, polling |
| `toolbar-docs.js` | ~420 | Documentation/guide templates for settings dropdown |
| `../server-update.js` | ~45 | Decides whether the server is out of date; the notice itself is in `floating-toolbar.js` |
| `source-path.js` | ~100 | `normalizeSourcePath`: framework-reported path → project-relative path |
| `badge-manager.js` | ~450 | Pin rendering, DOM observer, style injection |
| `element-context.js` | ~940 | Selector generation (8-tier fallback), source mapping |
| `react-debug-stack.js` | ~630 | React 19.1+ source file/line from `fiber._debugStack` + source maps (used by the MAIN-world bridge) |
| `api-bridge.js` | ~300 | All chrome.runtime.sendMessage + chrome.storage calls |

### Storage

- **All mutations** go through `background.js` via `sendMessage()` (serialized with storage lock).
- Content scripts read directly from `chrome.storage.local` but never write.
- Background syncs bidirectionally with the server every 10 seconds.

### Shadow DOM

All overlay UI lives in a single shadow root on `<div id="vibe-annotations-root">`. This prevents host page CSS from affecting our UI and vice versa.

### Design tokens

Dark-only. Tokens defined as CSS custom properties in `styles.js` (`:host` rules). Key colors:
- `--v-accent`: `#d97757` (vibe orange)
- `--v-badge-bg`: `#D03D68` (pin/badge color, user-configurable)
- `--v-pill-gradient`: `linear-gradient(90deg, #E85B5C, #D03D68)` (buttons, active tabs)

### Annotation types

- **Element annotations**: Have `selector`, `element_context`, optional `pending_changes` (design tweaks) and `css` (rules).
- **Stylesheet annotations**: `type: 'stylesheet'`, have `css` field only, no selector. Created by agents via bridge API.

## MCP Server

```bash
# Recommended — one interactive command:
npx vibe-annotations-server init

# Or manually:
npm install -g vibe-annotations-server
vibe-annotations-server start
claude mcp add --scope user --transport http vibe-annotations http://127.0.0.1:3846/mcp
```

Tools: `read_annotations`, `delete_annotation`, `watch_annotations`, `get_project_context`.

## Claude Code mod

Claude Code users get the mod (`packages/claude-mod`) instead of watch mode: `claude plugin install vibe-annotations --marketplace RaphaelRegnier/vibe-annotations`. The extension's side of it lives in `floating-toolbar.js` (Send to Claude button, session picker, in-progress state) and `badge-manager.js` (the in-progress ring), and talks to the server's `/api/claude*` routes. Send to Claude is shown on local dev sites only.

## Releasing (Chrome Web Store)

1. Bump `version` in `package.json`.
2. **Rewrite the release banner copy** in `floating-toolbar.js` (`injectUpdateBanner`) — it's hardcoded and shown to every user after the update.
3. `pnpm --filter vibe-annotations-extension zip` → `.output/vibe-annotations-extension-<version>-chrome.zip`.
4. Draft the GitHub release `v<version>` — the website's release notes page reads from GitHub Releases. (The banner's button points wherever its copy needs: in 2.2.0, the Claude Code docs page instead of the release tag.)

## Firefox

Same code, built with `build:firefox`. `FIREFOX.md` covers what differs, how to build and how to submit to addons.mozilla.org. Anything that asks for a permission must go through `openPermissionWindow()` there.

## Testing

Unit tests (node:test, no dependencies): `node --test packages/extension/tests/*.test.js`. Everything else is manual: load unpacked in Chrome, navigate to any localhost page.
