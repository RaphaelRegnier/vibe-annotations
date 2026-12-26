// Creates and manages the shadow DOM host for all Vibe UI.

import { VIBE_STYLES } from './styles.js';
import VibeAPI from './api-bridge.js';
import VibeEvents from './event-bus.js';

let hostEl = null;
let shadowRoot = null;

function init() {
  if (hostEl) return shadowRoot;

  hostEl = document.createElement('div');
  hostEl.id = 'vibe-annotations-root';
  hostEl.style.cssText = `
    position: fixed !important;
    top: 0 !important;
    left: 0 !important;
    width: 100vw !important;
    height: 100vh !important;
    pointer-events: none !important;
    z-index: 2147483647 !important;
    overflow: visible !important;
  `;

  shadowRoot = hostEl.attachShadow({ mode: 'open' });

  // Inject styles synchronously
  const styleEl = document.createElement('style');
  styleEl.textContent = VIBE_STYLES;
  shadowRoot.appendChild(styleEl);

  // Hidden state is checked async in content.js after init
  // Start hidden to avoid flash, content.js will show if not hidden
  hostEl.style.display = 'none';

  document.body.appendChild(hostEl);

  // Contain composed events at shadow boundary — prevents frameworks
  // from interpreting shadow DOM interactions as "outside clicks", and the
  // page's keyboard shortcuts from reacting to (or blocking) typing in Vibe UI
  for (const type of ['pointerdown', 'mousedown', 'click', 'focusin', 'focusout', 'keydown', 'keypress', 'keyup']) {
    hostEl.addEventListener(type, (e) => e.stopPropagation());
  }

  return shadowRoot;
}

// Keys pressed in Vibe UI stop at the host, so a handler that should run for them
// as well as for keys pressed on the page listens on both.
function addKeydownListener(handler) {
  hostEl?.addEventListener('keydown', handler);
  document.addEventListener('keydown', handler);
}

function removeKeydownListener(handler) {
  hostEl?.removeEventListener('keydown', handler);
  document.removeEventListener('keydown', handler);
}

function getRoot() {
  return shadowRoot;
}

function getHost() {
  return hostEl;
}

function destroy() {
  if (hostEl && hostEl.parentNode) {
    hostEl.parentNode.removeChild(hostEl);
  }
  hostEl = null;
  shadowRoot = null;
}

function hide() {
  if (hostEl) hostEl.style.display = 'none';
  VibeAPI.saveOverlayHidden(true);
}

function show() {
  if (hostEl) hostEl.style.display = '';
  VibeAPI.saveOverlayHidden(false);
  VibeEvents.emit('overlay:shown');
}

function isVisible() {
  return hostEl && hostEl.style.display !== 'none';
}

function toggle() {
  if (isVisible()) { hide(); } else { show(); }
}

const VibeShadowHost = {
  init, getRoot, getHost, destroy, hide, show, isVisible, toggle,
  addKeydownListener, removeKeydownListener,
};
export default VibeShadowHost;
