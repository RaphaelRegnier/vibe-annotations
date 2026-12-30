import * as p from '@clack/prompts';
import open from 'open';

const STORES = {
  chrome: {
    name: 'Chrome Web Store',
    url: 'https://chromewebstore.google.com/detail/gkofobaeeepjopdpahbicefmljcmpeof',
  },
  firefox: {
    name: 'Firefox Add-ons',
    url: 'https://addons.mozilla.org/firefox/addon/vibe-annotations/',
  },
};

const BOTH_LINKS = `Chrome:  ${STORES.chrome.url}\n  Firefox: ${STORES.firefox.url}`;

export async function runExtensionStep({ interactive }) {
  if (!interactive) {
    p.log.info(`Install the browser extension if you haven't yet.\n  ${BOTH_LINKS}`);
    return { status: 'link-only' };
  }

  const answer = await p.confirm({
    message: 'Have you already installed the browser extension?',
    initialValue: false,
  });

  if (p.isCancel(answer)) {
    return { status: 'skipped' };
  }

  if (answer === true) {
    p.log.success('Extension confirmed');
    return { status: 'confirmed' };
  }

  const browser = await p.select({
    message: 'Which browser do you use?',
    options: [
      { value: 'chrome', label: 'Chrome', hint: 'or Edge, Brave, Arc, Opera, Vivaldi' },
      { value: 'firefox', label: 'Firefox', hint: '147 or later' },
    ],
  });
  if (p.isCancel(browser)) {
    return { status: 'skipped' };
  }

  const store = STORES[browser];
  p.log.info(`Opening ${store.name}...\n  ${store.url}`);
  try {
    await open(store.url);
  } catch {
    p.log.warn('Could not open the browser automatically — open the link above manually.');
  }

  const waited = await p.confirm({
    message: 'Once installed (or if you want to skip), continue?',
    initialValue: true,
  });
  if (p.isCancel(waited) || waited === false) {
    return { status: 'skipped', url: store.url };
  }
  return { status: 'link-provided', url: store.url };
}

export function extensionSummary(result) {
  switch (result.status) {
    case 'confirmed': return 'confirmed installed';
    case 'link-provided': return `link opened (${result.url})`;
    case 'link-only': return `install it from\n  ${BOTH_LINKS}`;
    case 'skipped': return `NOT installed — install it from${result.url ? ` ${result.url}` : `\n  ${BOTH_LINKS}`}`;
    default: return result.status;
  }
}
