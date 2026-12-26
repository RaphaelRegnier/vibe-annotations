import os from 'os';

// The API has no authentication, so it must not be reachable from the network:
// listen on loopback only.
//
// WSL2 is the exception. In NAT mode, Windows (where Chrome runs) reported not
// reaching a server in the VM unless it listens on the IPv4 wildcard (#76).
//
// VIBE_ANNOTATIONS_HOST overrides both, for setups that need another address.
export function bindHost({ env = process.env, platform = process.platform, release = os.release() } = {}) {
  if (env.VIBE_ANNOTATIONS_HOST) return env.VIBE_ANNOTATIONS_HOST;
  const isWsl2 = platform === 'linux' && /microsoft-standard|wsl2/i.test(release);
  return isWsl2 ? '0.0.0.0' : '127.0.0.1';
}
