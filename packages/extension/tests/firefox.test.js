import test from 'node:test';
import assert from 'node:assert';

import { sitePattern, isEnabledSite } from '../lib/background/url-filter.js';
import { openPermissionWindow } from '../lib/background/permission-window.js';
import { pageDetail } from '../lib/content/page-event.js';

test('site pattern keeps the port, except in Firefox where it would never match', () => {
  assert.strictEqual(sitePattern('https://app.example.com:8443/a?b#c'), 'https://app.example.com:8443/*');
  assert.strictEqual(sitePattern('https://app.example.com:8443/a?b#c', false), 'https://app.example.com/*');
  assert.strictEqual(sitePattern('https://app.example.com/', false), 'https://app.example.com/*');
});

test('an enabled site is recognized by its pattern', async () => {
  globalThis.chrome = { storage: { local: { get: async () => ({ vibeEnabledSites: ['http://app.example.com:8080/*'] }) } } };
  assert.strictEqual(await isEnabledSite('http://app.example.com:8080/page'), true);
  assert.strictEqual(await isEnabledSite('http://other.example.com:8080/page'), false);
  delete globalThis.chrome;
});

test('event detail is cloned into the page only where the browser needs it', () => {
  const detail = { id: 1 };
  assert.strictEqual(pageDetail(detail), detail);

  globalThis.document = { defaultView: 'page' };
  globalThis.cloneInto = (value, target) => ({ value, target });
  assert.deepStrictEqual(pageDetail(detail), { value: detail, target: 'page' });
  delete globalThis.cloneInto;
  delete globalThis.document;
});

test('the permission window replaces one that is already open', async () => {
  const calls = [];
  globalThis.chrome = {
    runtime: { getURL: (p) => `moz-extension://id/${p}` },
    tabs: { query: async () => [{ id: 4 }], remove: async (ids) => calls.push(['remove', ids]) },
    windows: { create: async (o) => calls.push(['create', o.url, o.type]) },
  };
  await openPermissionWindow({ kind: 'site', originPattern: 'https://a.example/*' });
  assert.deepStrictEqual(calls, [
    ['remove', [4]],
    ['create', 'moz-extension://id/permission.html?kind=site&originPattern=https%3A%2F%2Fa.example%2F*', 'popup'],
  ]);
  delete globalThis.chrome;
});
