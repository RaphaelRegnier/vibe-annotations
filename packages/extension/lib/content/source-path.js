// Trim a framework-reported source path (absolute machine path, Turbopack /
// webpack module id, Vite URL path) to a project-relative one.

// Folders a project path usually starts at. The first one (in this order)
// that occurs in the path wins, at its last occurrence, and everything from
// it on is kept. `src` comes first so src/app/…, src/components/app/… keep
// their `src/`; Rails app/views, app/models, … are covered by `app`.
const PROJECT_ROOTS = [
  'src',
  'app',        // Next.js App Router, Remix / React Router, Rails
  'components',
  'pages',
  'templates',  // Django
  'static',
  'public',
  'assets',
  'js',
  'css',
  'scss',
  'styles',
];

const ROOT_PATTERNS = PROJECT_ROOTS.map((dir) => [dir, new RegExp('^(?:.*/)?(' + dir + '/.*)$')]);
const ANY_ROOT = new RegExp('(?:^|/)(?:' + PROJECT_ROOTS.join('|') + ')/');

// Folders that hold repositories rather than being one. A `src/` here belongs
// to the machine (GOPATH-style ~/go/src/github.com/org/repo, ~/src/repo,
// /usr/src/repo in Docker images); the repo folder follows it.
const CODE_HOME = '(?:(?:[A-Za-z]:)?/(?:Users|home)/[^/]+/|/mnt/[a-z]/Users/[^/]+/|/root/)(?:(?:dev|code|work|workspace|projects|repos|git|Documents|Desktop)/)?';
const MACHINE_SRC = [
  // always a machine folder
  { re: /^(?:[A-Za-z]:)?\/(?:usr(?:\/local)?|opt|srv)\/src\//, always: true },
  { re: /^(?:.*\/)?go\/src\/(?:(?:github\.com|gitlab\.com|bitbucket\.org)\/[^/]+\/)?/, always: true },
  { re: /^(?:.*\/)?src\/(?:github\.com|gitlab\.com|bitbucket\.org)\/[^/]+\//, always: true },
  // ~/src/…: only when it holds a repo that has its own project folders
  // (~/src/proj/components/…), not when it is the project's src
  // (/home/node/src/lib/utils.ts).
  { re: new RegExp('^' + CODE_HOME + 'src/'), always: false },
];

// An `app/` directory that is the project folder itself, not Next.js / Rails
// `app/`: directly in a home or server directory, a monorepo package, the repo
// folder right after a machine src/, or followed by another project folder.
const PROJECT_FOLDER_PARENT = new RegExp(
  '^(?:' +
    '(?:[A-Za-z]:)?/' + // /app (Docker WORKDIR)
    '|' + CODE_HOME +
    '|/(?:srv|opt|usr|code|data|home|var/www|workspaces)/' +
    '|(?:.*/)?(?:apps|packages)/' +
  ')$',
);

function isProjectFolderApp(before, rel, afterMachineSrc) {
  if (afterMachineSrc && before === '') return true;
  if (/^app\/(?:app|pages|public|templates|static)\//.test(rel)) return true;
  if (/^app\/(?:(?:page|layout|route|loading|error|not-found|template|default|global-error|root|entry\.client|entry\.server)\.[a-z]+$|[(\[@]|(?:routes|views|models|controllers|javascript|helpers|assets|api)\/)/.test(rel)) return false; // framework files right under app/
  if (/(?:^|\/)app\/$/.test(before)) return false; // <WORKDIR named app>/app/… is the framework's app/
  return PROJECT_FOLDER_PARENT.test(before);
}

function machineSrcRest(n) {
  for (const { re, always } of MACHINE_SRC) {
    const m = n.match(re);
    if (!m) continue;
    const rest = n.slice(m[0].length);
    if (always || /^[^/]+\//.test(rest) && ANY_ROOT.test(rest.slice(rest.indexOf('/')))) return rest;
  }
  return null;
}

function matchRoot(n, afterMachineSrc) {
  for (const [dir, re] of ROOT_PATTERNS) {
    const m = n.match(re);
    if (!m) continue;
    const rel = m[1];
    const before = n.slice(0, n.length - rel.length);
    if (dir === 'app' && isProjectFolderApp(before, rel, afterMachineSrc)) {
      // Later roots may still match; otherwise the path inside that folder.
      return matchRoot(rel.slice('app/'.length), false) || rel.slice('app/'.length);
    }
    return rel;
  }
  return null;
}

export function normalizeSourcePath(fp) {
  const n = fp
    .replace(/\\/g, '/')
    .replace(/^\[project\]\//, '')
    .replace(/^\[turbopack\]\//, '')
    .replace(/^\[next\]\//, '')
    .replace(/\?.*$/, '')
    .replace(/#.*$/, '');

  // Only one root applies. Applying every rule in turn cut src/components/…
  // down to components/… and src/app/… down to app/….
  const rest = machineSrcRest(n);
  if (rest !== null) return matchRoot(rest, true) || n;
  return matchRoot(n, false) || n;
}
