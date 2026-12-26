import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import test from 'node:test';
import express from 'express';
import { bindHost } from '../lib/bind-host.js';
import { validateHost } from '../lib/validate-host.js';
import { LocalAnnotationsServer } from '../lib/server.js';

function accepts(header, options = {}) {
  let allowed = false;
  const res = { status: () => res, json: () => {} };
  validateHost({ host: '127.0.0.1', interfaces: {}, ...options })(
    { headers: { host: header }, socket: { localPort: 3846 } }, res,
    () => { allowed = true; },
  );
  return allowed;
}

test('accepts loopback authorities and rejects unrelated or malformed hosts', () => {
  for (const host of ['localhost', 'LOCALHOST', '127.0.0.1', '[::1]', '0.0.0.0']) {
    assert.equal(accepts(host), true, host);
    assert.equal(accepts(`${host}:3846`), true, host);
  }
  for (const host of [undefined, '', ['localhost'], 'attacker.example:3846',
    'localhost.attacker.example:3846', 'attacker.local:3846', '127.0.0.1.attacker.example:3846',
    'localhost:3847', 'localhost:', 'http://localhost:3846', 'localhost:3846/path',
    'localhost@attacker.example:3846', 'attacker.example@localhost:3846',
    'localhost:3846,attacker.example', ' localhost:3846', '::1:3846']) {
    assert.equal(accepts(host), false, String(host));
  }
});

test('an explicit bind host authorizes only that additional hostname or IP', () => {
  assert.equal(accepts('dev.example:3846', { host: 'DEV.example' }), true);
  assert.equal(accepts('dev.example.attacker.example:3846', { host: 'dev.example' }), false);
  assert.equal(accepts('other.example:3846', { host: 'dev.example' }), false);
  assert.equal(accepts('192.168.1.10:3846', { host: '192.168.1.10' }), true);
  assert.equal(accepts('[fd00::10]:3846', { host: 'fd00::10' }), true);
});

test('wildcard and WSL2 listeners retain local interface access, not arbitrary names', () => {
  const interfaces = { eth0: [{ address: '172.20.1.2' }, { address: 'fd00::10' }] };
  const wslHost = bindHost({ env: {}, platform: 'linux', release: '5.15.167.4-microsoft-standard-WSL2' });
  assert.equal(wslHost, '0.0.0.0');
  for (const host of [wslHost, '::']) {
    const options = { host, interfaces };
    assert.equal(accepts('172.20.1.2:3846', options), true);
    assert.equal(accepts('[fd00::10]:3846', options), true);
    assert.equal(accepts('localhost:3846', options), true);
    assert.equal(accepts('192.168.1.99:3846', options), false);
    assert.equal(accepts('attacker.example:3846', options), false);
  }
  assert.equal(accepts('172.20.1.2:3846', { interfaces }), false);
});

function send(port, { method = 'GET', route = '/health', host = `127.0.0.1:${port}`, headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ hostname: '127.0.0.1', port, path: route, method, headers: { Host: host, ...headers } }, res => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

test('checks every real HTTP route before CORS, body parsing, reads and writes', async t => {
  // Use real routes/transports with in-memory storage, without constructor timers,
  // a fixed listening port, process handlers, or access to the user's data folder.
  const server = Object.create(LocalAnnotationsServer.prototype);
  server.app = express();
  server.loggedProtocolRewrites = new Set();
  server.claudeSessions = new Map();
  server.claudeSent = new Map();
  server.recentlyDeleted = new Map();
  server.watchers = new Map();
  let reads = 0, writes = 0;
  server.loadAnnotations = async () => { reads++; return []; };
  server.saveAnnotations = async () => { writes++; };
  server.setupExpress();
  const listener = server.app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => {
    listener.close(resolve);
    listener.closeAllConnections();
  }));
  await once(listener, 'listening');
  const port = listener.address().port;

  const routes = [
    ['GET', '/health'], ['GET', '/api/annotations'], ['POST', '/api/annotations'],
    ['POST', '/api/annotations/sync'], ['PUT', '/api/annotations/test'],
    ['DELETE', '/api/annotations/test'], ['GET', '/api/export'],
    ['POST', '/api/annotations/test/attachments'], ['GET', '/api/annotations/test/attachments/image'],
    ['DELETE', '/api/annotations/test/attachments/image'], ['GET', '/api/watchers'],
    ['POST', '/api/watchers/stop'], ['GET', '/api/claude'], ['GET', '/api/claude/inbox'],
    ['POST', '/api/claude/sent'], ['POST', '/api/claude/send'], ['POST', '/mcp'],
    ['GET', '/mcp'], ['GET', '/sse'], ['POST', '/messages'], ['OPTIONS', '/api/annotations'],
  ];
  for (const [method, route] of routes) {
    const response = await send(port, {
      method, route, host: `attacker.example:${port}`,
      headers: { Origin: 'http://localhost:3000', 'X-Forwarded-Host': `localhost:${port}` },
    });
    assert.equal(response.status, 403, `${method} ${route}`);
    assert.equal(response.headers['access-control-allow-origin'], undefined);
  }
  const malformed = await send(port, {
    method: 'POST', route: '/api/annotations/sync', host: `attacker.example:${port}`,
    headers: { 'Content-Type': 'application/json' }, body: '{invalid JSON',
  });
  assert.equal(malformed.status, 403);
  assert.equal(reads, 0);
  assert.equal(writes, 0);
  assert.equal(server.claudeSessions.size, 0);

  // Existing clients keep using unauthenticated loopback HTTP. Page Origin and
  // forwarded headers are not the target Host and must not change this policy.
  for (const headers of [{}, { Origin: 'chrome-extension://test' }, { Origin: 'http://localhost:3000' }, { 'X-Forwarded-Host': 'attacker.example' }]) {
    const response = await send(port, { host: `localhost:${port}`, headers });
    assert.equal(response.status, 200);
  }
  assert.equal((await send(port, { route: '/api/annotations' })).status, 200);
  const saved = await send(port, {
    method: 'POST', route: '/api/annotations',
    headers: { Origin: 'chrome-extension://test', 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: 'test', url: 'http://localhost:3000/', comment: 'Change the heading' }),
  });
  assert.equal(saved.status, 200);
  assert.equal(writes, 1);
  assert.equal((await send(port, { route: '/api/claude/inbox?session=test&cwd=test' })).status, 200);
  assert.equal(server.claudeSessions.has('test'), true);
  const tools = await send(port, {
    route: '/mcp', method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  });
  assert.equal(tools.status, 200);
  assert.match(tools.text, /read_annotations/);
  const preflight = await send(port, {
    method: 'OPTIONS', route: '/api/annotations',
    headers: { Origin: 'chrome-extension://test', 'Access-Control-Request-Method': 'POST' },
  });
  assert.equal(preflight.status, 204);
});
