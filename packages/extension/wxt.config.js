import { defineConfig } from 'wxt';

// Keep the same manifest shape the Chrome Web Store listing expects. WXT generates
// the actual manifest.json from this config plus discovered entrypoints.
export default defineConfig({
  srcDir: '.',
  outDir: '.output',
  // WXT builds Firefox as MV2 by default; the background code needs MV3 APIs.
  manifestVersion: 3,
  // Avoid clashing with the Next.js website dev server on :3000.
  dev: {
    server: { port: 3010 },
  },
  webExt: {
    startUrls: ['http://localhost:3000'],
    keepProfileChanges: true,
  },
  // The source zip Mozilla reviewers rebuild from (see FIREFOX.md): the repo root,
  // for the lockfile, without the other packages.
  zip: {
    sourcesRoot: '../..',
    excludeSources: ['packages/{claude-mod,server,website}/**'],
  },
  manifest: ({ browser }) => ({
    // addons.mozilla.org refuses names over 45 characters.
    name: browser === 'firefox'
      ? 'Vibe Annotations'
      : 'Vibe Annotations - Visual Feedback for AI Coding Agents',
    description:
      'Visual annotations for localhost dev projects. Send feedback to AI coding agents like Claude & Cursor via MCP.',
    author: 'Raphael Regnier - Spellbind Creative Studio',
    permissions: ['activeTab', 'storage', 'scripting'],
    // '*://*/*' covers the "enable on all sites" annotation flow (http/https).
    // '<all_urls>' is additionally required by chrome.tabs.captureVisibleTab for
    // screenshots — it is NOT satisfied by '*://*/*' (which omits file://, etc.).
    optional_host_permissions: ['*://*/*', '<all_urls>'],
    host_permissions: [
      'http://localhost/*',
      'https://localhost/*',
      'http://127.0.0.1/*',
      'https://127.0.0.1/*',
      'http://0.0.0.0/*',
      'https://0.0.0.0/*',
      'http://*.local/*',
      'https://*.local/*',
      'http://*.test/*',
      'https://*.test/*',
      'http://*.localhost/*',
      'https://*.localhost/*',
      'file:///*',
    ],
    icons: {
      16: 'assets/icons/icon16.png',
      32: 'assets/icons/icon32.png',
      48: 'assets/icons/icon48.png',
      128: 'assets/icons/icon128.png',
    },
    action: {
      default_title: 'Vibe Annotations',
    },
    commands: {
      'toggle-annotate': {
        suggested_key: {
          default: 'Ctrl+Shift+Comma',
          mac: 'Command+Shift+Comma',
        },
        description: 'Toggle annotation mode',
      },
    },
    web_accessible_resources: [
      {
        resources: ['assets/fonts/InterVariable.woff2', 'assets/icons/icon-hq.png'],
        matches: ['<all_urls>'],
      },
    ],
    ...(browser === 'firefox' && {
      browser_specific_settings: {
        gecko: {
          // Permanent: changing it after publishing creates a different add-on.
          id: 'extension@vibe-annotations.com',
          // First version with the Navigation API, which tells us about route changes.
          strict_min_version: '147.0',
          // Mozilla counts data sent to a program on the user's own computer as
          // transmitted. Annotations (page text, URL, screenshots) go to the local server.
          data_collection_permissions: {
            required: ['websiteContent', 'browsingActivity'],
          },
        },
      },
    }),
  }),
});
