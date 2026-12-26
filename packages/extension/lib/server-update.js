// Decides whether to tell the user that their annotations server is out of date.

// Updates the global install and restarts the running server.
export const SERVER_UPDATE_COMMAND = 'npx vibe-annotations-server@latest init';

// Servers before this one listen on every network interface, without auth.
const FIRST_LOCAL_ONLY_VERSION = '0.5.6';

export function isOlderVersion(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) < (pb[i] || 0);
  }
  return false;
}

// `latest` is what the server reports in /health:
// - a version: the newest one on npm
// - null: the server couldn't find out (offline)
// - undefined: the server predates this field, so a newer one exists
//
// Returns null when there is nothing to say. `id` identifies the notice, so
// dismissing it lasts until the next release.
export function serverUpdateFor(version, latest) {
  if (!version || latest === null) return null;
  if (latest !== undefined && !isOlderVersion(version, latest)) return null;
  return {
    id: latest || 'unknown',
    current: version,
    latest: latest || null,
    security: isOlderVersion(version, FIRST_LOCAL_ONLY_VERSION),
  };
}
