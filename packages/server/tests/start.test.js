import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { bindHost } from '../lib/bind-host.js';

const packageDir = fileURLToPath(new URL('..', import.meta.url));

// A global install can be reached through a symlink (npm link). The server must
// still start there, on every supported Node version. Port 3846 may be taken on
// a dev machine: "address in use" also proves that main() ran.
test('the server starts when launched through a symlinked path', { skip: process.platform === 'win32' }, async (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'vibe-start-'));
  const link = path.join(home, 'linked-package');
  symlinkSync(packageDir, link);
  const child = spawn(process.execPath, [path.join(link, 'lib', 'server.js')], {
    env: { ...process.env, HOME: home, VIBE_ANNOTATIONS_HOST: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    child.kill('SIGKILL');
    rmSync(home, { recursive: true, force: true });
  });

  let output = '';
  const started = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 8000);
    const finish = (value) => { clearTimeout(timer); resolve(value); };
    const read = (chunk) => {
      output += chunk;
      if (/server running on|EADDRINUSE/.test(output)) finish(true);
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.on('close', () => finish(/server running on|EADDRINUSE/.test(output)));
  });
  assert.ok(started, `server exited without starting. Output: ${output || '(none)'}`);

  // Only our own server tells us which address this version listens on.
  if (!/server running on/.test(output) || bindHost({ env: {} }) !== '127.0.0.1') return;
  assert.equal(await connects('127.0.0.1'), true);
  const lan = Object.values(os.networkInterfaces()).flat()
    .filter(i => i.family === 'IPv4' && !i.internal);
  for (const { address } of lan) {
    assert.equal(await connects(address), false, `reachable from the network on ${address}`);
  }
});

function connects(host) {
  return new Promise((resolve) => {
    const socket = net.connect({ port: 3846, host });
    const done = (ok) => { socket.destroy(); resolve(ok); };
    socket.setTimeout(1000, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

test('listens on loopback, except in WSL2 or when overridden', () => {
  const host = (platform, release, env = {}) => bindHost({ platform, release, env });
  assert.equal(host('darwin', '25.1.0'), '127.0.0.1');
  assert.equal(host('win32', '10.0.26100'), '127.0.0.1');
  assert.equal(host('linux', '6.8.0-45-generic'), '127.0.0.1');
  // WSL1 shares the Windows network stack, so loopback works there.
  assert.equal(host('linux', '4.4.0-19041-Microsoft'), '127.0.0.1');
  assert.equal(host('linux', '5.15.167.4-microsoft-standard-WSL2'), '0.0.0.0');
  assert.equal(host('darwin', '25.1.0', { VIBE_ANNOTATIONS_HOST: '0.0.0.0' }), '0.0.0.0');
});
