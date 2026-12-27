# Firefox

Requires Firefox 147 or later, on desktop.

## Build

Needs Node.js 22 or later and pnpm 10 (`npm install -g pnpm@10`). From the repository root (or the root of the source zip):

```bash
pnpm install --frozen-lockfile --filter vibe-annotations-extension
pnpm --filter vibe-annotations-extension build:firefox
```

The extension is in `packages/extension/.output/firefox-mv3/`. The build bundles and minifies the source with WXT (Vite); there is no other processing.

## Try it

`about:debugging#/runtime/this-firefox` → Load Temporary Add-on → `packages/extension/.output/firefox-mv3/manifest.json`.

For local `file://` pages, turn on "Access local files on your computer" in the add-on's Permissions tab.

## What differs from Chrome

- **Permission window** (`entrypoints/permission/`): Firefox only accepts a permission request from a click in one of the extension's own pages, so enabling a site or screenshots opens a small window.
- **Page events** (`lib/content/page-event.js`): objects sent to the page's scripts are cloned into the page, or Firefox hides them.
- **Site patterns** (`sitePattern` in `lib/background/url-filter.js`): no port. Firefox accepts one but never matches it.
- **Manifest** (`wxt.config.js`): shorter name, add-on ID, minimum version and data collection.

## Submit to addons.mozilla.org

1. `pnpm --filter vibe-annotations-extension zip:firefox` writes `-firefox.zip` and `-sources.zip` to `.output/`.
2. Upload `-firefox.zip`, for desktop only. Answer yes to the source code question and upload `-sources.zip`.
3. Notes to reviewers: build steps are in `packages/extension/FIREFOX.md`; the server the extension talks to is `npx vibe-annotations-server init`, running on `127.0.0.1:3846`.

**Data collection.** The manifest declares website content and browsing activity, and Firefox shows both when the extension is installed. Nothing leaves the user's computer through the extension, but Mozilla also counts what is sent to a local program, and annotations (page text, address, screenshots) go to the local server.

Never change the add-on ID (`extension@vibe-annotations.com`) once published: it would become a different add-on.
