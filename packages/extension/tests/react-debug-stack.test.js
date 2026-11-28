import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

import {
  parseStackLine,
  parseDebugStack,
  collectCandidates,
  resolveCandidates,
  isLibraryUrl,
  cleanSourcePath,
  pathFromUrl,
  pathFromServedUrl,
  isSourceLikePath,
  turbopackModulePath,
  decodeVLQ,
  decodeMappings,
  prepareSourceMap,
  originalPositionFor,
  resolveMapSource,
  findSourceMappingURL,
  parseDataUrlMap,
  loadSourceMap,
  sourceMapCacheStats,
  createModuleVersionTracker,
  resolveFrame,
  readDebugStackSource,
  clearSourceMapCache,
  toLineRange,
} from '../lib/content/react-debug-stack.js';

// Real React 19.3 `_debugStack.stack` strings and a real Vite inline source map
// (mappings only, sourcesContent stripped), captured from a minimal
// React 19.3 + Vite 8 + react-router app on localhost:5199:
//   src/App.jsx: function Header() { return (<header><h1 className="title">…
//   (line 8) and <Link to="/settings"> (line 10).
const fx = JSON.parse(readFileSync(new URL('./fixtures/react19-debug-stacks.json', import.meta.url), 'utf8'));

// --- Minimal VLQ encoder, test-only, to build synthetic maps ---
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function vlq(n) {
  let v = n < 0 ? ((-n) << 1) | 1 : n << 1;
  let s = '';
  do {
    let d = v & 31;
    v >>>= 5;
    if (v) d |= 32;
    s += B64[d];
  } while (v);
  return s;
}
function seg(...ns) { return ns.map(vlq).join(''); }

// Fake fetch: files[url] is a body string, an Error (network error), a
// function (called per request), or { status } for a non-ok response.
function fakeFetch(files) {
  const calls = [];
  const impl = async (url) => {
    calls.push(url);
    let body = files[url];
    if (typeof body === 'function') body = body();
    if (body === undefined) return { ok: false, status: 404, headers: new Map(), text: async () => '' };
    if (body instanceof Error) throw body;
    if (typeof body === 'object' && body.status) return { ok: false, status: body.status, headers: new Map(), text: async () => '' };
    if (typeof body === 'object') return { ok: true, status: 200, headers: new Map([['etag', body.etag]]), text: async () => body.body };
    return { ok: true, status: 200, headers: new Map(), text: async () => body };
  };
  impl.calls = calls;
  return impl;
}

const ORIGIN = 'http://localhost:5199';
const prep = async (raw) => (await prepareSourceMap(raw)).map;

function viteServed(map = fx.viteMap, extra = '') {
  const b64 = Buffer.from(JSON.stringify(map)).toString('base64');
  return 'export {}' + extra + '\n//# sourceMappingURL=data:application/json;base64,' + b64 + '\n';
}

function stack(...frames) {
  return ['Error: react-stack-top-frame', ...frames.map((f) => '    at ' + f)].join('\n');
}
const FACTORY = 'exports.jsxDEV (http://localhost:5173/node_modules/.vite/deps/react_jsx-dev-runtime.js?v=1:196:25)';
const BOTTOM = 'Object.react_stack_bottom_frame (http://localhost:5173/node_modules/.vite/deps/react-dom_client.js?v=1:14139:12)';
const firstUserUrl = (s) => (collectCandidates({ _debugStack: { stack: s } })[0] || { frames: [] }).frames[0];

// ---------------------------------------------------------------------------
// Stack parsing
// ---------------------------------------------------------------------------

test('parseStackLine: V8 named, anonymous, async/new and Firefox frames', () => {
  assert.deepStrictEqual(
    parseStackLine('    at Header (http://localhost:5173/src/App.jsx?t=1795824936620:9:30)'),
    { functionName: 'Header', url: 'http://localhost:5173/src/App.jsx?t=1795824936620', line: 9, column: 30 },
  );
  assert.deepStrictEqual(
    parseStackLine('    at http://localhost:5173/node_modules/.vite/deps/react-router.js?v=c1f56b0e:6557:42'),
    { functionName: null, url: 'http://localhost:5173/node_modules/.vite/deps/react-router.js?v=c1f56b0e', line: 6557, column: 42 },
  );
  assert.strictEqual(parseStackLine('    at async Page (http://localhost:5173/src/App.jsx:9:30)').functionName, 'Page');
  assert.strictEqual(parseStackLine('    at new Foo (http://localhost:5173/src/App.jsx:9:30)').functionName, 'Foo');
  assert.deepStrictEqual(
    parseStackLine('Card@http://localhost:5173/src/Card.tsx?t=1:12:7'),
    { functionName: 'Card', url: 'http://localhost:5173/src/Card.tsx?t=1', line: 12, column: 7 },
  );
  assert.strictEqual(parseStackLine('render/<@http://localhost:5173/src/App.jsx:9:30').url, 'http://localhost:5173/src/App.jsx');
  assert.strictEqual(parseStackLine('Error: react-stack-top-frame'), null);
});

test('parseStackLine keeps URLs with parentheses (route groups, Next app router)', () => {
  assert.deepStrictEqual(
    parseStackLine('    at Login (http://localhost:5173/src/routes/(auth)/Login.jsx?t=1:12:5)'),
    { functionName: 'Login', url: 'http://localhost:5173/src/routes/(auth)/Login.jsx?t=1', line: 12, column: 5 },
  );
  assert.deepStrictEqual(
    parseStackLine('    at Page (webpack-internal:///(app-pages-browser)/./src/app/page.tsx:12:5)'),
    { functionName: 'Page', url: 'webpack-internal:///(app-pages-browser)/./src/app/page.tsx', line: 12, column: 5 },
  );
  assert.strictEqual(
    parseStackLine('    at http://localhost:5173/src/routes/(auth)/Login.jsx:3:9').url,
    'http://localhost:5173/src/routes/(auth)/Login.jsx',
  );
});

test('parseStackLine rejects eval, native and Server Component frames', () => {
  assert.strictEqual(parseStackLine('    at eval (eval at run (http://x/src/a.js:1:2), <anonymous>:3:4)'), null);
  assert.strictEqual(parseStackLine('    at eval at run (http://x/src/a.js:1:2):3:4'), null);
  assert.strictEqual(parseStackLine('    at Array.map (<anonymous>)'), null);
  assert.strictEqual(parseStackLine('    at Page (rsc://React/Server/webpack-internal:///(rsc)/./app/page.tsx?0:12:5)'), null);
  assert.strictEqual(parseStackLine('    at Page (about://React/Server/file:///Users/me/p/app/page.tsx?3:12:5)'), null);
  assert.strictEqual(parseStackLine('fn@http://x/src/a.js line 2 > eval:1:2'), null);
});

test('parseDebugStack drops the JSX factory frame and stops at react_stack_bottom_frame', () => {
  const { frames, trusted } = parseDebugStack(fx.hostInComponent);
  assert.strictEqual(trusted, true);
  assert.strictEqual(frames.length, 1);
  assert.strictEqual(frames[0].functionName, 'Header');
  assert.strictEqual(frames[0].line, 9);
  assert.strictEqual(frames[0].column, 30);
});

test('parseDebugStack drops the factory by raw line, even when it does not parse', () => {
  const { frames } = parseDebugStack(stack('jsxDEV (native)', 'Card (http://localhost:5173/src/Card.jsx:4:7)', BOTTOM));
  assert.deepStrictEqual(frames.map((f) => f.functionName), ['Card']);
});

test('parseDebugStack: stacks without the sentinel are untrusted', () => {
  assert.strictEqual(parseDebugStack(stack(FACTORY, 'main (http://x/src/main.tsx:5:3)')).trusted, false);
  // Real: the root render() call in an entry module has no sentinel either.
  assert.strictEqual(parseDebugStack(fx.iframeRootOwner).trusted, false);
  assert.deepStrictEqual(parseDebugStack(undefined).frames, []);
});

test('parseDebugStack flags React\'s owner-stack cap placeholder', () => {
  const s = stack(
    'UnknownOwner (http://localhost:5173/node_modules/.vite/deps/react_jsx-dev-runtime.js?v=1:80:11)',
    'Object.react_stack_bottom_frame (http://localhost:5173/node_modules/.vite/deps/react_jsx-dev-runtime.js?v=1:184:11)',
  );
  assert.deepStrictEqual(parseDebugStack(s), { frames: [], trusted: false, placeholder: true });
});

test('full stacks: Next app router (webpack-internal), route group, Firefox', () => {
  const next = [
    'Error: react-stack-top-frame',
    '    at exports.jsxDEV (webpack-internal:///(app-pages-browser)/./node_modules/next/dist/compiled/react/cjs/react-jsx-dev-runtime.development.js:323:33)',
    '    at Page (webpack-internal:///(app-pages-browser)/./src/app/page.tsx:12:5)',
    '    at Object.react_stack_bottom_frame (webpack-internal:///(app-pages-browser)/./node_modules/next/dist/compiled/react-dom/cjs/react-dom-client.development.js:22428:20)',
  ].join('\n');
  assert.strictEqual(firstUserUrl(next).url, 'webpack-internal:///(app-pages-browser)/./src/app/page.tsx');
  assert.strictEqual(pathFromUrl(firstUserUrl(next).url), 'src/app/page.tsx');

  const group = stack(FACTORY, 'Login (http://localhost:5173/src/routes/(auth)/Login.jsx?t=1:12:5)', BOTTOM);
  assert.strictEqual(firstUserUrl(group).functionName, 'Login');

  const firefox = [
    'exports.jsxDEV@http://localhost:5173/node_modules/.vite/deps/react_jsx-dev-runtime.js?v=1:196:25',
    'Header@http://localhost:5173/src/App.jsx:9:30',
    'react_stack_bottom_frame@http://localhost:5173/node_modules/.vite/deps/react-dom_client.js?v=1:14139:12',
    'renderWithHooks@http://localhost:5173/node_modules/.vite/deps/react-dom_client.js?v=1:4397:19',
  ].join('\n');
  const ff = parseDebugStack(firefox);
  assert.strictEqual(ff.trusted, true);
  assert.deepStrictEqual(ff.frames.map((f) => f.functionName), ['Header']);
});

test('isLibraryUrl', () => {
  assert.ok(isLibraryUrl('http://localhost:5173/node_modules/.vite/deps/react-dom_client.js?v=1'));
  assert.ok(isLibraryUrl('http://localhost:3000/_next/static/chunks/node_modules_next_dist_client_abc._.js'));
  assert.ok(isLibraryUrl('chrome-extension://abc/content-scripts/content.js'));
  assert.ok(isLibraryUrl('http://localhost:5173/@react-refresh'));
  assert.ok(!isLibraryUrl('http://localhost:5173/src/components/Card.tsx?t=1'));
  assert.ok(!isLibraryUrl('webpack-internal:///(app-pages-browser)/./components/Card.tsx'));
});

// ---------------------------------------------------------------------------
// Candidates: which frames may locate the element
// ---------------------------------------------------------------------------

test('collectCandidates: own JSX site first; library element → owner level', () => {
  const own = collectCandidates({ _debugStack: { stack: fx.hostInComponent } });
  assert.strictEqual(own[0].via, 'element');
  assert.strictEqual(own[0].frames[0].functionName, 'Header');

  // Real fiber shape: <a> (stack inside react-router) → owner <Link> (stack in Header).
  const linkFiber = { _debugStack: { stack: fx.libraryLinkOwner }, _debugOwner: null };
  const levels = collectCandidates({ _debugStack: { stack: fx.libraryLinkAnchor }, _debugOwner: linkFiber });
  assert.deepStrictEqual(levels.map((l) => [l.via, l.frames.length, l.trusted]), [['element', 0, true], ['owner', 1, true]]);
  assert.strictEqual(levels[1].frames[0].url, 'http://localhost:5199/src/App.jsx');
});

test('collectCandidates never reaches an owner through a cut-off stack or the cap placeholder', () => {
  const owner = { _debugStack: { stack: fx.hostInComponent } };
  // Error.stackTraceLimit cut the stack before the sentinel, all library frames.
  const truncated = stack(FACTORY, 'renderTag (http://localhost:5173/node_modules/.vite/deps/lib.js?v=1:1:1)');
  assert.deepStrictEqual(collectCandidates({ _debugStack: { stack: truncated }, _debugOwner: owner }).map((l) => l.frames.length), [0]);
  const placeholder = stack('UnknownOwner (http://localhost:5173/node_modules/.vite/deps/react_jsx-dev-runtime.js?v=1:80:11)', BOTTOM);
  assert.deepStrictEqual(collectCandidates({ _debugStack: { stack: placeholder }, _debugOwner: owner }), []);
});

test('Server Component owners (info objects with debugStack, not _debugStack) end the walk', async () => {
  const serverOwner = { name: 'Page', env: 'Server', debugStack: new Error('x') };
  const levels = collectCandidates({ _debugStack: { stack: fx.libraryLinkAnchor }, _debugOwner: serverOwner });
  assert.deepStrictEqual(levels.map((l) => [l.frames.length, l.trusted]), [[0, true], [0, false]]);
  assert.strictEqual(await resolveCandidates(levels, {}), null);
});

test('resolveCandidates: a frame mapping into a library moves on to the next frame, then to the owner', async () => {
  clearSourceMapCache();
  const bundle = ORIGIN + '/static/js/bundle.js';
  // Single bundle: line 1 → node_modules (an Emotion-style jsx wrapper), line 2 → src/App.jsx:8.
  const map = { version: 3, sources: ['webpack:///./node_modules/@emotion/react/dist/jsx.js', 'webpack:///./src/App.jsx'], names: [],
    mappings: seg(0, 0, 0, 0) + ';' + seg(0, 1, 7, 0) };
  const fetchImpl = fakeFetch({ [bundle]: 'x\n//# sourceMappingURL=data:application/json,' + encodeURIComponent(JSON.stringify(map)) });
  const levels = [{ via: 'element', trusted: true, frames: [{ url: bundle, line: 1, column: 1 }, { url: bundle, line: 2, column: 1 }] }];
  assert.deepStrictEqual(await resolveCandidates(levels, { fetchImpl, origin: ORIGIN }), { filePath: 'src/App.jsx', line: 8, hasSourceMap: true });

  // All frames of the element map into libraries (Next's <Link> in an app chunk) → owner level.
  const owner = { via: 'owner', trusted: true, frames: [{ url: bundle, line: 2, column: 1 }] };
  const onlyLib = { via: 'element', trusted: true, frames: [{ url: bundle, line: 1, column: 1 }] };
  assert.strictEqual((await resolveCandidates([onlyLib, owner], { fetchImpl, origin: ORIGIN })).line, 8);
  // ...but not through an incomplete stack.
  assert.strictEqual(await resolveCandidates([{ ...onlyLib, trusted: false }, owner], { fetchImpl, origin: ORIGIN }), null);
});

test('resolveCandidates: a frame that cannot be resolved ends the search (its caller\'s line is not the element\'s)', async () => {
  clearSourceMapCache();
  const bundle = ORIGIN + '/static/js/bundle.js';
  const noMap = ORIGIN + '/static/js/other.js';
  const map = { version: 3, sources: ['webpack:///./src/App.jsx'], names: [], mappings: seg(0, 0, 7, 0) };
  const fetchImpl = fakeFetch({ [noMap]: 'no map here', [bundle]: '//# sourceMappingURL=data:application/json,' + encodeURIComponent(JSON.stringify(map)) });
  const frames = [{ url: noMap, line: 1, column: 1 }, { url: bundle, line: 1, column: 1 }];
  assert.strictEqual(await resolveCandidates([{ via: 'element', trusted: true, frames }], { fetchImpl, origin: ORIGIN }), null);
  // Also no owner walk after it.
  const owner = { via: 'owner', trusted: true, frames: [{ url: bundle, line: 1, column: 1 }] };
  assert.strictEqual(await resolveCandidates([{ via: 'element', trusted: true, frames: [frames[0]] }, owner], { fetchImpl, origin: ORIGIN }), null);
});

// ---------------------------------------------------------------------------
// URL / path parsing
// ---------------------------------------------------------------------------

test('Vite URL → project-relative path, query stripped', () => {
  assert.strictEqual(pathFromUrl('http://localhost:5173/src/routes/_app/settings/-ui/Profile.tsx?t=123'), 'src/routes/_app/settings/-ui/Profile.tsx');
  assert.strictEqual(pathFromUrl('http://localhost:5173/src/App.tsx?v=abc'), 'src/App.tsx');
  assert.strictEqual(pathFromUrl('http://localhost:5173/app/routes/home.tsx'), 'app/routes/home.tsx');
  // A project folder named like a system dir stays relative.
  assert.strictEqual(pathFromUrl('http://localhost:5173/home/Index.tsx'), 'home/Index.tsx');
  assert.strictEqual(pathFromUrl('http://localhost:5173/src/chunks/Foo.tsx'), 'src/chunks/Foo.tsx');
});

test('Vite /@fs/ stays absolute; Vite base is stripped', () => {
  assert.strictEqual(pathFromUrl('http://localhost:5173/@fs/Users/me/proj/packages/ui/Button.tsx'), '/Users/me/proj/packages/ui/Button.tsx');
  assert.strictEqual(pathFromUrl('http://localhost:5173/@fs/code/acme/ui/Button.tsx'), '/code/acme/ui/Button.tsx');
  assert.strictEqual(pathFromServedUrl('http://localhost:5173/app/src/App.tsx?t=1', '/app/'), 'src/App.tsx');
  assert.strictEqual(pathFromServedUrl('http://localhost:5173/app/@fs/Users/me/x.tsx', '/app/'), '/Users/me/x.tsx');
});

test('webpack-internal URL → source path', () => {
  assert.strictEqual(pathFromUrl('webpack-internal:///(app-pages-browser)/./components/Card.tsx'), 'components/Card.tsx');
  assert.strictEqual(pathFromUrl('webpack-internal:///./src/pages/index.jsx'), 'src/pages/index.jsx');
});

test('without a map only source extensions are reported, never bundles or _next files', () => {
  assert.strictEqual(pathFromUrl('http://localhost:3000/_next/static/chunks/src_app_page_tsx_8f1c2a._.js'), null);
  assert.strictEqual(pathFromUrl('http://localhost:3000/static/js/bundle.js'), null);
  assert.strictEqual(pathFromUrl('http://localhost:3000/main.js'), null);
  assert.strictEqual(pathFromUrl('http://localhost:5173/src/app-config.js'), null);
  assert.strictEqual(pathFromUrl('http://localhost:3000/_next/static/chunks/app/page.tsx'), null);
  assert.ok(isSourceLikePath('src/assets/Icon.tsx'));
  assert.ok(!isSourceLikePath('node_modules/x/index.tsx'));
});

test('Turbopack HMR module frames: the file from ?id=[project]/…, never the chunk line', async () => {
  const chunk = 'http://localhost:3000/_next/static/chunks/next-toy_0w7mzou6dw9e6._.js';
  const url = chunk + '?id=%255Bproject%255D/src/components/LongB.jsx+%255Bapp-client%255D+%2528ecmascript%2529';
  assert.strictEqual(turbopackModulePath(url), 'src/components/LongB.jsx');
  assert.strictEqual(turbopackModulePath(chunk + '?id=%255Bproject%255D/src/My%2520Card.jsx+%255Bapp-client%255D+%2528ecmascript%2529'), 'src/My Card.jsx');
  // Other ?id= query strings are not Turbopack module ids.
  assert.strictEqual(turbopackModulePath('http://localhost:3000/bundle.js?id=42'), null);
  assert.strictEqual(turbopackModulePath('http://localhost:5173/src/Widget.tsx?id=abc'), null);
  assert.strictEqual(turbopackModulePath(chunk), null);
  const fetchImpl = fakeFetch({});
  // A module id that is not a source file (a stylesheet) gives no path at all.
  assert.strictEqual(await resolveFrame({ url: chunk + '?id=%255Bproject%255D/src/styles.css+%255Bapp-client%255D', line: 1, column: 1 }, { fetchImpl, origin: 'http://localhost:3000' }), null);
  assert.deepStrictEqual(await resolveFrame({ url, line: 330, column: 215 }, { fetchImpl, origin: 'http://localhost:3000' }),
    { filePath: 'src/components/LongB.jsx', line: null, hasSourceMap: false });
  assert.strictEqual(fetchImpl.calls.length, 0, 'the chunk map is not consulted');
  // A library module (Next's <Link>) is skipped, so the next frame is tried.
  const lib = chunk + '?id=%255Bproject%255D/node_modules/next/dist/client/app-dir/link.js+%255Bapp-client%255D';
  assert.deepStrictEqual(await resolveFrame({ url: lib, line: 1, column: 1 }, { fetchImpl, origin: 'http://localhost:3000' }), { skip: true });
  const levels = [{ via: 'element', trusted: true, frames: [{ url: lib, line: 1, column: 1 }, { url, line: 2, column: 1 }] }];
  assert.strictEqual((await resolveCandidates(levels, { fetchImpl, origin: 'http://localhost:3000' })).filePath, 'src/components/LongB.jsx');
});

test('cleanSourcePath for source-map `sources` entries', () => {
  assert.strictEqual(cleanSourcePath('webpack://_N_E/./src/components/Card.tsx?abc'), 'src/components/Card.tsx');
  assert.strictEqual(cleanSourcePath('webpack://_N_E/../../packages/ui/src/Button.tsx'), 'packages/ui/src/Button.tsx');
  assert.strictEqual(cleanSourcePath('turbopack:///[project]/src/app/page.tsx'), 'src/app/page.tsx');
  // A route group at the project root is kept; only webpack layers are dropped.
  assert.strictEqual(cleanSourcePath('turbopack:///[project]/(auth)/login/page.tsx'), '(auth)/login/page.tsx');
  assert.strictEqual(cleanSourcePath('webpack-internal:///(app-pages-browser)/./src/x.tsx'), 'src/x.tsx');
  // Turbopack 16 index maps use absolute file URLs.
  assert.strictEqual(cleanSourcePath('file:///Users/me/proj/src/components/Counter.jsx'), '/Users/me/proj/src/components/Counter.jsx');
});

test('resolveMapSource: relative sources resolve against the map URL', () => {
  assert.strictEqual(resolveMapSource('App.jsx', '', fx.viteScriptUrl), 'src/App.jsx');
  assert.strictEqual(resolveMapSource('Card.tsx', '/src/ui/', 'http://localhost:5173/assets/x.js.map'), '/src/ui/Card.tsx');
  assert.strictEqual(resolveMapSource('../ui/Card.tsx', '', 'http://localhost:5173/src/app/x.js.map'), 'src/ui/Card.tsx');
  assert.strictEqual(resolveMapSource('turbopack:///[project]/src/app/page.tsx', '', 'http://x/_next/a.js.map'), 'src/app/page.tsx');
  assert.strictEqual(resolveMapSource('file:///Users/me/p/src/a.jsx', '', 'http://x/_next/a.js.map'), '/Users/me/p/src/a.jsx');
  assert.strictEqual(resolveMapSource('/Users/me/proj/src/App.tsx', '', 'http://localhost:5173/src/App.tsx'), '/Users/me/proj/src/App.tsx');
});

test('findSourceMappingURL takes the last reference', () => {
  assert.strictEqual(findSourceMappingURL('a\n//# sourceMappingURL=a.js.map\nb\n//# sourceMappingURL=b.js.map\n'), 'b.js.map');
  assert.strictEqual(findSourceMappingURL('no map'), null);
});

// ---------------------------------------------------------------------------
// VLQ + mapping
// ---------------------------------------------------------------------------

test('decodeVLQ', () => {
  assert.deepStrictEqual(decodeVLQ('AAAA'), [0, 0, 0, 0]);
  assert.deepStrictEqual(decodeVLQ('AACA'), [0, 0, 1, 0]);
  assert.deepStrictEqual(decodeVLQ('D'), [-1]);
  assert.deepStrictEqual(decodeVLQ('gB'), [16]);
  assert.deepStrictEqual(decodeVLQ(seg(1234, -567)), [1234, -567]);
});

test('decodeMappings accumulates across lines', async () => {
  const m = ';' + seg(0, 0, 1, 0) + ',' + seg(4, 0, 0, 6) + ';' + seg(2, 0, 3, -2);
  const { lines, segments } = await decodeMappings(m);
  assert.strictEqual(segments, 3);
  assert.deepStrictEqual(lines.map((l) => Array.from(l)), [[], [0, 0, 1, 0, 4, 0, 1, 6], [2, 0, 4, 4]]);
});

test('decodeMappings yields by segment count, also inside one long line', { timeout: 5000 }, async () => {
  const oneLine = Array.from({ length: 45000 }, (_, i) => (i ? seg(1, 0, 0, 1) : seg(0, 0, 0, 0))).join(',');
  let slices = 0;
  const { lines, segments } = await decodeMappings(oneLine, async () => { slices++; });
  assert.strictEqual(segments, 45000);
  assert.strictEqual(lines.length, 1);
  assert.strictEqual(slices, 2);
  // Boundaries falling on line ends (40-segment lines) still yield.
  const lines40 = Array.from({ length: 1500 }, () => Array.from({ length: 40 }, () => seg(1, 0, 0, 1)).join(',')).join(';');
  let s2 = 0;
  await decodeMappings(lines40, async () => { s2++; });
  assert.strictEqual(s2, 3);
});

test('prepareSourceMap keeps only decoded segments and sources', async () => {
  const { map, segments } = await prepareSourceMap({ ...fx.viteMap, sourcesContent: ['big source'] });
  assert.ok(segments > 0);
  assert.deepStrictEqual(Object.keys(map).sort(), ['lines', 'sourceRoot', 'sources']);
});

test('real Vite inline map: served 9:30 (jsxDEV("h1")) → App.jsx:8', async () => {
  const map = await prep(fx.viteMap);
  const pos = originalPositionFor(map, 9, 30);
  assert.strictEqual(pos.source, 'App.jsx');
  assert.strictEqual(pos.line, 8);
  assert.strictEqual(resolveMapSource(pos.source, '', fx.viteScriptUrl), 'src/App.jsx');
  // <Link to="/settings"> in Header, from the owner stack: served 16:72 → line 10.
  assert.strictEqual(originalPositionFor(map, 16, 72).line, 10);
});

test('indexed (sectioned) maps, as emitted by Turbopack, incl. a column offset', async () => {
  const inner = { version: 3, sources: ['turbopack:///[project]/src/app/page.tsx'], names: [], mappings: ';;' + seg(4, 0, 11, 2) };
  const map = await prep({ version: 3, sections: [
    { offset: { line: 0, column: 0 }, map: { version: 3, sources: ['x.js'], names: [], mappings: seg(0, 0, 0, 0) } },
    { offset: { line: 100, column: 0 }, map: inner },
  ] });
  assert.strictEqual(originalPositionFor(map, 103, 9).line, 12); // section line 3, col 9
  // A section starting mid-line: columns on its first line are relative to the offset.
  const mid = await prep({ version: 3, sections: [
    { offset: { line: 0, column: 0 }, map: { version: 3, sources: ['a.js'], names: [], mappings: seg(0, 0, 0, 0) } },
    { offset: { line: 0, column: 50 }, map: { version: 3, sources: ['b.jsx'], names: [], mappings: seg(0, 0, 4, 0) + ',' + seg(10, 0, 3, 0) } },
  ] });
  assert.deepStrictEqual([originalPositionFor(mid, 1, 20).source, originalPositionFor(mid, 1, 55).line, originalPositionFor(mid, 1, 62).line], ['a.js', 5, 8]);
  // ...but not on its later lines.
  const two = await prep({ version: 3, sections: [
    { offset: { line: 0, column: 50 }, map: { version: 3, sources: ['b.jsx'], names: [], mappings: seg(0, 0, 0, 0) + ';' + seg(0, 0, 9, 0) + ',' + seg(20, 0, 5, 0) } },
  ] });
  assert.deepStrictEqual([originalPositionFor(two, 2, 6).line, originalPositionFor(two, 2, 25).line], [10, 15]);
  // A position the map does not cover gives no line.
  assert.strictEqual(originalPositionFor(two, 7, 1), null);
});

test('parseDataUrlMap: base64 and URI-encoded', () => {
  const json = JSON.stringify({ version: 3, sources: ['é.tsx'], mappings: '' });
  assert.deepStrictEqual(parseDataUrlMap('data:application/json;charset=utf-8;base64,' + Buffer.from(json).toString('base64')).sources, ['é.tsx']);
  assert.deepStrictEqual(parseDataUrlMap('data:application/json,' + encodeURIComponent(json)).sources, ['é.tsx']);
});

// ---------------------------------------------------------------------------
// Loading + cache
// ---------------------------------------------------------------------------

test('loadSourceMap: same origin only (script and map)', async () => {
  clearSourceMapCache();
  const fetchImpl = fakeFetch({ 'http://cdn.example.com/src/A.tsx': viteServed() });
  assert.strictEqual(await loadSourceMap('http://cdn.example.com/src/A.tsx', { fetchImpl, origin: ORIGIN }), null);
  assert.strictEqual(fetchImpl.calls.length, 0);

  clearSourceMapCache();
  const url = ORIGIN + '/src/B.tsx';
  const f2 = fakeFetch({ [url]: 'x\n//# sourceMappingURL=http://cdn.example.com/B.tsx.map' });
  assert.strictEqual(await loadSourceMap(url, { fetchImpl: f2, origin: ORIGIN }), null);
  assert.deepStrictEqual(f2.calls, [url]);
});

test('loadSourceMap: shares in-flight loads, keeps non-ok results, evicts only on network errors', async () => {
  clearSourceMapCache();
  const fetchImpl = fakeFetch({ [fx.viteScriptUrl]: viteServed() });
  const [a, b] = await Promise.all([
    loadSourceMap(fx.viteScriptUrl, { fetchImpl, origin: ORIGIN }),
    loadSourceMap(fx.viteScriptUrl, { fetchImpl, origin: ORIGIN }),
  ]);
  assert.strictEqual(a.map, b.map);
  assert.strictEqual(fetchImpl.calls.length, 1);

  clearSourceMapCache();
  const missing = ORIGIN + '/src/Missing.tsx';
  const f404 = fakeFetch({ [missing]: { status: 404 } });
  assert.strictEqual(await loadSourceMap(missing, { fetchImpl: f404, origin: ORIGIN }), null);
  assert.strictEqual(await loadSourceMap(missing, { fetchImpl: f404, origin: ORIGIN }), null);
  assert.strictEqual(f404.calls.length, 1, 'a 404 stays cached');

  const flaky = ORIGIN + '/src/Flaky.tsx';
  await assert.rejects(loadSourceMap(flaky, { fetchImpl: fakeFetch({ [flaky]: new TypeError('Failed to fetch') }), origin: ORIGIN }));
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(await loadSourceMap(flaky, { fetchImpl: fakeFetch({ [flaky]: viteServed() }), origin: ORIGIN }), 'retried after the network error');
});

test('loadSourceMap: one entry per script path; LRU by count and by decoded size', { timeout: 10000 }, async () => {
  clearSourceMapCache();
  const v1 = ORIGIN + '/src/App.jsx';
  const v2 = ORIGIN + '/src/App.jsx?t=2';
  const fetchImpl = fakeFetch({ [v1]: viteServed(), [v2]: viteServed() });
  await loadSourceMap(v1, { fetchImpl, origin: ORIGIN });
  await loadSourceMap(v2, { fetchImpl, origin: ORIGIN });
  assert.strictEqual(sourceMapCacheStats().entries, 1);
  assert.deepStrictEqual(fetchImpl.calls, [v1, v2], 'a new ?t= URL is loaded, not served from the old entry');
  // ...and its own map is used, not the old version's.
  clearSourceMapCache();
  const shifted = { ...fx.viteMap, mappings: ';' + fx.viteMap.mappings };
  const vf = fakeFetch({ [v1]: viteServed(), [v2]: viteServed(shifted) });
  assert.strictEqual((await resolveFrame({ url: v1, line: 9, column: 30 }, { fetchImpl: vf, origin: ORIGIN })).line, 8);
  assert.strictEqual((await resolveFrame({ url: v2, line: 10, column: 30 }, { fetchImpl: vf, origin: ORIGIN })).line, 8);
  assert.notStrictEqual((await resolveFrame({ url: v2, line: 9, column: 30 }, { fetchImpl: vf, origin: ORIGIN })).line, 8);

  clearSourceMapCache();
  const files = {};
  for (let i = 0; i < 40; i++) files[ORIGIN + '/src/M' + i + '.tsx'] = viteServed();
  const many = fakeFetch(files);
  for (const u of Object.keys(files)) await loadSourceMap(u, { fetchImpl: many, origin: ORIGIN });
  assert.strictEqual(sourceMapCacheStats().entries, 32);
  // LRU: a recently used entry survives the next eviction (same map object = cache hit).
  const oldest = ORIGIN + '/src/M8.tsx';
  const m1 = (await loadSourceMap(oldest, { fetchImpl: many, origin: ORIGIN })).map;
  files[ORIGIN + '/src/Extra.tsx'] = viteServed();
  await loadSourceMap(ORIGIN + '/src/Extra.tsx', { fetchImpl: many, origin: ORIGIN });
  assert.strictEqual((await loadSourceMap(oldest, { fetchImpl: many, origin: ORIGIN })).map, m1);

  clearSourceMapCache();
  const bigMap = { version: 3, sources: ['big.tsx'], names: [], mappings: Array.from({ length: 2100000 }, () => 'AAAA').join(',') };
  const big = fakeFetch({ [ORIGIN + '/src/Big1.tsx']: viteServed(bigMap), [ORIGIN + '/src/Big2.tsx']: viteServed(bigMap) });
  await loadSourceMap(ORIGIN + '/src/Big1.tsx', { fetchImpl: big, origin: ORIGIN });
  await loadSourceMap(ORIGIN + '/src/Big2.tsx', { fetchImpl: big, origin: ORIGIN });
  assert.deepStrictEqual(sourceMapCacheStats(), { entries: 1, segments: 2100000 }, 'over the segment cap the older map goes');
});

// ---------------------------------------------------------------------------
// Has the code behind a URL changed since the fiber was created?
// ---------------------------------------------------------------------------

test('script already changed when first looked up (cold cache after an edit) → no line, no map-derived file', async () => {
  clearSourceMapCache();
  const chunk = 'http://localhost:3000/_next/static/chunks/app._.js';
  const map = { version: 3, sources: ['file:///Users/me/p/src/components/LongA.jsx'], names: [], mappings: seg(0, 0, 3, 0) };
  const body = 'x\n//# sourceMappingURL=data:application/json,' + encodeURIComponent(JSON.stringify(map));
  const opts = { fetchImpl: fakeFetch({ [chunk]: body }), origin: 'http://localhost:3000' };
  assert.strictEqual(await resolveFrame({ url: chunk, line: 1, column: 1 }, { ...opts, loadedSize: () => 123 }), null);

  clearSourceMapCache();
  const same = Buffer.byteLength(body);
  assert.strictEqual((await resolveFrame({ url: chunk, line: 1, column: 1 }, { ...opts, loadedSize: () => same })).line, 4);

  clearSourceMapCache();
  const vite = ORIGIN + '/src/App.jsx';
  assert.deepStrictEqual(await resolveFrame({ url: vite, line: 9, column: 30 }, { fetchImpl: fakeFetch({ [vite]: viteServed() }), origin: ORIGIN, loadedSize: () => 1 }),
    { filePath: 'src/App.jsx', line: null, hasSourceMap: false }, 'a Vite URL still names the file');
});

test('script changed after its map was cached (warm cache after an edit) → file without line', async () => {
  clearSourceMapCache();
  let version = 0;
  const chunk = 'http://localhost:3000/_next/static/chunks/app._.js';
  const map = { version: 3, sources: ['file:///Users/me/p/src/components/LongA.jsx'], names: [], mappings: seg(0, 0, 3, 0) };
  const body = () => 'x' + version + '\n//# sourceMappingURL=data:application/json,' + encodeURIComponent(JSON.stringify(map));
  const fetchImpl = fakeFetch({ [chunk]: body });
  const opts = { fetchImpl, origin: 'http://localhost:3000' };
  assert.strictEqual((await resolveFrame({ url: chunk, line: 1, column: 1 }, opts)).line, 4);
  assert.strictEqual((await resolveFrame({ url: chunk, line: 1, column: 1 }, opts)).line, 4, 'revalidated, unchanged');
  version = 1;
  assert.deepStrictEqual(await resolveFrame({ url: chunk, line: 1, column: 1 }, opts),
    { filePath: '/Users/me/p/src/components/LongA.jsx', line: null, hasSourceMap: false });
});

test('the first-load size is compared in UTF-8 bytes; an unrecorded load counts as changed', async () => {
  clearSourceMapCache();
  const chunk = 'http://localhost:3000/_next/static/chunks/app._.js';
  const map = { version: 3, sources: ['file:///Users/me/p/src/Café.jsx'], names: [], mappings: seg(0, 0, 3, 0) };
  const body = 'const label = "café";\n//# sourceMappingURL=data:application/json,' + encodeURIComponent(JSON.stringify(map));
  const opts = { fetchImpl: fakeFetch({ [chunk]: body }), origin: 'http://localhost:3000' };
  assert.strictEqual((await resolveFrame({ url: chunk, line: 1, column: 1 }, { ...opts, loadedSize: () => Buffer.byteLength(body) })).line, 4);
  // A page load the bridge did not see (injected late past a full timeline).
  clearSourceMapCache();
  assert.strictEqual(await resolveFrame({ url: chunk, line: 1, column: 1 }, { ...opts, loadedSize: () => undefined }), null);
});

test('revalidation prefers the ETag over the body, and is shared between concurrent clicks', async () => {
  clearSourceMapCache();
  const chunk = 'http://localhost:3000/_next/static/chunks/app._.js';
  const map = { version: 3, sources: ['file:///Users/me/p/src/A.jsx'], names: [], mappings: seg(0, 0, 3, 0) };
  let n = 0;
  const fetchImpl = fakeFetch({ [chunk]: () => ({ etag: 'W/"1"', body: 'v' + (n++) + '\n//# sourceMappingURL=data:application/json,' + encodeURIComponent(JSON.stringify(map)) }) });
  const opts = { fetchImpl, origin: 'http://localhost:3000' };
  await resolveFrame({ url: chunk, line: 1, column: 1 }, opts);
  const [a, b] = await Promise.all([resolveFrame({ url: chunk, line: 1, column: 1 }, opts), resolveFrame({ url: chunk, line: 1, column: 1 }, opts)]);
  assert.deepStrictEqual([a.line, b.line], [4, 4], 'same ETag: unchanged even though the body differs');
  assert.strictEqual(fetchImpl.calls.length, 2, 'one load + one shared revalidation');
});

test('Vite: an importer whose only change is rewritten ?t= imports keeps its exact line', async () => {
  clearSourceMapCache();
  let t = 1;
  const url = fx.viteScriptUrl;
  // After a child module changes, Vite rewrites the importer's import URLs (?t=);
  // the page keeps running the old importer, so its map is still the right one.
  // Two rewritten imports: every ?t= value must be ignored, not only the first.
  const fetchImpl = fakeFetch({ [url]: () => viteServed(fx.viteMap, '\nimport "/src/Child.jsx?t=' + t + '";\nimport "/src/Other.jsx?t=' + t + '";') });
  const opts = { fetchImpl, origin: ORIGIN, vite: true, loadedSize: () => 1 };
  const frame = { url, line: 9, column: 30 };
  assert.strictEqual((await resolveFrame(frame, opts)).line, 8, 'the first-load size is not compared on Vite');
  t = 2;
  assert.strictEqual((await resolveFrame(frame, opts)).line, 8);
  // The same rewrite on a bundler chunk (no vite option) drops the line.
  clearSourceMapCache();
  t = 1;
  const tracked = { fetchImpl, origin: ORIGIN };
  await resolveFrame(frame, { ...tracked, loadedSize: () => Buffer.byteLength(viteServed(fx.viteMap, '\nimport "/src/Child.jsx?t=1";\nimport "/src/Other.jsx?t=1";')) });
  t = 2;
  assert.strictEqual((await resolveFrame(frame, tracked)).line, null);
});

test('Vite: a script edited beyond ?t= values (HMR delivered nothing) keeps the file, drops the line', async () => {
  clearSourceMapCache();
  let body = '\nimport "/src/Child.jsx?t=1";';
  const url = fx.viteScriptUrl;
  const fetchImpl = fakeFetch({ [url]: () => viteServed(fx.viteMap, body) });
  const opts = { fetchImpl, origin: ORIGIN, vite: true };
  const frame = { url, line: 9, column: 30 };
  assert.strictEqual((await resolveFrame(frame, opts)).line, 8);
  body = '\nconst added = 1;\nimport "/src/Child.jsx?t=1";';
  assert.deepStrictEqual(await resolveFrame(frame, opts), { filePath: 'src/App.jsx', line: null, hasSourceMap: false });
});

test('Vite: a same-length edit is caught by the content hash, not only the length', async () => {
  clearSourceMapCache();
  let body = '\nconst a = 1;\nimport "/src/Child.jsx?t=1";';
  const url = fx.viteScriptUrl;
  const fetchImpl = fakeFetch({ [url]: () => viteServed(fx.viteMap, body) });
  const opts = { fetchImpl, origin: ORIGIN, vite: true };
  const frame = { url, line: 9, column: 30 };
  assert.strictEqual((await resolveFrame(frame, opts)).line, 8);
  body = '\nconst a = 2;\nimport "/src/Child.jsx?t=1";';
  assert.strictEqual((await resolveFrame(frame, opts)).line, null);
});

test('Vite: a frame on an older ?t= version keeps the path, drops the line; tracker keeps only ?t= entries', async () => {
  clearSourceMapCache();
  const tracker = createModuleVersionTracker();
  tracker.add([{ name: fx.viteScriptUrl }, { name: ORIGIN + '/src/Other.jsx' }]);
  assert.strictEqual(tracker.isStale(fx.viteScriptUrl), false);
  assert.strictEqual(tracker.size, 0, 'entries without ?t= are not kept');
  tracker.add([{ name: fx.viteScriptUrl + '?t=1795824936620' }]);
  assert.strictEqual(tracker.isStale(fx.viteScriptUrl), true);
  assert.strictEqual(tracker.isStale(fx.viteScriptUrl + '?t=1795824936620'), false);
  // Re-fetching an old version (the map lookup does) must not make it current.
  tracker.add([{ name: fx.viteScriptUrl + '?t=1795824000000' }, { name: fx.viteScriptUrl }]);
  assert.strictEqual(tracker.isStale(fx.viteScriptUrl + '?t=1795824000000'), true);
  assert.strictEqual(tracker.isStale(ORIGIN + '/src/Other.jsx'), false);
  // The newest t wins, whatever the order of entries.
  const t2 = createModuleVersionTracker();
  t2.add([{ name: ORIGIN + '/src/A.jsx?t=5' }, { name: ORIGIN + '/src/A.jsx?t=3' }]);
  assert.strictEqual(t2.isStale(ORIGIN + '/src/A.jsx?t=4'), true);
  const t3 = createModuleVersionTracker();
  t3.add([{ name: ORIGIN + '/src/A.jsx?t=3' }, { name: ORIGIN + '/src/A.jsx?t=5' }]);
  assert.strictEqual(t3.isStale(ORIGIN + '/src/A.jsx?t=4'), true);

  const fetchImpl = fakeFetch({ [fx.viteScriptUrl]: viteServed() });
  const r = await resolveFrame(firstUserUrl(fx.hostInComponent), { fetchImpl, origin: ORIGIN, isStale: (u) => tracker.isStale(u) });
  assert.deepStrictEqual(r, { filePath: 'src/App.jsx', line: null, hasSourceMap: false });
});

// ---------------------------------------------------------------------------
// Resolution
// ---------------------------------------------------------------------------

test('resolveFrame: Vite module with inline map → original file + line', async () => {
  clearSourceMapCache();
  const fetchImpl = fakeFetch({ [fx.viteScriptUrl]: viteServed() });
  const r = await resolveFrame(firstUserUrl(fx.hostInComponent), { fetchImpl, origin: ORIGIN });
  assert.deepStrictEqual(r, { filePath: 'src/App.jsx', line: 8, hasSourceMap: true });
});

test('resolveFrame: Turbopack chunk with external index map and file:// sources', async () => {
  clearSourceMapCache();
  const chunk = 'http://localhost:3000/_next/static/chunks/src_app_page_tsx_8f1c2a._.js';
  const map = { version: 3, sources: [], sections: [{ offset: { line: 0, column: 0 }, map: { version: 3, sources: ['file:///Users/me/p/src/app/page.tsx'], sourcesContent: ['x'], names: [], mappings: ';' + seg(0, 0, 7, 0) } }] };
  const fetchImpl = fakeFetch({ [chunk]: 'x\n//# sourceMappingURL=src_app_page_tsx_8f1c2a._.js.map', [chunk + '.map']: JSON.stringify(map) });
  const r = await resolveFrame({ url: chunk, line: 2, column: 5 }, { fetchImpl, origin: 'http://localhost:3000' });
  assert.deepStrictEqual(r, { filePath: '/Users/me/p/src/app/page.tsx', line: 8, hasSourceMap: true });
});

test('resolveFrame: mapped source inside node_modules is skipped', async () => {
  clearSourceMapCache();
  const url = 'http://localhost:3000/_next/static/chunks/app_layout_x._.js';
  const map = { version: 3, sources: ['turbopack:///[project]/node_modules/lib/x.js'], names: [], mappings: seg(0, 0, 0, 0) };
  const fetchImpl = fakeFetch({ [url]: '//# sourceMappingURL=data:application/json,' + encodeURIComponent(JSON.stringify(map)) });
  assert.deepStrictEqual(await resolveFrame({ url, line: 1, column: 1 }, { fetchImpl, origin: 'http://localhost:3000' }), { skip: true });
});

test('resolveFrame: webpack-internal frames never fetch; a position the map does not cover gives no line', async () => {
  clearSourceMapCache();
  const fetchImpl = fakeFetch({});
  assert.deepStrictEqual(await resolveFrame({ url: 'webpack-internal:///(app-pages-browser)/./src/app/page.tsx', line: 12, column: 5 }, { fetchImpl }),
    { filePath: 'src/app/page.tsx', line: null, hasSourceMap: false });
  assert.strictEqual(fetchImpl.calls.length, 0);
  const vf = fakeFetch({ [fx.viteScriptUrl]: viteServed() });
  assert.deepStrictEqual(await resolveFrame({ url: fx.viteScriptUrl, line: 999, column: 1 }, { fetchImpl: vf, origin: ORIGIN }),
    { filePath: 'src/App.jsx', line: null, hasSourceMap: false });
});

test('resolveFrame: no source map → URL path only for source files, no line', async () => {
  clearSourceMapCache();
  const url = 'http://localhost:5173/src/App.tsx?t=9';
  const r = await resolveFrame({ url, line: 3, column: 1 }, { fetchImpl: fakeFetch({ [url]: 'export default 1' }), origin: 'http://localhost:5173' });
  assert.deepStrictEqual(r, { filePath: 'src/App.tsx', line: null, hasSourceMap: false });
  const bundle = 'http://localhost:3000/static/js/bundle.js';
  assert.strictEqual(await resolveFrame({ url: bundle, line: 3, column: 1 }, { fetchImpl: fakeFetch({ [bundle]: 'x' }), origin: 'http://localhost:3000' }), null);
});

// ---------------------------------------------------------------------------
// readDebugStackSource with fake fibers (the bridge's React 19.1+ branch)
// ---------------------------------------------------------------------------

const identity = { name: 'Header', chain: ['App', 'Header'] };

test('readDebugStackSource: own stack → file + line + identity', async () => {
  clearSourceMapCache();
  const fiber = { _debugStack: { stack: fx.hostInComponent } };
  const r = await readDebugStackSource(fiber, identity, { fetchImpl: fakeFetch({ [fx.viteScriptUrl]: viteServed() }), origin: ORIGIN });
  assert.deepStrictEqual(r, { filePath: 'src/App.jsx', lineRange: '8-18', hasSourceMap: true, componentName: 'Header', ownerChain: ['App', 'Header'] });
});

test('readDebugStackSource: library element → owner\'s JSX site', async () => {
  clearSourceMapCache();
  const linkFiber = { _debugStack: { stack: fx.libraryLinkOwner }, _debugOwner: null };
  const anchor = { _debugStack: { stack: fx.libraryLinkAnchor }, _debugOwner: linkFiber };
  const r = await readDebugStackSource(anchor, identity, { fetchImpl: fakeFetch({ [fx.viteScriptUrl]: viteServed() }), origin: ORIGIN });
  assert.strictEqual(r.filePath, 'src/App.jsx');
  assert.strictEqual(r.lineRange, '10-20');
});

test('readDebugStackSource: a slow map answers in time with identity + URL path; the load still lands in the cache', { timeout: 3000 }, async () => {
  clearSourceMapCache();
  let release;
  const gate = new Promise((r) => { release = r; });
  let calls = 0;
  const slow = async () => { calls++; await gate; return { ok: true, headers: new Map(), text: async () => viteServed() }; };
  const fiber = { _debugStack: { stack: fx.hostInComponent } };
  const t0 = Date.now();
  const r = await readDebugStackSource(fiber, identity, { fetchImpl: slow, origin: ORIGIN, timeoutMs: 30 });
  assert.ok(Date.now() - t0 < 500);
  assert.deepStrictEqual(r, { filePath: 'src/App.jsx', lineRange: null, hasSourceMap: false, componentName: 'Header', ownerChain: ['App', 'Header'] });

  release();
  await new Promise((r2) => setTimeout(r2, 10));
  const again = await readDebugStackSource(fiber, identity, { fetchImpl: slow, origin: ORIGIN, timeoutMs: 1000 });
  assert.strictEqual(again.lineRange, '8-18', 'second click resolves from the finished load');
  assert.strictEqual(calls, 2, 'one load + one revalidation, no second load');
});

test('readDebugStackSource: placeholder or no frame → identity only; nothing at all → null', async () => {
  const placeholder = stack('UnknownOwner (http://localhost:5173/node_modules/.vite/deps/react_jsx-dev-runtime.js?v=1:80:11)', BOTTOM);
  const r = await readDebugStackSource({ _debugStack: { stack: placeholder } }, identity, {});
  assert.deepStrictEqual(r, { filePath: null, lineRange: null, hasSourceMap: false, componentName: 'Header', ownerChain: ['App', 'Header'] });
  assert.strictEqual(await readDebugStackSource({ _debugStack: { stack: placeholder } }, {}, {}), null);
});

test('toLineRange keeps the existing "N-M" style', () => {
  assert.strictEqual(toLineRange(46), '46-56');
  assert.strictEqual(toLineRange(null), null);
});
