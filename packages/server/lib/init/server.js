import { spawn, spawnSync } from 'child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync, openSync } from 'fs';
import { dirname, join } from 'path';
import { homedir } from 'os';

const PORT = 3846;
const HEALTH_URL = `http://127.0.0.1:${PORT}/health`;
const CONFIG_DIR = join(homedir(), '.vibe-annotations');
const PID_FILE = join(CONFIG_DIR, 'server.pid');
const LOG_FILE = join(CONFIG_DIR, 'server.log');

export async function installServer(pkgMgr) {
  const mgr = pkgMgr || 'npm';
  const args = installArgs(mgr);
  const result = spawnSync(mgr, args, { stdio: 'pipe', encoding: 'utf8' });

  if (result.status === 0) {
    return { ok: true };
  }

  const stderr = (result.stderr || '').toString();
  const permDenied = /EACCES|permission denied/i.test(stderr);
  return { ok: false, permDenied, stderr };
}

function installArgs(mgr) {
  if (mgr === 'pnpm') return ['add', '-g', 'vibe-annotations-server@latest'];
  if (mgr === 'yarn') return ['global', 'add', 'vibe-annotations-server@latest'];
  return ['install', '-g', 'vibe-annotations-server@latest'];
}

// Asks npm rather than the registry directly, to follow the user's registry
// and proxy settings. null when it can't tell (offline, npm missing).
export function latestPublishedVersion() {
  const result = spawnSync('npm', ['view', 'vibe-annotations-server', 'version'], {
    stdio: 'pipe', encoding: 'utf8', timeout: 10_000,
  });
  const version = (result.stdout || '').trim();
  return result.status === 0 && /^\d+\.\d+\.\d+/.test(version) ? version : null;
}

// Restarts through the installed CLI, which knows how to stop the running
// server and wait for the port. Resolves to the version that answers after it.
export async function restartServer() {
  const entry = resolveServerEntry();
  if (!entry) return { ok: false };
  const cli = join(dirname(dirname(entry)), 'bin', 'cli.js');
  const result = spawnSync(process.execPath, [cli, 'restart'], { stdio: 'pipe', encoding: 'utf8', timeout: 30_000 });
  // The first request can fail: it may reuse a connection to the old server.
  const version = result.status === 0 ? await waitForServer() : null;
  return { ok: !!version, version };
}

export async function startServer() {
  if (!existsSync(CONFIG_DIR)) mkdirSync(CONFIG_DIR, { recursive: true });

  const resolved = resolveServerEntry();
  if (!resolved) {
    return { ok: false, reason: 'server-entry-not-found' };
  }

  const out = openSync(LOG_FILE, 'a');
  const err = openSync(LOG_FILE, 'a');
  const child = spawn(process.execPath, [resolved], {
    detached: true,
    stdio: ['ignore', out, err],
    env: { ...process.env, NODE_ENV: 'production' },
  });
  child.unref();
  writeFileSync(PID_FILE, String(child.pid));

  if (await waitForServer()) return { ok: true, pid: child.pid };

  if (existsSync(PID_FILE)) unlinkSync(PID_FILE);
  return { ok: false, reason: 'server-did-not-respond', logFile: LOG_FILE };
}

function resolveServerEntry() {
  const candidates = [];

  try {
    const viaNpm = spawnSync('npm', ['root', '-g'], { stdio: 'pipe', encoding: 'utf8' });
    if (viaNpm.status === 0) {
      const root = viaNpm.stdout.trim();
      candidates.push(join(root, 'vibe-annotations-server', 'lib', 'server.js'));
    }
  } catch {
    // ignore
  }

  try {
    const bundled = new URL('../server.js', import.meta.url);
    candidates.push(bundled.pathname);
  } catch {
    // ignore
  }

  return candidates.find((p) => existsSync(p));
}

// The version of the server that answers, or null after about 5 seconds.
async function waitForServer() {
  for (let i = 0; i < 20; i++) {
    const version = await runningVersion();
    if (version) return version;
    await sleep(250);
  }
  return null;
}

async function runningVersion() {
  try {
    const res = await fetch(HEALTH_URL, { signal: AbortSignal.timeout(1000) });
    if (!res.ok) return null;
    const body = await res.json();
    return body?.status === 'ok' ? body.version || 'unknown' : null;
  } catch {
    return null;
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
