import test from 'node:test';
import assert from 'node:assert';

import {
  injectContentScripts,
  siteContentScripts,
  CONTENT_SCRIPT_FILE,
  BRIDGE_SCRIPT_FILE,
} from '../lib/background/content-scripts.js';

// The isolated content script asks the MAIN-world bridge of its own document for
// React/Vue source info, so wherever content.js runs the bridge must run too.

test('manual injection puts both scripts in every frame', async () => {
  const calls = [];
  const scripting = { executeScript: async (opts) => { calls.push(opts); } };
  await injectContentScripts(scripting, 7);

  assert.strictEqual(calls.length, 2);
  assert.deepStrictEqual(calls[0], { target: { tabId: 7, allFrames: true }, files: [CONTENT_SCRIPT_FILE] });
  assert.deepStrictEqual(calls[1], { target: { tabId: 7, allFrames: true }, files: [BRIDGE_SCRIPT_FILE], world: 'MAIN' });
});

test('enabled-site registrations run both scripts in every frame', () => {
  const [content, bridge] = siteContentScripts('https://app.example.com/*');

  assert.strictEqual(content.id, 'vibe-https___app_example_com__');
  assert.deepStrictEqual(content.matches, ['https://app.example.com/*']);
  assert.deepStrictEqual(content.js, [CONTENT_SCRIPT_FILE]);
  assert.strictEqual(content.world, undefined);
  assert.strictEqual(content.runAt, 'document_idle');

  assert.strictEqual(bridge.id, content.id + '_bridge');
  assert.deepStrictEqual(bridge.matches, content.matches);
  assert.deepStrictEqual(bridge.js, [BRIDGE_SCRIPT_FILE]);
  assert.strictEqual(bridge.world, 'MAIN');
  assert.strictEqual(bridge.runAt, 'document_start');

  for (const s of [content, bridge]) {
    assert.strictEqual(s.allFrames, true, s.id);
    assert.strictEqual(s.persistAcrossSessions, true, s.id);
  }
});

test('manifest bridge script runs in every frame, like the content script', async (t) => {
  // WXT provides defineContentScript as a global at build time.
  globalThis.defineContentScript = (def) => def;
  t.after(() => { delete globalThis.defineContentScript; });
  const { default: bridge } = await import('../entrypoints/bridge.content.js');
  assert.strictEqual(bridge.world, 'MAIN');
  assert.strictEqual(bridge.allFrames, true);
});
