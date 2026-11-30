// Content-script injection specs, shared by the manual injection (action click)
// and the dynamic registration for user-enabled sites.
//
// WXT bundles each entrypoint into a single file under content-scripts/:
//   entrypoints/content/index.js  → content-scripts/content.js (ISOLATED world)
//   entrypoints/bridge.content.js → content-scripts/bridge.js  (MAIN world)
//
// Both always run in every frame, like the manifest scripts: the isolated script
// reads React/Vue source info through the MAIN-world bridge of its own document,
// so a frame with one but not the other gets no reply (iframe support, #66).

export const CONTENT_SCRIPT_FILE = 'content-scripts/content.js';
export const BRIDGE_SCRIPT_FILE = 'content-scripts/bridge.js';

export async function injectContentScripts(scripting, tabId) {
  await scripting.executeScript({
    target: { tabId, allFrames: true },
    files: [CONTENT_SCRIPT_FILE],
  });
  await scripting.executeScript({
    target: { tabId, allFrames: true },
    files: [BRIDGE_SCRIPT_FILE],
    world: 'MAIN',
  });
}

// registerContentScripts entries for one user-enabled origin pattern.
export function siteContentScripts(originPattern) {
  const scriptId = 'vibe-' + originPattern.replace(/[^a-zA-Z0-9]/g, '_');
  return [
    {
      id: scriptId, matches: [originPattern],
      js: [CONTENT_SCRIPT_FILE],
      allFrames: true, runAt: 'document_idle', persistAcrossSessions: true
    },
    {
      id: scriptId + '_bridge', matches: [originPattern],
      js: [BRIDGE_SCRIPT_FILE], world: 'MAIN',
      allFrames: true, runAt: 'document_start', persistAcrossSessions: true
    },
  ];
}
