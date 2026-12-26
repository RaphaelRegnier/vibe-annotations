// React 19.1+ source resolution from `fiber._debugStack`.
//
// React ≤18 dev builds put the JSX call site on `fiber._debugSource` (via the
// babel JSX-source transform). React 19 removed `_debugSource`; from 19.1 every
// element created in dev carries `_debugStack`, an Error captured inside the
// JSX factory (jsxDEV / createElement). Its stack has the JSX call site as a
// bundle-space frame (served script URL + line:col), which the script's source
// map turns back into the original file and line. (19.0.x has neither, so
// annotations there keep the component name only.)
//
// Modeled on bippy's getSource (used by react-grab):
//   - drop the leading JSX factory frame,
//   - keep only frames above React's `react_stack_bottom_frame` sentinel,
//   - take the first frame that maps to user code; a frame that maps into a
//     library moves on to the next frame, then to the owner.
// An element created inside a library component (the <a> of a router <Link>)
// uses its owner's `_debugStack`: where the user wrote <Link>. That owner is
// only used when the element's own stack is complete (has the sentinel) and
// all library. React's owner-stack cap placeholder or a stack cut off by
// Error.stackTraceLimit gives no path rather than a wrong one.
//
// A line is only reported when the map is known to describe the code that
// created the fiber: React sets `_debugStack` at fiber creation and never
// refreshes it, while HMR keeps replacing the code behind the URLs. When that
// cannot be shown, the result is the file without a line, or nothing.
//
// Pure functions + injectable fetch/origin so it runs under node:test.
// Imported by the MAIN-world bridge (entrypoints/bridge.content.js).

const BOTTOM_FRAME_RE = /react[-_]stack[-_]bottom[-_]frame/;
// Placeholder React hands out once it stops capturing owner stacks (10,000
// elements created since the last reset). Its frames say nothing about the JSX.
const UNKNOWN_OWNER_RE = /\bUnknownOwner\b/;
const SOURCE_EXT_RE = /\.(?:tsx|ts|jsx|mts|cts|vue|svelte|astro|mdx)$/i;
const MAX_OWNERS = 10;

// ---------------------------------------------------------------------------
// Stack parsing
// ---------------------------------------------------------------------------

// V8:      "    at fn (http://x/(group)/a.tsx?t=1:12:5)" | "    at http://x/a.tsx:12:5"
// Firefox: "fn@http://x/a.tsx:12:5" | "@http://x/a.tsx:12:5"
// Parsed from the end, so URLs may contain parentheses (route groups,
// webpack-internal:///(app-pages-browser)/…).
const V8_NAMED_RE = /^\s*at (.*?) \((.+):(\d+):(\d+)\)\s*$/;
const V8_ANON_RE = /^\s*at (.+):(\d+):(\d+)\s*$/;
const FF_RE = /^\s*([^@]*)@(.+):(\d+):(\d+)\s*$/;

function isUnresolvableUrl(url) {
  return (
    !url ||
    url.startsWith('eval at ') ||
    url.includes('<anonymous>') ||
    url === 'native' ||
    / line \d+ > (?:eval|Function)/.test(url) ||
    // Server Component frames: replayed from the server, not loaded here.
    /^(?:rsc|about):\/\/React\//.test(url)
  );
}

export function parseStackLine(line) {
  let fn = null, url, ln, col;
  let m = V8_NAMED_RE.exec(line);
  if (m) {
    [, fn, url, ln, col] = m;
  } else if ((m = V8_ANON_RE.exec(line))) {
    [, url, ln, col] = m;
  } else if (!/^\s*at /.test(line) && (m = FF_RE.exec(line))) {
    [, fn, url, ln, col] = m;
  } else {
    return null;
  }
  if (isUnresolvableUrl(url)) return null;
  return {
    functionName: (fn || '').replace(/^async /, '').replace(/^new /, '') || null,
    url,
    line: Number(ln),
    column: Number(col),
  };
}

// Split a React `_debugStack` into the frames between the JSX factory and the
// render sentinel. The factory frame is dropped from the raw lines (before
// parsing), so an unparseable factory line cannot shift a user frame out.
//   trusted:     the sentinel was found (stack complete within a render)
//   placeholder: React's owner-stack cap placeholder (no real location)
export function parseDebugStack(stack) {
  const empty = { frames: [], trusted: false, placeholder: false };
  if (typeof stack !== 'string' || !stack) return empty;
  const lines = stack.split('\n');
  // V8 starts with "Error: react-stack-top-frame"; Firefox has no header.
  let i = 0;
  while (i < lines.length && !/^\s*at /.test(lines[i]) && !/@.+:\d+:\d+\s*$/.test(lines[i])) i++;
  if (i >= lines.length) return empty;
  if (UNKNOWN_OWNER_RE.test(lines[i])) return { ...empty, placeholder: true };
  const rest = lines.slice(i + 1);
  const bottom = rest.findIndex((l) => BOTTOM_FRAME_RE.test(l));
  const frames = [];
  for (const l of bottom === -1 ? rest : rest.slice(0, bottom)) {
    const f = parseStackLine(l);
    if (f) frames.push(f);
  }
  return { frames, trusted: bottom !== -1, placeholder: false };
}

// True for frames that are never the user's own source: dependencies, Vite's
// pre-bundled deps / client, extension scripts.
export function isLibraryUrl(url) {
  return (
    !url ||
    /node_modules/i.test(url) ||
    /\/\.vite\/deps\//.test(url) ||
    /\/@vite\//.test(url) ||
    /\/@react-refresh/.test(url) ||
    /\/@id\//.test(url) ||
    /^(?:chrome|moz|safari-web)-extension:/.test(url) ||
    /^(?:node|bun|native):/.test(url)
  );
}

function stackOf(fiber) {
  const e = fiber && fiber._debugStack;
  if (!e) return null;
  try {
    return typeof e === 'string' ? e : (typeof e.stack === 'string' ? e.stack : null);
  } catch {
    return null;
  }
}

// Synchronous (must run before the caller removes its probe attribute): the
// candidate frames for `fiber`, as levels. Level 0 is the element's own stack;
// each later level is an owner, reached only through a complete stack that
// has no user frame by URL. `resolveCandidates` may still walk on to the next
// level when every frame of a level maps into a library.
export function collectCandidates(fiber) {
  const levels = [];
  let cur = fiber;
  for (let i = 0; cur && i <= MAX_OWNERS; i++) {
    const { frames, trusted, placeholder } = parseDebugStack(stackOf(cur));
    if (placeholder) break;
    levels.push({ via: i === 0 ? 'element' : 'owner', frames: frames.filter((f) => !isLibraryUrl(f.url)), trusted });
    if (!trusted) break;
    cur = cur._debugOwner; // a Server Component owner is an info object without _debugStack: stops here
  }
  return levels;
}

// ---------------------------------------------------------------------------
// URL / path helpers
// ---------------------------------------------------------------------------

function stripQueryHash(s) {
  return s.replace(/[?#].*$/, '');
}

// Resolve "." / ".." segments; leading ".." that would climb above the root are
// dropped (webpack://_N_E/../../packages/ui/src/Button.tsx → packages/ui/src/…).
function normalizeSegments(p) {
  const abs = p.startsWith('/');
  const out = [];
  for (const seg of p.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') { out.pop(); continue; }
    out.push(seg);
  }
  return (abs ? '/' : '') + out.join('/');
}

// Path from an http(s) URL served by the dev server: project-relative, except
// Vite's /@fs/<absolute path> for files outside the root. `base` is the dev
// server's public base (Vite `base`, e.g. "/app/"), stripped when present.
export function pathFromServedUrl(url, base = '/') {
  let pathname;
  try { pathname = new URL(url).pathname; } catch { return null; }
  try { pathname = decodeURIComponent(pathname); } catch { /* keep */ }
  if (base && base !== '/' && pathname.startsWith(base)) pathname = '/' + pathname.slice(base.length);
  if (pathname.startsWith('/@fs/')) return normalizeSegments(pathname.slice(4));
  return normalizeSegments(pathname).replace(/^\//, '') || null;
}

// Strip bundler schemes/namespaces from a source-map `sources` entry or a
// bundler module id and return a project-relative path (or an absolute fs path;
// the isolated world's normalizeSourcePath trims that to src/…, app/…).
export function cleanSourcePath(p) {
  if (!p) return null;
  let s = String(p);
  if (s.startsWith('webpack-internal:///')) {
    // webpack-internal:///(app-pages-browser)/./src/x.tsx: the (…) is a layer
    s = s.slice('webpack-internal:///'.length).replace(/^\([^)/]*\)\//, '');
  }
  s = s
    .replace(/^(?:webpack|rspack):\/\/[^/]*\//, '') // webpack://_N_E/./src/x.tsx
    .replace(/^turbopack:\/\/\/?/, '')
    .replace(/^file:\/\//, '')
    .replace(/^\/?\[project\]\//, ''); // turbopack:///[project]/(auth)/x.tsx keeps (auth)
  s = stripQueryHash(s);
  try { s = decodeURIComponent(s); } catch { /* keep */ }
  s = normalizeSegments(s);
  return s || null;
}

// A path is reportable as a source file without a source map only when it has
// a source extension (TS/JSX/SFC); plain .js URLs may be bundles.
export function isSourceLikePath(p) {
  return !!p && SOURCE_EXT_RE.test(p) && !/(?:^|\/)(?:node_modules|_next)\//.test(p);
}

// Path from the frame URL alone (no source map), or null.
export function pathFromUrl(url, base = '/') {
  if (!url) return null;
  const p = /^webpack-internal:/.test(url) ? cleanSourcePath(url) : pathFromServedUrl(url, base);
  return isSourceLikePath(p) ? p : null;
}

// Turbopack evaluates HMR-updated modules as `<chunk>.js?id=<module id>` with
// module-relative positions; the chunk's own map does not describe them. The
// id names the file: "[project]/src/My Card.jsx [app-client] (ecmascript)".
// Returns the file path, or null when the URL carries no Turbopack module id.
export function turbopackModulePath(url) {
  let id;
  try { id = new URL(url).searchParams.get('id'); } catch { return null; }
  try { id = decodeURIComponent(id || ''); } catch { /* keep */ }
  if (!id.startsWith('[project]/')) return null;
  return cleanSourcePath(id.replace(/(?: \[[^\]]*\]| \([^)]*\))+$/, ''));
}

// ---------------------------------------------------------------------------
// Source maps (VLQ decoder + lookup)
// ---------------------------------------------------------------------------

const B64_INDEX = (() => {
  const t = new Int8Array(128).fill(-1);
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  for (let i = 0; i < B64.length; i++) t[B64.charCodeAt(i)] = i;
  return t;
})();

// Decode a VLQ segment string ("AAgBC") into integers.
export function decodeVLQ(str) {
  const out = [];
  let value = 0;
  let shift = 0;
  for (let i = 0; i < str.length; i++) {
    const d = B64_INDEX[str.charCodeAt(i)];
    if (d === undefined || d < 0) throw new Error('Invalid VLQ char: ' + str[i]);
    value += (d & 31) << shift;
    if (d & 32) {
      shift += 5;
    } else {
      const neg = value & 1;
      value >>>= 1;
      out.push(neg ? -value : value);
      value = 0;
      shift = 0;
    }
  }
  return out;
}

const SEGMENTS_PER_SLICE = 20000;
const nextTask = () => new Promise((r) => setTimeout(r, 0));

// mappings → { lines: Int32Array[] (4 ints per segment: genCol, srcIdx,
// srcLine, srcCol; absolute, 0-based), segments }. Yields to the event loop
// every SEGMENTS_PER_SLICE segments, wherever lines break, so a huge map
// cannot block the page (and the caller's reply timer).
export async function decodeMappings(mappings, onSlice = nextTask) {
  const lines = [];
  let buf = [];
  let genCol = 0, srcIdx = 0, srcLine = 0, srcCol = 0;
  let segments = 0, sliced = 0;
  let start = 0;
  const flushSegment = (end) => {
    if (end <= start) return;
    const v = decodeVLQ(mappings.slice(start, end));
    genCol += v[0];
    if (v.length >= 4) {
      srcIdx += v[1]; srcLine += v[2]; srcCol += v[3];
      buf.push(genCol, srcIdx, srcLine, srcCol);
      segments++;
    }
  };
  for (let i = 0; i <= mappings.length; i++) {
    const c = i < mappings.length ? mappings[i] : ';';
    if (c !== ',' && c !== ';') continue;
    flushSegment(i);
    start = i + 1;
    if (c === ';') {
      lines.push(Int32Array.from(buf));
      buf = [];
      genCol = 0;
    }
    if (segments - sliced >= SEGMENTS_PER_SLICE) { sliced = segments; await onSlice(); }
  }
  return { lines, segments };
}

// Decode every (sub)map once and keep only what lookups need: the decoded
// segments and `sources` / `sourceRoot` (no sourcesContent, no raw mappings).
// Returns { map, segments }.
export async function prepareSourceMap(raw) {
  if (!raw) return null;
  if (Array.isArray(raw.sections)) {
    const sections = [];
    let segments = 0;
    for (const s of raw.sections) {
      const sub = s && s.map ? await prepareSourceMap(s.map) : null;
      if (!sub) continue;
      sections.push({ offset: s.offset || { line: 0, column: 0 }, map: sub.map });
      segments += sub.segments;
    }
    return { map: { sections }, segments };
  }
  if (typeof raw.mappings !== 'string') return null;
  const { lines, segments } = await decodeMappings(raw.mappings);
  return { map: { lines, sources: raw.sources || [], sourceRoot: raw.sourceRoot || '' }, segments };
}

// Map a 1-based line / 1-based column (as in V8 stacks) to the original
// position, in a map prepared by prepareSourceMap. Handles indexed maps
// (`sections`, emitted by Turbopack).
// Returns { source, sourceRoot, line (1-based), column (0-based) } or null.
export function originalPositionFor(map, line, column) {
  if (!map) return null;
  if (map.sections) {
    let hit = null;
    for (const s of map.sections) {
      const o = s.offset;
      if (o.line < line - 1 || (o.line === line - 1 && o.column <= column - 1)) hit = s;
      else break;
    }
    if (!hit) return null;
    const l = line - hit.offset.line;
    const c = l === 1 ? column - hit.offset.column : column;
    return originalPositionFor(hit.map, l, c);
  }
  const segs = map.lines[line - 1];
  if (!segs || !segs.length) return null;
  const col0 = column - 1;
  let best = 0;
  for (let k = 0; k < segs.length; k += 4) {
    if (segs[k] <= col0) best = k;
    else break;
  }
  const src = map.sources[segs[best + 1]];
  if (src == null) return null;
  return { source: src, sourceRoot: map.sourceRoot, line: segs[best + 2] + 1, column: segs[best + 3] };
}

// Resolve a `sources` entry against sourceRoot + the map's own URL.
export function resolveMapSource(source, sourceRoot, mapUrl, base = '/') {
  const joined = sourceRoot ? sourceRoot.replace(/\/?$/, '/') + source : source;
  if (/^[a-z][a-z0-9+.-]*:/i.test(joined)) {
    return /^https?:/i.test(joined) ? pathFromServedUrl(joined, base) : cleanSourcePath(joined);
  }
  // An absolute path in `sources` is a file-system path, not a URL path.
  if (joined.startsWith('/')) return normalizeSegments(joined);
  if (mapUrl && /^https?:/.test(mapUrl)) {
    try { return pathFromServedUrl(new URL(joined, mapUrl).href, base); } catch { /* fall through */ }
  }
  return cleanSourcePath(joined);
}

// Last `//# sourceMappingURL=` in a script.
export function findSourceMappingURL(code) {
  const re = /\/\/[#@]\s*sourceMappingURL=([^\s'"]+)/g;
  let m, last = null;
  while ((m = re.exec(code))) last = m[1];
  return last;
}

export function parseDataUrlMap(dataUrl) {
  const comma = dataUrl.indexOf(',');
  if (comma === -1) return null;
  const meta = dataUrl.slice(5, comma);
  const body = dataUrl.slice(comma + 1);
  if (!/;base64/i.test(meta)) return JSON.parse(decodeURIComponent(body));
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return JSON.parse(new TextDecoder().decode(bytes));
}

// ---------------------------------------------------------------------------
// Script versions + source-map cache
// ---------------------------------------------------------------------------

// One entry per script path (query stripped), so HMR versions of a module
// replace each other instead of piling up; LRU, capped by entry count and by
// decoded segments (16 bytes each).
const CACHE_MAX_ENTRIES = 32;
const CACHE_MAX_SEGMENTS = 4000000;
const mapCache = new Map(); // key → entry

export function clearSourceMapCache() {
  mapCache.clear();
}

export function sourceMapCacheStats() {
  let segments = 0;
  for (const e of mapCache.values()) segments += e.segments || 0;
  return { entries: mapCache.size, segments };
}

function cacheKey(url) {
  return stripQueryHash(url);
}

function sameOrigin(url, origin) {
  if (!origin) return true;
  try { return new URL(url).origin === origin; } catch { return false; }
}

function byteLength(text) {
  return new TextEncoder().encode(text).length;
}

// FNV-1a over the text, to notice a changed script without an ETag.
function hashText(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// Vite rewrites the `?t=<ms>` of an importer's imports when a child module
// changes; the importer itself has not changed, so those values do not count.
function fingerprint(res, text, vite) {
  if (vite) {
    const norm = text.replace(/[?&]t=\d+/g, '');
    return 'vite:' + norm.length + ':' + hashText(norm);
  }
  const etag = res.headers && typeof res.headers.get === 'function' ? res.headers.get('etag') : null;
  return etag ? 'etag:' + etag : 'body:' + text.length + ':' + hashText(text);
}

function evictOverCap() {
  let segments = 0;
  for (const e of mapCache.values()) segments += e.segments || 0;
  while (mapCache.size > CACHE_MAX_ENTRIES || (segments > CACHE_MAX_SEGMENTS && mapCache.size > 1)) {
    const [k, e] = mapCache.entries().next().value;
    mapCache.delete(k);
    segments -= e.segments || 0;
  }
}

async function fetchMap(scriptUrl, text, fetchImpl, origin) {
  const ref = findSourceMappingURL(text);
  if (!ref) return null;
  if (ref.startsWith('data:')) return { ...(await prepareSourceMap(parseDataUrlMap(ref))), mapUrl: scriptUrl };
  const mapUrl = new URL(ref, scriptUrl).href;
  if (!sameOrigin(mapUrl, origin)) return null;
  const mres = await fetchImpl(mapUrl, { credentials: 'same-origin', cache: 'no-cache' });
  if (!mres || !mres.ok) return null;
  const prepared = await prepareSourceMap(JSON.parse(await mres.text()));
  return prepared ? { ...prepared, mapUrl } : null;
}

// Load (or revalidate) the map for a script URL. Resolves to
//   { map, mapUrl, changed }  or null (no map / not same origin / not ok)
// `changed` is how far the map can be trusted for frames created when the
// page first ran this script:
//   false        the map describes that code: lines are exact
//   'later'      the script changed after the map was cached: the map still
//                describes the old code (right file), but the file has moved on
//   'before'     the script already differed from what the page ran when the
//                map was first loaded (or the page's load was not recorded):
//                the map may describe newer code, nothing is trustworthy
// With `vite` (one module per URL; updates get a new ?t= URL while the page
// keeps running the old module) the script is still revalidated, but its text
// is compared with the `?t=<ms>` values removed, so an importer whose only
// change is rewritten imports stays exact; the first-load size check is
// skipped (the served text legitimately differs from what the page ran).
// Loads are never aborted: a click that times out returns its fallback, the
// load finishes into the cache for the next click. Only network errors evict.
export function loadSourceMap(scriptUrl, { fetchImpl, origin, loadedSize, vite = false } = {}) {
  const key = cacheKey(scriptUrl);
  let entry = mapCache.get(key);
  if (entry && entry.url !== scriptUrl) entry = null;

  if (!entry) {
    entry = { url: scriptUrl, segments: 0, changed: false, fingerprint: null, revalidating: null, settled: false };
    entry.promise = (async () => {
      if (!fetchImpl || !sameOrigin(scriptUrl, origin)) return null;
      const res = await fetchImpl(scriptUrl, { credentials: 'same-origin', cache: 'no-cache' });
      if (!res || !res.ok) return null;
      const text = await res.text();
      entry.fingerprint = fingerprint(res, text, vite);
      // loadedSize(url): bytes the page loaded, undefined when not recorded
      if (!vite && loadedSize && loadedSize(scriptUrl) !== byteLength(text)) entry.changed = 'before';
      const loaded = await fetchMap(scriptUrl, text, fetchImpl, origin);
      if (!loaded) return null;
      entry.segments = loaded.segments;
      evictOverCap();
      return loaded;
    })();
    mapCache.set(key, entry);
    evictOverCap();
    entry.promise.then(() => { entry.settled = true; }, () => { if (mapCache.get(key) === entry) mapCache.delete(key); });
    return entry.promise.then((l) => (l ? { map: l.map, mapUrl: l.mapUrl, changed: entry.changed } : null));
  }

  mapCache.delete(key);
  mapCache.set(key, entry); // LRU touch
  // Cached: check the script has not changed since (a 304 when it has not).
  // A load still in flight is shared as is.
  const revalidate = entry.settled;
  return entry.promise.then(async (loaded) => {
    if (!loaded) return null;
    if (revalidate && !entry.changed && entry.fingerprint && fetchImpl) {
      if (!entry.revalidating) {
        entry.revalidating = (async () => {
          try {
            const res = await fetchImpl(scriptUrl, { credentials: 'same-origin', cache: 'no-cache' });
            if (res && res.ok && fingerprint(res, await res.text(), vite) !== entry.fingerprint) entry.changed = 'later';
          } catch { /* keep what we know */ }
          entry.revalidating = null;
        })();
      }
      await entry.revalidating;
    }
    return { map: loaded.map, mapUrl: loaded.mapUrl, changed: entry.changed };
  });
}

// ---------------------------------------------------------------------------
// Vite HMR versions
// ---------------------------------------------------------------------------

// Vite re-imports an updated module as `<path>?t=<timestamp>`; a frame whose
// `t` is older than the newest loaded `t` for its path points into code that is
// no longer running. Compared by timestamp, not by load order (the map lookup
// itself re-fetches old URLs). Only `?t=` entries are kept.
function hmrTimestamp(url) {
  const m = /[?&]t=(\d+)/.exec(url);
  return m ? Number(m[1]) : 0;
}

export function createModuleVersionTracker() {
  const newest = new Map(); // path (no query) → newest `t`
  return {
    add(entries) {
      for (const e of entries) {
        const t = e && e.name ? hmrTimestamp(e.name) : 0;
        if (!t) continue;
        const key = cacheKey(e.name);
        if (!(newest.get(key) >= t)) newest.set(key, t);
      }
    },
    isStale(url) {
      const t = newest.get(cacheKey(url));
      return t !== undefined && t > hmrTimestamp(url);
    },
    get size() { return newest.size; },
  };
}

// ---------------------------------------------------------------------------
// Resolution
// ---------------------------------------------------------------------------

// Resolve one frame → { filePath, line, hasSourceMap } | { skip: true } | null.
// `line` is null whenever it cannot be shown to be current. `skip` means the
// frame maps into a library: the caller tries the next candidate.
export async function resolveFrame(frame, { fetchImpl, origin, base = '/', isStale, loadedSize, vite } = {}) {
  if (!frame || !frame.url) return null;
  const urlPath = pathFromUrl(frame.url, base);
  const noLine = (p) => (p ? { filePath: p, line: null, hasSourceMap: false } : null);

  // webpack eval-devtool module ids: the URL is already the source path; the
  // line refers to the transformed module.
  if (!/^https?:/.test(frame.url)) return noLine(urlPath);
  // Turbopack HMR module inside a chunk: the file, never the chunk's line.
  const idPath = turbopackModulePath(frame.url);
  if (idPath) return /(?:^|\/)node_modules\//.test(idPath) ? { skip: true } : noLine(isSourceLikePath(idPath) ? idPath : null);

  const loaded = await loadSourceMap(frame.url, { fetchImpl, origin, loadedSize, vite });
  if (!loaded) return noLine(urlPath);
  if (loaded.changed === 'before') return noLine(urlPath); // map is for newer code
  const pos = originalPositionFor(loaded.map, frame.line, frame.column);
  if (!pos) return noLine(urlPath);
  const filePath = resolveMapSource(pos.source, pos.sourceRoot, loaded.mapUrl, base);
  if (!filePath || /(?:^|\/)node_modules\//.test(filePath)) return { skip: true };
  if (loaded.changed === 'later' || (isStale && isStale(frame.url))) return noLine(filePath);
  return { filePath, line: pos.line, hasSourceMap: true };
}

// Try the candidate levels in order; within a level, frame by frame. Only a
// frame that maps into a library moves on (to the next frame, then to the
// owner level, if this level's stack was complete). A frame that cannot be
// resolved ends the search: its caller's line is not this element's.
export async function resolveCandidates(levels, opts = {}) {
  for (const level of levels) {
    for (const frame of level.frames) {
      const r = await resolveFrame(frame, opts);
      if (!r || !r.skip) return r;
    }
    if (!level.trusted) return null;
  }
  return null;
}

export function toLineRange(line) {
  return line ? line + '-' + (line + 10) : null;
}

// The React 19.1+ branch of the bridge's readFromFiber: returns a Promise of the
// bridge result shape { filePath, lineRange, hasSourceMap, componentName,
// ownerChain }, or null when there is neither a source nor a name.
// The fiber is read synchronously; only the map lookup is async and it is
// capped at `timeoutMs` (the isolated world waits 1500 ms). A slow or failed
// lookup still answers with the component identity (and the URL path when it
// is a source file), never with nothing.
export function readDebugStackSource(fiber, identity = {}, opts = {}) {
  const { timeoutMs = 1000, base = '/' } = opts;
  const shape = (src) => ({
    filePath: src ? src.filePath : null,
    lineRange: src ? toLineRange(src.line) : null,
    hasSourceMap: !!(src && src.hasSourceMap),
    componentName: identity.name || null,
    ownerChain: identity.chain || null,
  });
  const identityOnly = () => (identity.name ? shape(null) : null);

  const levels = collectCandidates(fiber);
  const first = levels.length && levels[0].frames[0];
  const urlFallback = first ? pathFromUrl(first.url, base) : null;
  const partial = () => (urlFallback ? shape({ filePath: urlFallback, line: null, hasSourceMap: false }) : identityOnly());
  if (!levels.some((l) => l.frames.length)) return Promise.resolve(identityOnly());

  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(partial()), timeoutMs); });
  const work = resolveCandidates(levels, opts).then(
    (r) => (r && r.filePath ? shape(r) : identityOnly()),
    () => partial(),
  );
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}
