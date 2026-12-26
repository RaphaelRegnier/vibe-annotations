import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const packageDir = fileURLToPath(new URL('..', import.meta.url));

// A global install can be reached through a symlink (npm link). The server must
// still start there, on every supported Node version. Port 3846 may be taken on
// a dev machine: "address in use" also proves that main() ran.
test('the server starts when launched through a symlinked path', { skip: process.platform === 'win32' }, async (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'vibe-start-'));
  const link = path.join(home, 'linked-package');
  symlinkSync(packageDir, link);
  const child = spawn(process.execPath, [path.join(link, 'lib', 'server.js')], {
    env: { ...process.env, HOME: home },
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
});
