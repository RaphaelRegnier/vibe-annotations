import os from 'os';
import { bindHost } from './bind-host.js';

// Rebinding changes where a name resolves, not the browser's Host header.
// Compare literal authorities; never resolve a request's hostname or trust
// X-Forwarded-Host. Run this before CORS so preflights cannot bypass the check.
export function validateHost({ host = bindHost(), interfaces = os.networkInterfaces() } = {}) {
  const allowed = new Set(['localhost', '127.0.0.1', '[::1]', '0.0.0.0']);
  const authority = name => (name.includes(':') && !name.startsWith('[') ? `[${name}]` : name).toLowerCase();
  allowed.add(authority(host));
  // WSL2 and explicitly configured wildcard listeners can be reached through a
  // local interface's address. This does not authorize arbitrary DNS names.
  if (host === '0.0.0.0' || host === '::') {
    for (const info of Object.values(interfaces).flat()) {
      allowed.add(authority(info.address));
    }
  }

  return (req, res, next) => {
    const header = req.headers.host;
    if (typeof header === 'string') {
      const value = header.toLowerCase();
      const port = req.socket.localPort;
      for (const name of allowed) {
        if (value === name || value === `${name}:${port}`) return next();
      }
    }
    return res.status(403).json({ error: 'Host not allowed' });
  };
}
