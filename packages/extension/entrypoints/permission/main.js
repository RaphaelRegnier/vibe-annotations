// Permission window (Firefox). Firefox accepts permissions.request only from a click
// in one of the extension's own pages, so the background opens this one.
// Opened by openPermissionWindow() in lib/background/permission-window.js.

import { VIBE_STYLES } from '../../lib/content/styles.js';
import { createPermissionModal, siteModalContent, screenshotModalContent } from '../../lib/content/permission-modal.js';

const params = new URLSearchParams(location.search);
const kind = params.get('kind');
const originPattern = params.get('originPattern');
const requestId = params.get('requestId');

const ORIGINS = { site: originPattern, all: '*://*/*', screenshots: '<all_urls>' };

const host = document.createElement('div');
document.body.appendChild(host);
const root = host.attachShadow({ mode: 'open' });
const style = document.createElement('style');
style.textContent = VIBE_STYLES;
root.appendChild(style);

root.appendChild(createPermissionModal(
  kind === 'screenshots' ? screenshotModalContent() : siteModalContent(params.get('hostname')),
  {
    request: async (value) => ({ granted: await chrome.permissions.request({ origins: [ORIGINS[value]] }) }),
    onGranted: async () => {
      // The content script that asked for screenshots waits for its own id.
      if (kind === 'screenshots') await chrome.storage.local.set({ grantedRequestId: requestId });
      else await chrome.runtime.sendMessage({ action: 'sitePermissionGranted', originPattern, tabId: Number(params.get('tabId')) });
      window.close();
    },
    onCancel: () => window.close(),
  },
));
