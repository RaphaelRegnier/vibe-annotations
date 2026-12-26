import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after, beforeEach } from 'node:test';

// The data folder comes from the home folder when the module loads.
const home = mkdtempSync(path.join(os.tmpdir(), 'vibe-update-'));
process.env.HOME = process.env.USERPROFILE = home;
const cacheFile = path.join(home, '.vibe-annotations', '.update-check');
mkdirSync(path.dirname(cacheFile), { recursive: true });
const { LocalAnnotationsServer } = await import('../lib/server.js');

const servers = [];
let requests = 0;
let answer = () => Response.json({ version: '9.0.0' });
globalThis.fetch = async () => { requests++; return answer(); };
// Output on stdout can corrupt the test runner's own messages on Node 22.
console.log = () => {};

function newServer() {
  const server = new LocalAnnotationsServer();
  servers.push(server);
  return server;
}

beforeEach(() => { requests = 0; rmSync(cacheFile, { force: true }); });
after(() => {
  for (const s of servers) clearInterval(s.watcherSweepInterval);
  rmSync(home, { recursive: true, force: true });
});

test('keeps the latest version for a day, across restarts', async () => {
  const first = newServer();
  assert.equal(first.latestVersion, null);
  await first.checkForUpdates();
  assert.equal(first.latestVersion, '9.0.0');

  const restarted = newServer();
  await restarted.checkForUpdates();
  assert.equal(restarted.latestVersion, '9.0.0');
  assert.equal(requests, 1);

  const cache = JSON.parse(readFileSync(cacheFile, 'utf8'));
  writeFileSync(cacheFile, JSON.stringify({ ...cache, checkedAt: Date.now() - 86_400_001 }));
  answer = () => Response.json({ version: '9.0.1' });
  await restarted.checkForUpdates();
  assert.equal(restarted.latestVersion, '9.0.1');
  assert.equal(requests, 2);
});

test('asks again when the cache only holds the timestamp older versions wrote', async () => {
  writeFileSync(cacheFile, String(Date.now()));
  const server = newServer();
  await server.checkForUpdates();
  assert.equal(requests, 1);
  assert.equal(server.latestVersion, '9.0.1');
});

test('stays unknown when npm cannot be reached', async () => {
  answer = () => { throw new Error('offline'); };
  const server = newServer();
  await server.checkForUpdates();
  assert.equal(server.latestVersion, null);
});
