// URL validation and filtering for supported origins

export function isLocalhostUrl(url) {
  if (!url) return false;
  try {
    const urlObj = new URL(url);
    if (urlObj.hostname === 'localhost' ||
        urlObj.hostname === '127.0.0.1' ||
        urlObj.hostname === '0.0.0.0') return true;
    if (urlObj.hostname.endsWith('.local') ||
        urlObj.hostname.endsWith('.test') ||
        urlObj.hostname.endsWith('.localhost')) return true;
    if (urlObj.protocol === 'file:') {
      const path = urlObj.pathname.toLowerCase();
      return ['.html', '.htm'].some(ext => path.endsWith(ext)) ||
             (!path.includes('.') || path.endsWith('/'));
    }
    return false;
  } catch { return false; }
}

// Match pattern for a site the user enables, e.g. "https://app.example.com:8443/*".
// Firefox accepts a port here but then never matches it, so the pattern covers
// every port of the host there.
export function sitePattern(url, withPort = !import.meta.env?.FIREFOX) {
  const u = new URL(url);
  return `${u.protocol}//${withPort ? u.host : u.hostname}/*`;
}

export async function isEnabledSite(url) {
  if (!url) return false;
  try {
    const origin = sitePattern(url);
    const result = await chrome.storage.local.get(['vibeEnabledSites']);
    return (result.vibeEnabledSites || []).includes(origin);
  } catch { return false; }
}

export async function isSupportedUrl(url) {
  return isLocalhostUrl(url) || await isEnabledSite(url);
}
