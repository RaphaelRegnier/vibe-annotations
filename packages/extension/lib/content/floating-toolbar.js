// Floating pill toolbar — always visible, bottom-right by default
// Draggable, collapsible, position persisted to storage
// Settings dropdown with theme toggle, MCP status, clear-on-copy

import VibeAPI from './api-bridge.js';
import VibeElementContext from './element-context.js';
import VibeEvents, { vibeLocationPath } from './event-bus.js';
import VibeShadowHost from './shadow-host.js';
import VibeToolbarDocs from './toolbar-docs.js';
import { renderAnnotationsMarkdown } from './export-markdown.js';
import { isRecordableHotkey } from './hotkey.js';
import { isReviewable, variantContext, currentVariant, variantElement, previewVariant, chooseVariant } from './variants.js';

  let toolbarEl = null;
  let settingsDropdown = null;
  let activeRecordingCleanup = null;
  let isAnnotating = false;
  let serverOnline = false;
  let serverOutdated = false; // connected but older than the extension needs
  let annotationCount = 0;
  let styleAnnotationCount = 0;
  let clearOnCopy = false;
  let screenshotEnabled = false;
  let badgeColor = '#D03D68';
  let watcherActive = false;
  let isOverlayVisible = true;
  let claudeConnected = false; // Claude Code mod is polling the server
  let inProgressIds = new Set(); // shown in progress: the server's list plus justSent
  let serverProgressIds = new Set(); // handed to a live Claude session, per the server
  // What this page just sent, shown in progress until the server confirms it
  // (the mod picks a send up on its next poll) or the window runs out.
  let justSent = { ids: new Set(), until: 0 };
  const JUST_SENT_MS = 20000;
  let unsentCount = 0; // this site's annotations Send would hand over

  const BADGE_COLORS = ['#D03D68', '#4b5563', '#3b82f6', '#22c55e', '#a855f7'];

  const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
  // Embedded Chromium hosts (Electron, etc.) have no extension toolbar icon and no
  // chrome.commands shortcut, so closing the overlay would be a one-way door with no
  // way to reopen it. Hide the close button there — the toolbar stays put instead.
  const isEmbeddedHost = /\bElectron\//.test(navigator.userAgent);
  const defaultShortcutHint = isMac ? '\u2318\u21E7,' : 'Ctrl+Shift+,';
  let shortcutHint = defaultShortcutHint;
  let customShortcut = null;
  let copyAllShortcut = null;
  let mcpPanelFromStatus = false; // settings dropdown currently shows the MCP panel opened via the status button
  let minimalUi = false; // icon-only toolbar, no logo, MCP status moved into settings
  let ghostOnAnnotate = false; // minimal UI only: toolbar fully invisible while annotating

  const ICONS = {
    annotate: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z"/></svg>',
    stop: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="1"/></svg>',
    copy: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>',
    trash: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>',
    settings: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>',
    list: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h18"/><path d="M3 6h18"/><path d="M3 18h18"/></svg>',
    close: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="M6 6l12 12"/></svg>',
    crosshair: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M22 12h-4"/><path d="M6 12H2"/><path d="M12 6V2"/><path d="M12 22v-4"/></svg>',
    serverRack: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="8" x="2" y="2" rx="2" ry="2"/><rect width="20" height="8" x="2" y="14" rx="2" ry="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/></svg>',
    collapse: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>',
    // Vibe logo — actual icon (set dynamically in buildToolbar)
    logo: '',
    // Links
    github: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 19c-5 1.5-5-2.5-7-3m14 6v-3.87a3.37 3.37 0 0 0-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0 0 20 4.77 5.07 5.07 0 0 0 19.91 1S18.73.65 16 2.48a13.38 13.38 0 0 0-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 0 0 5 4.77a5.44 5.44 0 0 0-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 0 0 9 18.13V22"/></svg>',
    server: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2" width="20" height="8" rx="2"/><rect x="2" y="14" width="20" height="8" rx="2"/><line x1="6" y1="6" x2="6.01" y2="6"/><line x1="6" y1="18" x2="6.01" y2="18"/></svg>',
    camera: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>',
    keyboard: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10"/></svg>',
    newspaper: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/><path d="M18 14h-8"/><path d="M15 18h-5"/><path d="M10 6h8v4h-8V6Z"/></svg>',
    palette: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="13.5" cy="6.5" r="0.5" fill="currentColor"/><circle cx="17.5" cy="10.5" r="0.5" fill="currentColor"/><circle cx="8.5" cy="7.5" r="0.5" fill="currentColor"/><circle cx="6.5" cy="12" r="0.5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.9 0 1.5-.7 1.5-1.5 0-.4-.1-.7-.4-1-.3-.3-.4-.7-.4-1 0-.8.7-1.5 1.5-1.5H16c3.3 0 6-2.7 6-6 0-5.5-4.5-10-10-10z"/></svg>',
    rocket: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/><path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0"/><path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"/></svg>',
    back: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>',
    clipboard: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    check: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
    chevronRight: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>',
    download: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
    upload: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>',
    users: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    webpage: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M9 21V9"/></svg>',
    globe: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg>',
    robot: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="10" rx="2"/><circle cx="12" cy="5" r="2"/><path d="M12 7v4"/><line x1="8" y1="16" x2="8" y2="16"/><line x1="16" y1="16" x2="16" y2="16"/></svg>',
    book: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>',
    ghost: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 10h.01"/><path d="M15 10h.01"/><path d="M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8z"/></svg>',
    layers: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z"/><path d="M2 12.75l8.6 3.9a2 2 0 0 0 1.65 0l8.58-3.9"/><path d="M2 17.25l8.6 3.9a2 2 0 0 0 1.65 0l8.58-3.9"/></svg>',
    send: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.714 3.048a.498.498 0 0 0-.683.627l2.843 7.627a2 2 0 0 1 0 1.396l-2.842 7.627a.498.498 0 0 0 .682.627l18-8.5a.5.5 0 0 0 0-.904z"/><path d="M6 12h16"/></svg>',
    eye: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>'
  };

  async function init() {
    const root = VibeShadowHost.getRoot();
    if (!root) return;

    clearOnCopy = await VibeAPI.getClearOnCopy();
    screenshotEnabled = await VibeAPI.getScreenshotEnabled();
    badgeColor = await VibeAPI.getBadgeColor();
    applyBadgeColor(badgeColor);
    customShortcut = await VibeAPI.getCustomShortcut();
    if (customShortcut) shortcutHint = formatShortcut(customShortcut);
    copyAllShortcut = await VibeAPI.getCopyAllShortcut();
    minimalUi = await VibeAPI.getMinimalUi();
    ghostOnAnnotate = await VibeAPI.getGhostOnAnnotate();
    await refreshServerStatus();

    buildToolbar(root);
    isOverlayVisible = true;
    await restorePosition();

    // Listen for events
    VibeEvents.on('inspection:started', () => { isAnnotating = true; updateUI(); });
    VibeEvents.on('inspection:stopped', () => { isAnnotating = false; updateUI(); });
    VibeEvents.on('badges:rendered', ({ count, total, styleCount }) => { annotationCount = total; styleAnnotationCount = 0; updateUI(); refreshUnsent(); });
    VibeEvents.on('annotations:copy-all', async () => {
      const count = await copyAllAnnotations();
      if (count) showSendChip(`Copied ${count} annotation${count === 1 ? '' : 's'}`);
    });
    VibeEvents.on('annotations:cleared', () => { annotationCount = 0; styleAnnotationCount = 0; updateUI(); });
    VibeEvents.on('overlay:closed', () => { overlayOpen = false; isOverlayVisible = false; stopPolling(); });
    VibeEvents.on('overlay:shown', async () => { overlayOpen = true; isOverlayVisible = true; startPolling(); await restorePosition(); animateToolbarIn(); });

    window.removeEventListener('resize', handleWindowResize);
    window.addEventListener('resize', handleWindowResize, { passive: true });

    // Pause polling while the tab is backgrounded — a hidden tab isn't being
    // actively used, so there's no reason to keep checking the server (issue #84).
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopPolling();
      else if (overlayOpen) startPolling();
    });

    // Start periodic checks only when the overlay is actually up and the tab is
    // visible. A closed overlay resumes on 'overlay:shown', a background tab via
    // the visibilitychange handler above.
    overlayOpen = !(await VibeAPI.getOverlayHidden());
    if (overlayOpen && !document.hidden) startPolling();
  }

  let overlayOpen = false;
  let serverPollTimer = null;
  let watcherPollId = null;
  let serverPollActive = false;
  let serverPollGen = 0; // bumped on every start/stop so a superseded loop exits
  const SERVER_POLL_INTERVAL = 10000;

  function startPolling() {
    if (!serverPollActive) {
      serverPollActive = true;
      runServerPoll(++serverPollGen, true); // live check on open/focus, then self-schedules
    }
    if (!watcherPollId) {
      refreshWatchers();
      // 10s rather than 5s: watch mode is toggled by the agent, not the user, so
      // a slightly later indicator update is invisible — and it halves the idle
      // request rate. Skipped entirely while the server is offline.
      watcherPollId = setInterval(refreshWatchers, 10000);
    }
  }

  // Self-scheduling status poll. This reads the background worker's cached
  // health state rather than hitting the server from the page (issue #84), so
  // the only cost per tick is a runtime message. No backoff here: the worker
  // already backs off its own /health probes while the server is down, and a
  // second backoff on top only delays the toolbar noticing a reconnect (up to
  // 60s). `fresh` forces a live probe — used when the toolbar opens or the tab
  // regains focus, where a stale answer would be visible to the user. `gen`
  // guards against a close→reopen landing mid-await: the old loop would
  // otherwise resume alongside the new one and orphan a timer.
  async function runServerPoll(gen, fresh = false) {
    if (gen !== serverPollGen) return;
    await refreshServerStatus(fresh);
    if (gen !== serverPollGen) return;
    serverPollTimer = setTimeout(() => runServerPoll(gen), SERVER_POLL_INTERVAL);
  }

  function stopPolling() {
    serverPollActive = false;
    serverPollGen++;
    if (serverPollTimer) { clearTimeout(serverPollTimer); serverPollTimer = null; }
    if (watcherPollId) { clearInterval(watcherPollId); watcherPollId = null; }
  }

  let viewAllPanel = null;

  function buildToolbar(root) {
    const logoUrl = chrome.runtime.getURL('assets/icons/icon-hq.png');

    toolbarEl = document.createElement('div');
    toolbarEl.className = 'vibe-toolbar' + (minimalUi ? ' vibe-minimal' : '') + (ghostOnAnnotate ? ' vibe-ghost' : '');

    toolbarEl.innerHTML = `
      <img class="vibe-toolbar-logo" src="${logoUrl}" />
      <div class="vibe-toolbar-separator"></div>
      <div class="vibe-toolbar-middle">
        <div class="vibe-toolbar-default">
          <button class="vibe-toolbar-btn vibe-tb-annotate" title="Annotate (${shortcutHint})">
            ${ICONS.annotate}
            <span>Annotate</span>
          </button>
          <button class="vibe-toolbar-btn vibe-tb-viewall" title="View all annotations">
            ${ICONS.list}
            <span>View all</span>
            <span class="vibe-toolbar-pill" style="display:none">0</span>
          </button>
          <button class="vibe-toolbar-btn vibe-tb-settings" title="Settings">
            ${ICONS.settings}
            <span>Settings</span>
          </button>
          <button class="vibe-toolbar-status vibe-tb-status" title="Offline" style="margin-left:4px;">
            ${ICONS.serverRack}
          </button>
          <button class="vibe-toolbar-send vibe-tb-send" title="Send to Claude Code" aria-label="Send to Claude Code" style="display:none">
            ${ICONS.send}
          </button>
        </div>
        <div class="vibe-toolbar-annotating">
          <span class="vibe-toolbar-instruction">Click to capture</span>
          <span class="vibe-toolbar-dot"></span>
          <kbd class="vibe-toolbar-kbd">↑</kbd>
          <kbd class="vibe-toolbar-kbd">↓</kbd>
          <kbd class="vibe-toolbar-kbd">⏎</kbd>
          <span class="vibe-toolbar-instruction">to fine-tune target</span>
          <span class="vibe-toolbar-dot"></span>
          <kbd class="vibe-toolbar-kbd">Esc</kbd>
          <span class="vibe-toolbar-instruction">to stop</span>
        </div>
      </div>
      ${isEmbeddedHost ? '' : `
      <div class="vibe-toolbar-separator"></div>
      <button class="vibe-toolbar-close vibe-tb-close" title="Close Vibe Annotations">
        ${ICONS.close}
      </button>`}
    `;

    root.appendChild(toolbarEl);
    wireButtons();
    setupDrag();
    updateUI();
    injectUpdateBanner();
  }

  // --- Release banner (shown once after an update, until dismissed) ---
  // RELEASE CHECKLIST: the banner copy below is hardcoded — rewrite it for
  // every Chrome Web Store release, or users see the previous release's pitch.

  async function injectUpdateBanner() {
    try {
      const { updateInfo } = await chrome.storage.local.get(['updateInfo']);
      if (!updateInfo || !updateInfo.hasUpdate || !toolbarEl) return;

      const docsUrl = 'https://vibe-annotations.com/docs/claude-code';
      const installCmd = 'claude plugin install vibe-annotations --marketplace RaphaelRegnier/vibe-annotations';

      // 2.2.0: nudge Claude Code users to the mod — one command gives them the
      // server, the band above the prompt and Send to Claude out of the box.
      const banner = document.createElement('div');
      banner.className = 'vibe-update-banner';
      banner.innerHTML = `
        <div class="vibe-update-body">
          <span class="vibe-update-text">
            <strong>New: send your annotations to Claude Code in one click</strong>,
            and see what it's working on. Install the Claude Code mod:
          </span>
          <div class="vibe-guide-cmd vibe-update-cmd">
            <code>${installCmd}</code>
            <button class="vibe-guide-copy" type="button" title="Copy">${ICONS.clipboard}</button>
          </div>
        </div>
        <a class="vibe-update-link" href="${docsUrl}" target="_blank" rel="noopener">How it works</a>
        <button class="vibe-update-dismiss" title="Dismiss">${ICONS.close}</button>
      `;

      const copyBtn = banner.querySelector('.vibe-update-cmd .vibe-guide-copy');
      copyBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        try { await navigator.clipboard.writeText(installCmd); } catch { /* clipboard blocked */ }
        copyBtn.innerHTML = ICONS.check;
        setTimeout(() => { copyBtn.innerHTML = ICONS.clipboard; }, 1500);
      });

      const dismiss = () => {
        banner.classList.add('vibe-update-banner-out');
        setTimeout(() => banner.remove(), 200);
        chrome.runtime.sendMessage({ action: 'dismissUpdate' }).catch(() => {});
      };

      banner.querySelector('.vibe-update-dismiss').addEventListener('click', (e) => {
        e.stopPropagation();
        dismiss();
      });
      // Opening the docs also clears the "NEW" state.
      banner.querySelector('.vibe-update-link').addEventListener('click', () => {
        chrome.runtime.sendMessage({ action: 'dismissUpdate' }).catch(() => {});
      });

      toolbarEl.appendChild(banner);
    } catch (_) { /* storage unavailable — skip banner */ }
  }

  function wireButtons() {
    // Annotate toggle
    toolbarEl.querySelector('.vibe-tb-annotate').addEventListener('click', () => {
      if (isAnnotating) {
        VibeEvents.emit('inspection:stop');
      } else {
        VibeEvents.emit('inspection:start');
      }
    });

    // View all
    toolbarEl.querySelector('.vibe-tb-viewall').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleViewAll();
    });

    // Send to Claude — the Claude Code mod picks it up on its next poll
    toolbarEl.querySelector('.vibe-tb-send').addEventListener('click', (e) => {
      e.stopPropagation();
      if (sessionPicker) closeSessionPicker();
      else sendToClaude();
    });

    // Settings
    toolbarEl.querySelector('.vibe-tb-settings').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleSettings();
    });

    // Close — animate out then hide. Absent in embedded hosts (see isEmbeddedHost).
    toolbarEl.querySelector('.vibe-tb-close')?.addEventListener('click', () => {
      animateToolbarOut();
    });

    // Status — watching: stop watchers; offline/online: open MCP setup docs
    toolbarEl.querySelector('.vibe-tb-status').addEventListener('click', async (e) => {
      e.stopPropagation();
      if (watcherActive) {
        await VibeAPI.stopWatchers();
        watcherActive = false;
        updateUI();
        VibeEvents.emit('watch:changed', { active: false });
        return;
      }
      // Toggle: a second click closes the MCP panel it opened
      if (settingsDropdown && mcpPanelFromStatus) {
        closeSettings();
        return;
      }
      closeViewAll();
      closeSettings();
      openSettings();
      mcpPanelFromStatus = true;
      openMcpDocs();
    });
  }

  // Navigate the open settings dropdown into Documentation, then MCP setup
  function openMcpDocs() {
    requestAnimationFrame(() => {
      showDocumentation();
      requestAnimationFrame(() => {
        const mcpBtn = settingsDropdown?.querySelector('.vibe-mcp-server-btn');
        if (mcpBtn) mcpBtn.click();
      });
    });
  }

  // --- View All panel (stub — full impl in Phase 6) ---

  function toggleViewAll() {
    if (viewAllPanel) {
      closeViewAll();
    } else {
      closeSettings();
      openViewAll();
    }
  }

  async function openViewAll() {
    closeViewAll();

    const btn = toolbarEl.querySelector('.vibe-tb-viewall');
    if (btn) btn.classList.add('active');

    // Exclude resolved (agent finalized/cleaned them — done). variants-discarded and
    // variant-chosen stay, shown with a "pending agent" label; the count pill matches.
    const annotations = (await VibeAPI.loadProjectAnnotations()).filter(a => a.status !== 'resolved');
    const hostname = window.location.host || window.location.hostname;

    // Group by route (path)
    const routeGroups = {};
    for (const a of annotations) {
      try {
        const path = new URL(a.url).pathname;
        if (!routeGroups[path]) routeGroups[path] = [];
        routeGroups[path].push(a);
      } catch {
        const fallback = '/';
        if (!routeGroups[fallback]) routeGroups[fallback] = [];
        routeGroups[fallback].push(a);
      }
    }

    viewAllPanel = document.createElement('div');
    const rect = toolbarEl.getBoundingClientRect();
    const inLowerHalf = rect.top > window.innerHeight / 2;
    viewAllPanel.className = 'vibe-viewall-panel' + (inLowerHalf ? ' above' : '');

    const trashIcon = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>';
    const copyIcon = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>';
    const shareIcon = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 17 20 12 15 7"/><path d="M4 18v-2a4 4 0 0 1 4-4h12"/></svg>';
    const smallTrash = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>';
    const sparkleIcon = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/></svg>';

    // Build routes HTML
    let routesHTML = '';
    const sortedPaths = Object.keys(routeGroups).sort();
    for (const path of sortedPaths) {
      const items = routeGroups[path];
      const cardsHTML = items.map(a => {
        const isStylesheet = a.type === 'stylesheet';
        const selector = isStylesheet ? null : (a.selector || a.element_context?.tag || '?');
        const hasPendingChanges = a.pending_changes && Object.keys(a.pending_changes).length > 0;
        const changeCount = hasPendingChanges ? Object.keys(a.pending_changes).length : 0;
        const comment = a.comment || '';

        let headerHTML;
        if (isStylesheet) {
          headerHTML = `<div class="vibe-viewall-design">${sparkleIcon}<span>Stylesheet change</span></div>`;
        } else {
          headerHTML = `<div class="vibe-viewall-selector">${escapeHTML(selector)}</div>`;
        }

        let bodyHTML;
        if (hasPendingChanges && !comment) {
          bodyHTML = `<div class="vibe-viewall-design">${sparkleIcon}<span>${changeCount} design change${changeCount !== 1 ? 's' : ''}</span></div>`;
        } else if (comment) {
          bodyHTML = `<div class="vibe-viewall-comment">${escapeHTML(comment)}</div>`;
          if (hasPendingChanges) {
            bodyHTML += `<div class="vibe-viewall-design" style="margin-top:2px;">${sparkleIcon}<span>${changeCount} design change${changeCount !== 1 ? 's' : ''}</span></div>`;
          }
        } else if (!isStylesheet) {
          bodyHTML = `<div class="vibe-viewall-comment empty">No comment</div>`;
        } else {
          bodyHTML = '';
        }

        // Variant lifecycle chip — signals states that need agent action so the
        // list is self-explanatory (esp. why a "deleted" variant lingers here).
        const vs = variantStatusLabel(a)
          || (inProgressIds.has(a.id) ? { text: 'In progress', cls: 'progress' } : null);
        const statusHTML = vs ? `<div class="vibe-viewall-status ${vs.cls}">${vs.text}</div>` : '';
        const variantsHTML = variantPickerHTML(a);
        // A scaffolded variant can't be hard-deleted (it awaits agent cleanup), so
        // hide the trash for the discarded state to avoid a no-op button.
        const deleteHTML = a.status === 'variants-discarded'
          ? ''
          : `<button class="vibe-viewall-card-delete" data-id="${a.id}" title="Delete">${trashIcon}</button>`;

        return `
          <div class="vibe-viewall-card" data-id="${a.id}">
            <div class="vibe-viewall-card-content">
              ${headerHTML}
              ${bodyHTML}
              ${statusHTML}
              ${variantsHTML}
            </div>
            ${deleteHTML}
          </div>
        `;
      }).join('');

      routesHTML += `
        <div class="vibe-viewall-route" data-path="${escapeHTML(path)}">
          <div class="vibe-viewall-route-header">
            <div class="vibe-viewall-route-left">
              <span class="vibe-viewall-route-path">${escapeHTML(path)}</span>
              <span class="vibe-viewall-route-count">${items.length}</span>
            </div>
            <button class="vibe-viewall-route-clear" data-path="${escapeHTML(path)}" title="Clear route">${smallTrash}</button>
          </div>
          ${cardsHTML}
        </div>
      `;
    }

    if (annotations.length === 0) {
      routesHTML = '<div style="padding:24px 16px;text-align:center;color:var(--v-instruction-text);font-size:13px;">No annotations yet</div>';
    }

    viewAllPanel.innerHTML = `
      <div class="vibe-viewall-header">
        <span class="vibe-viewall-url">${escapeHTML(hostname)}</span>
        <div class="vibe-viewall-actions">
          <button class="vibe-viewall-copy" title="Copy all">${copyIcon}</button>
          <button class="vibe-viewall-export" title="Share / Export">${shareIcon}</button>
          <button class="vibe-viewall-deleteall" title="Delete all">${trashIcon}</button>
        </div>
      </div>
      <div class="vibe-viewall-routes">${routesHTML}</div>
    `;

    toolbarEl.appendChild(viewAllPanel);

    // --- Wire View All actions ---

    // Copy all (project-wide)
    const copyBtn = viewAllPanel.querySelector('.vibe-viewall-copy');
    copyBtn.addEventListener('click', async () => {
      if (!(await copyAllAnnotations())) return;
      // Flash checkmark feedback
      const origHTML = copyBtn.innerHTML;
      copyBtn.innerHTML = ICONS.check;
      copyBtn.style.color = 'var(--v-status-online)';
      setTimeout(() => { copyBtn.innerHTML = origHTML; copyBtn.style.color = ''; }, 1500);
    });

    // Share / Export — dropdown with .md (agent), .html (human share), and .json
    // (re-importable) options.
    // The menu is rendered at the shadow root (not inside the panel) to avoid the
    // panel's overflow clipping and the toolbar's transform breaking fixed-position.
    const shareBtn = viewAllPanel.querySelector('.vibe-viewall-export');
    let shareMenu = null;
    const closeShareMenu = () => { if (shareMenu) { shareMenu.remove(); shareMenu = null; } };
    shareBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (shareMenu) { closeShareMenu(); return; }
      const root = VibeShadowHost.getRoot();
      if (!root) return;
      const r = shareBtn.getBoundingClientRect();
      shareMenu = document.createElement('div');
      shareMenu.className = 'vibe-viewall-share-menu';
      shareMenu.style.top = `${Math.round(r.bottom + 6)}px`;
      shareMenu.style.left = `${Math.round(Math.max(8, r.right - 200))}px`;
      shareMenu.innerHTML = `
        <button class="vibe-share-opt" data-format="md" type="button"><strong>.md</strong><span>for personal use</span></button>
        <button class="vibe-share-opt" data-format="html" type="button"><strong>.html</strong><span>to share externally</span></button>
        <button class="vibe-share-opt" data-format="json" type="button"><strong>.json</strong><span>to re-import later</span></button>
      `;
      root.appendChild(shareMenu);
      shareMenu.querySelectorAll('.vibe-share-opt').forEach(opt => {
        opt.addEventListener('click', async (ev) => {
          ev.stopPropagation();
          const fmt = opt.dataset.format;
          closeShareMenu();
          await downloadShare(fmt);
        });
      });
    });
    // Close on any click elsewhere (in the overlay or on the page).
    const onOutsideClick = (ev) => { if (shareMenu && !shareMenu.contains(ev.target) && ev.target !== shareBtn) closeShareMenu(); };
    VibeShadowHost.getRoot()?.addEventListener('click', onOutsideClick);
    document.addEventListener('click', closeShareMenu);

    // Delete all (animate all cards out with stagger, then delete)
    viewAllPanel.querySelector('.vibe-viewall-deleteall').addEventListener('click', async () => {
      const root = VibeShadowHost.getRoot();
      if (!root) return;
      const skip = await VibeAPI.getSkipDeleteConfirm();
      if (!skip) {
        const confirmed = await showDeleteConfirm(root);
        if (!confirmed) return;
      }
      const allCards = viewAllPanel.querySelectorAll('.vibe-viewall-card');
      allCards.forEach((card, i) => {
        setTimeout(() => card.classList.add('deleting'), i * 40);
      });
      await new Promise(r => setTimeout(r, allCards.length * 40 + 300));
      if (viewAllPanel) viewAllPanel._suppressRefresh = true;
      for (const a of annotations) {
        await VibeAPI.deleteAnnotation(a.id);
      }
      // Re-render so the count pill recomputes immediately (deletes happen in the
      // background service worker, which doesn't push a render to this page).
      VibeEvents.emit('annotations:render', await VibeAPI.loadAnnotations());
      openViewAll();
    });

    // Per-route clear (animate each card out with stagger, then delete)
    viewAllPanel.querySelectorAll('.vibe-viewall-route-clear').forEach(btn => {
      btn.addEventListener('click', async () => {
        const path = btn.dataset.path;
        const routeAnnotations = routeGroups[path] || [];
        const routeEl = btn.closest('.vibe-viewall-route');
        if (routeEl) {
          const cards = routeEl.querySelectorAll('.vibe-viewall-card');
          cards.forEach((card, i) => {
            setTimeout(() => card.classList.add('deleting'), i * 50);
          });
          await new Promise(r => setTimeout(r, cards.length * 50 + 300));
        }
        if (viewAllPanel) viewAllPanel._suppressRefresh = true;
        for (const a of routeAnnotations) {
          await VibeAPI.deleteAnnotation(a.id);
        }
        VibeEvents.emit('annotations:render', await VibeAPI.loadAnnotations());
        openViewAll();
      });
    });

    // Per-card delete (animate out then delete)
    viewAllPanel.querySelectorAll('.vibe-viewall-card-delete').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = btn.dataset.id;
        const card = btn.closest('.vibe-viewall-card');
        if (card) {
          card.classList.add('deleting');
          await new Promise(r => setTimeout(r, 300));
        }
        if (viewAllPanel) viewAllPanel._suppressRefresh = true;
        await VibeAPI.deleteAnnotation(id);
        VibeEvents.emit('annotations:render', await VibeAPI.loadAnnotations());
        openViewAll();
      });
    });

    // Variant pickers: same preview + choose as the badge's popover, for variants
    // whose badge is hard to reach once a variant reshapes the page.
    viewAllPanel.querySelectorAll('.vibe-viewall-variants').forEach(box => {
      const a = annotations.find(x => x.id === box.dataset.id);
      if (!a) return;
      wireVariantPicker(box, a);
    });

    // Click card to scroll to element
    viewAllPanel.querySelectorAll('.vibe-viewall-card').forEach(card => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('.vibe-viewall-card-delete, .vibe-viewall-variants')) return;
        const id = card.dataset.id;
        const a = annotations.find(x => x.id === id);
        if (a && a.selector) {
          try {
            const el = document.querySelector(a.selector);
            if (el) {
              el.scrollIntoView({ behavior: 'smooth', block: 'center' });
              VibeEvents.emit('badge:target', { id });
            }
          } catch {}
        }
      });
    });

    // Listen for external annotation changes (e.g. MCP deletion, other tab sync)
    // Skip refresh if the panel itself triggered the change (via delete actions)
    let refreshPending = false;
    const refreshHandler = () => {
      if (!viewAllPanel || refreshPending || viewAllPanel._suppressRefresh) return;
      refreshPending = true;
      setTimeout(() => { refreshPending = false; if (viewAllPanel && !viewAllPanel._suppressRefresh) openViewAll(); }, 600);
    };
    VibeEvents.on('badges:rendered', refreshHandler);

    // Store cleanup reference
    viewAllPanel._cleanupEvents = () => {
      VibeEvents.off('badges:rendered', refreshHandler);
      document.removeEventListener('click', closeShareMenu);
      VibeShadowHost.getRoot()?.removeEventListener('click', onOutsideClick);
      closeShareMenu();
    };
  }

  // Copy all unresolved project annotations to the clipboard (View All button
  // and copy-all hotkey). Returns how many were copied.
  async function copyAllAnnotations() {
    const all = (await VibeAPI.loadProjectAnnotations()).filter(a => a.status !== 'resolved');
    if (!all.length) return 0;
    const text = renderAnnotationsMarkdown(all, window.location.host);
    try { await navigator.clipboard.writeText(text); } catch {
      const ta = document.createElement('textarea'); ta.value = text;
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
    if (clearOnCopy) {
      for (const a of all) await VibeAPI.deleteAnnotation(a.id);
      annotationCount = 0;
      VibeEvents.emit('annotations:cleared', { count: all.length });
      if (viewAllPanel) openViewAll(); // refresh
    }
    return all.length;
  }

  function closeViewAll() {
    if (viewAllPanel) {
      if (viewAllPanel._cleanupEvents) viewAllPanel._cleanupEvents();
      viewAllPanel.remove();
      viewAllPanel = null;
    }
    const btn = toolbarEl.querySelector('.vibe-tb-viewall');
    if (btn) btn.classList.remove('active');
  }

  // --- Settings dropdown ---

  function toggleSettings() {
    if (settingsDropdown) {
      closeSettings();
    } else {
      closeViewAll();
      openSettings();
    }
  }

  function openSettings() {
    closeSettings();

    const btn = toolbarEl.querySelector('.vibe-tb-settings');
    if (btn) btn.classList.add('active');

    const version = chrome.runtime.getManifest().version;

    settingsDropdown = document.createElement('div');
    const rect = toolbarEl.getBoundingClientRect();
    const inLowerHalf = rect.top > window.innerHeight / 2;
    settingsDropdown.className = 'vibe-settings-dropdown' + (inLowerHalf ? ' above' : '');

    const statusColor = serverOutdated ? 'var(--v-status-watching)' : (serverOnline ? 'var(--v-status-online)' : 'var(--v-status-offline)');
    const statusLabel = serverOutdated ? 'Update available' : (serverOnline ? 'Online' : 'Offline');

    const route = vibeLocationPath(window.location);

    settingsDropdown.innerHTML = `
      <div class="vibe-settings-header">
        <div>
          <span class="vibe-settings-title">${escapeHTML(route)}</span>
          <a href="https://github.com/RaphaelRegnier/vibe-annotations/releases/tag/v${escapeHTML(version)}" target="_blank" rel="noopener" class="vibe-settings-version">v${escapeHTML(version)}</a>
        </div>
      </div>
      <div class="vibe-settings-body">
        <button class="vibe-settings-link vibe-get-started-btn" type="button">
          ${ICONS.book}
          <span>Documentation</span>
          <span style="margin-left:auto;color:var(--v-text-secondary);">${ICONS.chevronRight}</span>
        </button>
        ${minimalUi ? `
        <button class="vibe-settings-link vibe-mcp-status-btn" type="button">
          ${ICONS.server}
          <span>MCP Server</span>
          <span style="margin-left:auto;display:flex;align-items:center;gap:6px;color:var(--v-text-secondary);font-size:12px;">
            <span style="width:7px;height:7px;border-radius:50%;background:${statusColor};"></span>
            ${statusLabel}
            ${ICONS.chevronRight}
          </span>
        </button>` : ''}
        <div class="vibe-settings-separator"></div>
        <div class="vibe-settings-item">
          <div class="vibe-settings-item-left">
            ${ICONS.palette}
            <span>Pin color</span>
          </div>
          <div class="vibe-color-picker" style="display:flex;gap:6px;">
            ${BADGE_COLORS.map(c => `<button class="vibe-color-dot${c === badgeColor ? ' active' : ''}" data-color="${c}" style="background:${c};" type="button"></button>`).join('')}
          </div>
        </div>
        <div class="vibe-settings-item">
          <div class="vibe-settings-item-left">
            ${ICONS.copy}
            <span>Clear after copy</span>
          </div>
          <button class="vibe-toggle vibe-clear-on-copy-toggle ${clearOnCopy ? 'on' : ''}" type="button"></button>
        </div>
        <div class="vibe-settings-item">
          <div class="vibe-settings-item-left">
            ${ICONS.camera}
            <div>
              <span>Screenshots</span>
              <div style="font-size:11px;color:var(--v-text-secondary);margin-top:1px;">Only used via MCP server, not clipboard</div>
            </div>
          </div>
          <button class="vibe-toggle vibe-screenshot-toggle ${screenshotEnabled ? 'on' : ''}" type="button"></button>
        </div>
        <div class="vibe-settings-item">
          <div class="vibe-settings-item-left">
            ${ICONS.keyboard}
            <span>Trigger hotkey</span>
          </div>
          <button class="vibe-shortcut-btn" type="button">${escapeHTML(shortcutHint)}</button>
        </div>
        <div class="vibe-settings-item">
          <div class="vibe-settings-item-left">
            ${ICONS.clipboard}
            <span>Copy all hotkey</span>
          </div>
          <button class="vibe-shortcut-btn vibe-copy-all-shortcut-btn" type="button">${escapeHTML(copyAllShortcut ? formatShortcut(copyAllShortcut) : 'Not set')}</button>
        </div>
        <div class="vibe-settings-item">
          <div class="vibe-settings-item-left">
            ${ICONS.layers}
            <div>
              <span>Minimal UI</span>
              <div style="font-size:11px;color:var(--v-text-secondary);margin-top:1px;">Icons only, MCP status in settings</div>
            </div>
          </div>
          <button class="vibe-toggle vibe-minimal-ui-toggle ${minimalUi ? 'on' : ''}" type="button"></button>
        </div>
        ${minimalUi ? `
        <div class="vibe-settings-item">
          <div class="vibe-settings-item-left">
            ${ICONS.ghost}
            <div>
              <span>Ghost when annotate</span>
              <div style="font-size:11px;color:var(--v-text-secondary);margin-top:1px;">Hide toolbar while annotating</div>
            </div>
          </div>
          <button class="vibe-toggle vibe-ghost-on-annotate-toggle ${ghostOnAnnotate ? 'on' : ''}" type="button"></button>
        </div>` : ''}
        <div class="vibe-settings-separator"></div>
        <button class="vibe-settings-link vibe-import-btn" type="button">
          ${ICONS.download}
          <span>Import annotations</span>
        </button>
      </div>
    `;

    toolbarEl.appendChild(settingsDropdown);

    // Clear on copy toggle
    settingsDropdown.querySelector('.vibe-clear-on-copy-toggle').addEventListener('click', async (e) => {
      clearOnCopy = !clearOnCopy;
      e.currentTarget.classList.toggle('on', clearOnCopy);
      await VibeAPI.saveClearOnCopy(clearOnCopy);
    });

    // Screenshot toggle — turning ON requires the broad host permission that
    // captureVisibleTab needs, so request it first (within this click gesture).
    // If the user declines, leave the toggle off.
    settingsDropdown.querySelector('.vibe-screenshot-toggle').addEventListener('click', async (e) => {
      const toggle = e.currentTarget;
      if (!screenshotEnabled) {
        const granted = await VibeAPI.requestScreenshotPermission();
        if (!granted) return; // stay off — no permission, capture can't work
      }
      screenshotEnabled = !screenshotEnabled;
      toggle.classList.toggle('on', screenshotEnabled);
      await VibeAPI.saveScreenshotEnabled(screenshotEnabled);
    });

    // Shortcut key recorders
    function wireShortcutRecorder(shortcutBtn, getHint, save) {
      let recording = false;
      shortcutBtn.addEventListener('click', () => {
        if (recording) {
          // Cancel recording
          cancelRecording();
          return;
        }
        recording = true;
        shortcutBtn.textContent = 'Press keys\u2026';
        shortcutBtn.classList.add('recording');

        function onKey(e) {
          // Ignore lone modifier keys — keep waiting for the actual key.
          if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;

          // Reject hotkeys that would hijack typing (no modifier, or an editing
          // key) and cancel recording instead of swallowing the next keystroke,
          // so the user can try again. See hotkey.js for the exact rules.
          if (!isRecordableHotkey(e)) {
            cancelRecording();
            return;
          }

          e.preventDefault();
          e.stopPropagation();

          const sc = {
            key: e.key,
            ctrlKey: e.ctrlKey,
            metaKey: e.metaKey,
            shiftKey: e.shiftKey,
            altKey: e.altKey
          };

          save(sc);
          shortcutBtn.textContent = getHint();
          shortcutBtn.classList.remove('recording');
          recording = false;
          document.removeEventListener('keydown', onKey, true);
          activeRecordingCleanup = null;
        }

        function cancelRecording() {
          recording = false;
          shortcutBtn.textContent = getHint();
          shortcutBtn.classList.remove('recording');
          document.removeEventListener('keydown', onKey, true);
          activeRecordingCleanup = null;
        }

        document.addEventListener('keydown', onKey, true);
        activeRecordingCleanup = () => document.removeEventListener('keydown', onKey, true);
      });
    }
    wireShortcutRecorder(settingsDropdown.querySelector('.vibe-shortcut-btn'), () => shortcutHint, (sc) => {
      customShortcut = sc;
      shortcutHint = formatShortcut(sc);
      VibeAPI.saveCustomShortcut(sc);
    });
    wireShortcutRecorder(settingsDropdown.querySelector('.vibe-copy-all-shortcut-btn'), () => (copyAllShortcut ? formatShortcut(copyAllShortcut) : 'Not set'), (sc) => {
      copyAllShortcut = sc;
      VibeAPI.saveCopyAllShortcut(sc);
    });

    // Badge color picker
    settingsDropdown.querySelectorAll('.vibe-color-dot').forEach(dot => {
      dot.addEventListener('click', async () => {
        badgeColor = dot.dataset.color;
        settingsDropdown.querySelectorAll('.vibe-color-dot').forEach(d => d.classList.remove('active'));
        dot.classList.add('active');
        applyBadgeColor(badgeColor);
        await VibeAPI.saveBadgeColor(badgeColor);
      });
    });

    // Minimal UI toggle: reopen settings so the MCP Server row appears/disappears
    settingsDropdown.querySelector('.vibe-minimal-ui-toggle').addEventListener('click', async () => {
      minimalUi = !minimalUi;
      toolbarEl.classList.toggle('vibe-minimal', minimalUi);
      updateUI();
      await VibeAPI.saveMinimalUi(minimalUi);
      closeSettings();
      openSettings();
    });

    // Ghost on annotate (minimal UI only)
    settingsDropdown.querySelector('.vibe-ghost-on-annotate-toggle')?.addEventListener('click', async (e) => {
      ghostOnAnnotate = !ghostOnAnnotate;
      e.currentTarget.classList.toggle('on', ghostOnAnnotate);
      toolbarEl.classList.toggle('vibe-ghost', ghostOnAnnotate);
      await VibeAPI.saveGhostOnAnnotate(ghostOnAnnotate);
    });

    // MCP Server status (minimal UI only)
    settingsDropdown.querySelector('.vibe-mcp-status-btn')?.addEventListener('click', () => {
      openMcpDocs();
    });

    // Documentation
    settingsDropdown.querySelector('.vibe-get-started-btn').addEventListener('click', () => {
      showDocumentation();
    });

    // Import
    settingsDropdown.querySelector('.vibe-import-btn').addEventListener('click', () => {
      closeSettings();
      triggerImport();
    });

    // Prevent clicks inside dropdown from triggering outside-click close
    settingsDropdown.addEventListener('click', (e) => {
      e.stopPropagation();
    });

    // Close on outside click (next tick to avoid immediate close)
    setTimeout(() => {
      document.addEventListener('click', onOutsideClick);
    }, 0);
  }

  // Documentation/guide pages are in toolbar-docs.js (VibeToolbarDocs)
  const _docsCallbacks = {
    onBack: () => { closeSettings(); openSettings(); }
  };

  function showDocumentation() {
    VibeToolbarDocs.showDocumentation(settingsDropdown, ICONS, _docsCallbacks);
  }

  function closeSettings() {
    mcpPanelFromStatus = false;
    if (activeRecordingCleanup) { activeRecordingCleanup(); activeRecordingCleanup = null; }
    if (settingsDropdown) {
      settingsDropdown.remove();
      settingsDropdown = null;
    }
    const btn = toolbarEl?.querySelector('.vibe-tb-settings');
    if (btn) btn.classList.remove('active');
    document.removeEventListener('click', onOutsideClick);
  }

  function onOutsideClick(e) {
    if (settingsDropdown && !settingsDropdown.contains(e.target) && !e.target.closest('.vibe-tb-settings')) {
      closeSettings();
    }
  }

  function updateUI() {
    if (!toolbarEl) return;

    // --- Annotating mode morph (crossfade + width transition) ---
    const wasAnnotating = toolbarEl.classList.contains('annotating');
    const middleEl = toolbarEl.querySelector('.vibe-toolbar-middle');
    const defaultEl = toolbarEl.querySelector('.vibe-toolbar-default');
    const annotatingEl = toolbarEl.querySelector('.vibe-toolbar-annotating');

    if (minimalUi && ghostOnAnnotate && isAnnotating !== wasAnnotating) {
      // Ghost mode: no width morph, the CSS vanish animation runs off the class
      toolbarEl.classList.toggle('annotating', isAnnotating);
    } else if (isAnnotating && !wasAnnotating && middleEl && defaultEl && annotatingEl) {
      // Measure current width, then target width
      const startWidth = middleEl.offsetWidth;
      annotatingEl.style.position = 'relative';
      annotatingEl.style.opacity = '0';
      annotatingEl.style.visibility = 'hidden';
      const endWidth = annotatingEl.scrollWidth;
      annotatingEl.style.position = '';
      annotatingEl.style.opacity = '';
      annotatingEl.style.visibility = '';

      // Phase 1: fade out old content
      middleEl.style.overflow = 'hidden';
      middleEl.style.width = startWidth + 'px';
      middleEl.style.transition = 'width 0.3s cubic-bezier(0.4, 0, 0.2, 1)';
      defaultEl.style.transition = 'opacity 0.2s ease';
      defaultEl.style.opacity = '0';

      // Phase 2: swap layout + animate width
      setTimeout(() => {
        toolbarEl.classList.add('annotating');
        middleEl.style.width = endWidth + 'px';
      }, 200);

      // Phase 3: fade in new content (delayed so it appears after width settles)
      setTimeout(() => {
        annotatingEl.style.transition = 'opacity 0.25s ease';
      }, 250);

      // Cleanup
      setTimeout(() => {
        middleEl.style.width = ''; middleEl.style.transition = ''; middleEl.style.overflow = '';
        defaultEl.style.transition = '';
        annotatingEl.style.transition = '';
      }, 500);

    } else if (!isAnnotating && wasAnnotating && middleEl && defaultEl && annotatingEl) {
      const startWidth = middleEl.offsetWidth;

      // Phase 1: fade out annotating content
      annotatingEl.style.transition = 'opacity 0.2s ease';
      annotatingEl.style.opacity = '0';

      // Measure target
      defaultEl.style.position = 'relative';
      defaultEl.style.opacity = '0';
      defaultEl.style.visibility = 'hidden';
      defaultEl.style.height = '';
      defaultEl.style.overflow = '';
      const endWidth = defaultEl.scrollWidth;
      defaultEl.style.position = '';
      defaultEl.style.visibility = '';

      middleEl.style.overflow = 'hidden';
      middleEl.style.width = startWidth + 'px';
      middleEl.style.transition = 'width 0.3s cubic-bezier(0.4, 0, 0.2, 1)';

      // Phase 2: swap layout + animate width
      setTimeout(() => {
        toolbarEl.classList.remove('annotating');
        annotatingEl.style.opacity = '';
        annotatingEl.style.transition = '';
        defaultEl.style.transition = 'opacity 0.25s ease';
        defaultEl.style.opacity = '0';
        middleEl.style.width = endWidth + 'px';
        // Phase 3: fade in default content
        requestAnimationFrame(() => { defaultEl.style.opacity = ''; });
      }, 200);

      // Cleanup
      setTimeout(() => {
        middleEl.style.width = ''; middleEl.style.transition = ''; middleEl.style.overflow = '';
        defaultEl.style.transition = '';
      }, 500);
    }

    // --- Count pill on View all ---
    const totalCount = annotationCount + styleAnnotationCount;
    const pill = toolbarEl.querySelector('.vibe-toolbar-pill');
    if (pill) {
      if (totalCount > 0) {
        pill.textContent = totalCount;
        pill.style.display = '';
      } else {
        pill.style.display = 'none';
      }
    }

    // --- Send to Claude: only while the server and the Claude Code mod are up ---
    const sendEl = toolbarEl.querySelector('.vibe-tb-send');
    if (sendEl) {
      sendEl.style.display = serverOnline && claudeConnected ? '' : 'none';
      if (!sendEl.classList.contains('sending')) {
        sendEl.disabled = unsentCount === 0;
        sendEl.title = unsentCount > 0
          ? `Send ${unsentCount} annotation${unsentCount === 1 ? '' : 's'} to Claude Code`
          : inProgressIds.size > 0
            ? 'Claude is working on everything here'
            : 'Add annotations to send them to Claude Code';
        sendEl.setAttribute('aria-label', sendEl.title);
      }
    }

    // --- Status indicator (icon-only, label in tooltip) ---
    const statusEl = toolbarEl.querySelector('.vibe-tb-status');
    if (statusEl) {
      // Minimal UI: MCP status lives in settings; keep the button only while watching (click stops it)
      statusEl.style.display = minimalUi && !watcherActive ? 'none' : '';
      if (watcherActive) {
        statusEl.innerHTML = ICONS.eye;
        statusEl.style.color = 'var(--v-status-watching)';
        statusEl.title = 'Watching — click to stop';
      } else if (serverOnline && serverOutdated) {
        statusEl.innerHTML = ICONS.serverRack;
        statusEl.style.color = 'var(--v-status-watching)';
        statusEl.title = 'MCP Server online — update available (npm update -g vibe-annotations-server)';
      } else if (serverOnline) {
        statusEl.innerHTML = ICONS.serverRack;
        statusEl.style.color = 'var(--v-status-online)';
        statusEl.title = 'MCP Server online';
      } else {
        statusEl.innerHTML = ICONS.serverRack;
        statusEl.style.color = 'var(--v-status-offline)';
        statusEl.title = 'MCP Server offline';
      }
    }
  }

  async function refreshServerStatus(fresh = false) {
    const status = await VibeAPI.checkServerStatus({ fresh });
    const changed = serverOnline !== status.connected || serverOutdated !== !!status.outdated;
    serverOnline = status.connected;
    serverOutdated = !!status.outdated;
    if (changed) updateUI();
  }

  // --- Send to Claude ---

  let sessionPicker = null;

  async function sendToClaude(sessionId) {
    closeSessionPicker();
    const sendBtn = toolbarEl.querySelector('.vibe-tb-send');
    sendBtn.disabled = true;
    sendBtn.classList.add('sending');
    let r = { success: false };
    try { r = await VibeAPI.sendToClaude(sessionId); } catch { /* server gone */ }
    if (r.choose) {
      sendBtn.classList.remove('sending');
      sendBtn.disabled = false;
      openSessionPicker(r.choose);
      return;
    }
    // Icon-only button: confirm with a check + a floating chip, so the bar keeps its width
    sendBtn.classList.add(r.success ? 'sent' : 'failed');
    sendBtn.innerHTML = r.success ? ICONS.check : ICONS.send;
    showSendChip(r.success ? `Sent to ${r.session.name}` : 'Claude not connected');
    // Show what was just sent in progress right away: the server only confirms
    // once the mod picked the send up (its next poll) and reported it back, so
    // re-check sooner than the 10s status poll until it does.
    if (r.success) {
      const sent = (await VibeAPI.loadProjectAnnotations()).filter(isSendable).map(a => a.id);
      justSent = { ids: new Set(sent), until: Date.now() + JUST_SENT_MS };
      applyProgress();
      await refreshUnsent();
      [2500, 5000, 9000, 15000, JUST_SENT_MS + 500].forEach(ms => setTimeout(refreshClaude, ms));
    }
    setTimeout(() => {
      sendBtn.classList.remove('sending', 'sent', 'failed');
      sendBtn.innerHTML = ICONS.send;
      if (!r.success) refreshClaude();
      updateUI();
    }, 1800);
  }

  function showSendChip(text) {
    toolbarEl.querySelector('.vibe-send-chip')?.remove();
    const rect = toolbarEl.getBoundingClientRect();
    const chip = document.createElement('div');
    chip.className = 'vibe-send-chip' + (rect.top > window.innerHeight / 2 ? ' above' : '');
    chip.textContent = text;
    toolbarEl.appendChild(chip);
    setTimeout(() => {
      chip.classList.add('out');
      setTimeout(() => chip.remove(), 200);
    }, 1800);
  }

  // Several Claude sessions are open and none works in this site's project:
  // ask which one. The server remembers the pick for this site.
  function openSessionPicker(sessions) {
    closeSettings();
    closeViewAll();
    const rect = toolbarEl.getBoundingClientRect();
    sessionPicker = document.createElement('div');
    sessionPicker.className = 'vibe-settings-dropdown' + (rect.top > window.innerHeight / 2 ? ' above' : '');
    sessionPicker.innerHTML = `
      <div class="vibe-settings-header"><span class="vibe-settings-title">Send to which Claude session?</span></div>
      <div class="vibe-settings-body">
        ${sessions.map(s => `<button class="vibe-settings-link" type="button" data-session="${escapeHTML(s.id)}">${ICONS.send}<span>${escapeHTML(s.name)}</span></button>`).join('')}
      </div>
    `;
    sessionPicker.addEventListener('click', (e) => {
      e.stopPropagation();
      const pick = e.target.closest('[data-session]');
      if (pick) sendToClaude(pick.dataset.session);
    });
    toolbarEl.appendChild(sessionPicker);
    setTimeout(() => document.addEventListener('click', closeSessionPicker), 0);
  }

  function closeSessionPicker() {
    if (sessionPicker) { sessionPicker.remove(); sessionPicker = null; }
    document.removeEventListener('click', closeSessionPicker);
  }

  // Send to Claude is for local dev sites only: on any other page skip the
  // check entirely, so the button never shows and the page never calls the server.
  async function refreshClaude() {
    const was = claudeConnected;
    const isLocal = VibeAPI.isLocalOrigin() && !VibeAPI.isFileProtocol();
    const status = isLocal && serverOnline ? await VibeAPI.getClaudeStatus() : { connected: false };
    claudeConnected = status.connected === true;
    serverProgressIds = new Set(claudeConnected && Array.isArray(status.inProgress) ? status.inProgress : []);
    const progressChanged = applyProgress();
    await refreshUnsent();
    if (was !== claudeConnected || progressChanged) updateUI();
  }

  // What Send would hand over: the same annotations the mod sends (pending
  // comments and design edits, not stylesheets or variants), minus those in progress.
  async function refreshUnsent() {
    const next = (await VibeAPI.loadProjectAnnotations()).filter(isSendable).length;
    if (next !== unsentCount) { unsentCount = next; updateUI(); }
  }

  function isSendable(a) {
    return a.status === 'pending' && a.type !== 'stylesheet' && a.mode !== 'variants' && !inProgressIds.has(a.id);
  }

  // Recompute what shows in progress; tell the badges and the list when it changed.
  function applyProgress() {
    const confirmed = [...justSent.ids].every(id => serverProgressIds.has(id));
    if (justSent.ids.size && (confirmed || Date.now() > justSent.until)) justSent = { ids: new Set(), until: 0 };
    const next = new Set([...serverProgressIds, ...justSent.ids]);
    const changed = next.size !== inProgressIds.size || [...next].some(id => !inProgressIds.has(id));
    if (!changed) return false;
    inProgressIds = next;
    VibeEvents.emit('claude:progress', { ids: [...next] });
    if (viewAllPanel) openViewAll();
    return true;
  }

  async function refreshWatchers() {
    refreshClaude();
    if (!serverOnline) {
      if (watcherActive) {
        watcherActive = false;
        updateUI();
        VibeEvents.emit('watch:changed', { active: false });
      }
      return;
    }
    const data = await VibeAPI.getWatchers();
    const wasActive = watcherActive;
    // Only show watch mode if a watcher matches the current page's origin
    const origin = window.location.origin; // e.g. "http://localhost:3001"
    watcherActive = (data.watchers || []).some(w => {
      const base = w.url.replace('*', '').replace(/\/$/, '');
      return origin.startsWith(base) || base.startsWith(origin);
    });
    if (wasActive !== watcherActive) {
      updateUI();
      VibeEvents.emit('watch:changed', { active: watcherActive });
    }
  }

  function animateToolbarOut() {
    if (!toolbarEl) return;
    closeSettings();
    closeViewAll();
    toolbarEl.classList.add('exiting');
    toolbarEl.addEventListener('animationend', () => {
      toolbarEl.classList.remove('exiting');
      VibeEvents.emit('overlay:closed');
      VibeShadowHost.hide();
    }, { once: true });
  }

  function animateToolbarIn() {
    if (!toolbarEl) return;
    // Reset animation by removing and re-adding
    toolbarEl.style.animation = 'none';
    requestAnimationFrame(() => {
      toolbarEl.style.animation = '';
    });
  }

  // --- Drag ---

  function setupDrag() {
    let isDragging = false;
    let didDrag = false;
    let startX, startY, startLeft, startTop;
    const DRAG_THRESHOLD = 4;

    toolbarEl.addEventListener('mousedown', (e) => {
      if (e.target.closest('.vibe-toolbar-btn') || e.target.closest('.vibe-toolbar-close') || e.target.closest('.vibe-toolbar-status') || e.target.closest('.vibe-toolbar-kbd')) return;

      isDragging = true;
      didDrag = false;
      toolbarEl.classList.add('dragging');
      const rect = toolbarEl.getBoundingClientRect();
      startX = e.clientX;
      startY = e.clientY;
      startLeft = rect.left;
      startTop = rect.top;

      e.preventDefault();
    });

    document.addEventListener('mousemove', (e) => {
      if (!isDragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;

      if (!didDrag && (Math.abs(dx) > DRAG_THRESHOLD || Math.abs(dy) > DRAG_THRESHOLD)) {
        didDrag = true;
      }

      const newRight = window.innerWidth - (startLeft + toolbarEl.offsetWidth) - dx;
      const newTop = startTop + dy;

      const clamped = clampPosition(newRight, newTop);

      toolbarEl.style.right = `${clamped.right}px`;
      toolbarEl.style.top = `${clamped.top}px`;
    });

    document.addEventListener('mouseup', () => {
      if (!isDragging) return;
      isDragging = false;
      toolbarEl.classList.remove('dragging');

      if (didDrag) {
        VibeAPI.saveToolbarPosition({
          right: toolbarEl.style.right,
          top: toolbarEl.style.top
        });
      }
    });

    // Suppress clicks after drag on any toolbar button
    toolbarEl.addEventListener('click', (e) => {
      if (didDrag) {
        e.stopImmediatePropagation();
        didDrag = false;
      }
    }, true);
  }

  function isToolbarVisible() {
    if (!toolbarEl || !isOverlayVisible) return false;
    if (VibeShadowHost.getHost && VibeShadowHost.getHost()) {
      return VibeShadowHost.isVisible();
    }
    return true;
  }

  function handleWindowResize() {
    if (!isToolbarVisible()) return;
    clampCurrentPosition();
  }

  function clampPosition(rightPx, topPx) {
    const toolbarWidth = toolbarEl ? (toolbarEl.offsetWidth || 300) : 300;
    const toolbarHeight = toolbarEl ? (toolbarEl.offsetHeight || 40) : 40;
    const winWidth = window.innerWidth || document.documentElement?.clientWidth || 1024;
    const winHeight = window.innerHeight || document.documentElement?.clientHeight || 768;

    const maxRight = Math.max(8, winWidth - toolbarWidth - 8);
    const maxTop = Math.max(8, winHeight - toolbarHeight - 8);

    const clampedRight = Math.max(8, Math.min(rightPx, maxRight));
    const clampedTop = Math.max(8, Math.min(topPx, maxTop));

    return { right: clampedRight, top: clampedTop };
  }

  function clampCurrentPosition() {
    if (!toolbarEl) return;
    const currentRight = toolbarEl.style.right ? parseInt(toolbarEl.style.right, 10) : 24;
    const currentTop = toolbarEl.style.top ? parseInt(toolbarEl.style.top, 10) : 24;
    const validRight = Number.isFinite(currentRight) ? currentRight : 24;
    const validTop = Number.isFinite(currentTop) ? currentTop : 24;
    const clamped = clampPosition(validRight, validTop);

    if (clamped.right !== validRight) {
      toolbarEl.style.right = `${clamped.right}px`;
    }
    if (clamped.top !== validTop) {
      toolbarEl.style.top = `${clamped.top}px`;
    }
  }

  async function restorePosition() {
    const pos = await VibeAPI.getToolbarPosition();
    if (pos && toolbarEl) {
      const rightPx = parseInt(pos.right, 10);
      const topPx = parseInt(pos.top, 10);
      const validRight = Number.isFinite(rightPx) ? rightPx : 24;
      const validTop = Number.isFinite(topPx) ? topPx : 24;
      const clamped = clampPosition(validRight, validTop);
      toolbarEl.style.right = `${clamped.right}px`;
      toolbarEl.style.top = `${clamped.top}px`;
    } else if (toolbarEl) {
      clampCurrentPosition();
    }
  }

  // --- Delete confirm ---

  function showDeleteConfirm(root) {
    return new Promise(resolve => {
      const backdrop = document.createElement('div');
      backdrop.className = 'vibe-confirm-backdrop';
      backdrop.innerHTML = `
        <div class="vibe-confirm">
          <div class="vibe-confirm-title">Delete all annotations?</div>
          <div class="vibe-confirm-msg">All annotations on this page will be permanently deleted.</div>
          <label class="vibe-confirm-skip" style="display:flex;align-items:center;gap:6px;margin:8px 0 4px;font-size:12px;color:var(--v-text-secondary,#6b7280);cursor:pointer;user-select:none;">
            <input type="checkbox" class="vibe-confirm-skip-cb" style="margin:0;">
            Don't ask again
          </label>
          <div class="vibe-confirm-actions">
            <button class="vibe-btn vibe-btn-secondary vibe-confirm-no">Cancel</button>
            <button class="vibe-btn vibe-btn-danger vibe-confirm-yes">Delete All</button>
          </div>
        </div>
      `;
      root.appendChild(backdrop);

      backdrop.querySelector('.vibe-confirm-no').addEventListener('click', () => { backdrop.remove(); resolve(false); });
      backdrop.querySelector('.vibe-confirm-yes').addEventListener('click', () => {
        const skipCb = backdrop.querySelector('.vibe-confirm-skip-cb');
        if (skipCb && skipCb.checked) {
          VibeAPI.saveSkipDeleteConfirm(true);
        }
        backdrop.remove();
        resolve(true);
      });
      backdrop.addEventListener('click', (e) => { if (e.target === backdrop) { backdrop.remove(); resolve(false); } });
    });
  }

  // --- Import / Export ---

  // Fetch a shareable export from the server and trigger a file download.
  // format: 'md' (agent, local image paths) or 'html' (self-contained, base64 images).
  async function downloadShare(format) {
    // Exclude resolved so exports match the "View all" list (no finalized variant artifacts).
    const all = (await VibeAPI.loadProjectAnnotations()).filter(a => a.status !== 'resolved');
    if (!all.length) { showInfoModal('Nothing to export', 'No annotations for this site yet.'); return; }
    const host = window.location.host.replace(/[^a-z0-9.-]/gi, '_') || 'annotations';
    try {
      let content, mime;
      if (format === 'md') {
        // Same renderer as the clipboard — client-side, works with no server.
        content = renderAnnotationsMarkdown(all, window.location.host);
        mime = 'text/markdown';
      } else if (format === 'json') {
        // The stored annotation objects in a re-importable envelope (see
        // processImport). Client-side, works with no server. Round-trips onto
        // another localhost via the settings-menu Import.
        content = buildExportEnvelope(all);
        mime = 'application/json';
      } else {
        // HTML embeds the images as base64, which needs the server to read them.
        ({ content, mime } = await VibeAPI.getShareExport(`${window.location.origin}/*`, 'html'));
      }
      const blob = new Blob([content], { type: mime || 'text/plain' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `vibe-annotations-${host}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (err) {
      console.warn('[Vibe] export failed:', err);
      // .html needs the server to read + embed the image files. Probe live —
      // a cached "offline" would misdiagnose a server that just came back.
      const status = await VibeAPI.checkServerStatus({ fresh: true }).catch(() => null);
      if (status?.outdated) {
        showInfoModal('Update your server', 'The .html export needs a newer annotations server. Run "npm update -g vibe-annotations-server" and restart it — or use the .md export, which works offline.');
      } else if (!status?.connected) {
        showInfoModal('Export failed', 'The .html export needs the local annotations server running. Start it, or use the .md export instead.');
      } else {
        // Server is up, so this isn't a "start the server" problem — most likely
        // the export request itself failed (bad response, timeout on a large set).
        showInfoModal('Export failed', 'The server is running but the export request failed. Check the server logs, then try again — or use the .md export, which works offline.');
      }
    }
  }

  // Wrap the stored annotation objects in the re-importable envelope processImport
  // expects. The `source.origin` lets Import offer a cross-origin remap; `screenshot`
  // is stripped (attachments travel by reference, not inline). Returns a JSON string.
  function buildExportEnvelope(annotations) {
    const loc = window.location;
    return JSON.stringify({
      vibe_annotations_export: true,
      version: '1.0',
      exported_at: new Date().toISOString(),
      source: { origin: loc.origin, hostname: loc.hostname, port: loc.port || '' },
      scope: 'project',
      annotations: annotations.map(a => {
        const cleaned = { ...a };
        delete cleaned.screenshot;
        return cleaned;
      })
    }, null, 2);
  }

  function triggerImport() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.style.display = 'none';
    document.body.appendChild(input);

    input.addEventListener('change', async () => {
      const file = input.files[0];
      input.remove();
      if (!file) return;

      try {
        const text = await file.text();
        const data = JSON.parse(text);
        await processImport(data);
      } catch {
        showInfoModal('Invalid file', 'The selected file is not valid JSON.');
      }
    });

    input.click();
  }

  async function processImport(data) {
    const root = VibeShadowHost.getRoot();
    if (!root) return;

    // Validate envelope
    if (!data || data.vibe_annotations_export !== true || !Array.isArray(data.annotations)) {
      showInfoModal('Invalid format', 'This file is not a Vibe Annotations export.');
      return;
    }

    // Validate origin match — offer remap if importing public URL annotations into localhost
    const currentOrigin = window.location.origin;
    let remapFrom = null;
    if (data.source?.origin && data.source.origin !== currentOrigin) {
      if (isLocalDev()) {
        const accepted = await showRemapConfirm(root, data.source.origin, currentOrigin);
        if (!accepted) return;
        remapFrom = data.source.origin;
      } else {
        showInfoModal(
          'Origin mismatch',
          `These annotations were exported from ${data.source.origin} but you are on ${currentOrigin}. Origins must match to import.`
        );
        return;
      }
    }

    // Remap URLs if importing from a different origin
    if (remapFrom) {
      for (const a of data.annotations) {
        if (a.url) a.url = a.url.replace(remapFrom, currentOrigin);
        if (a.url_path) { /* url_path is pathname-only, no origin to remap */ }
      }
    }

    // Deduplicate against existing
    const existing = await VibeAPI.loadProjectAnnotations();
    const existingIds = new Set(existing.map(a => a.id));
    const newAnnotations = data.annotations.filter(a => !existingIds.has(a.id));
    const skipped = data.annotations.length - newAnnotations.length;

    if (newAnnotations.length === 0) {
      showInfoModal('Nothing to import', `All ${data.annotations.length} annotation${data.annotations.length !== 1 ? 's' : ''} already exist locally.`);
      return;
    }

    // Confirm
    const confirmed = await showImportConfirm(root, {
      total: data.annotations.length,
      newCount: newAnnotations.length,
      skipped
    });
    if (!confirmed) return;

    // Import via background script (handles storage lock + server sync)
    await chrome.runtime.sendMessage({ action: 'importAnnotations', annotations: newAnnotations });
    // Storage listener in content.js handles re-render automatically
  }

  function showImportConfirm(root, { total, newCount, skipped }) {
    return new Promise(resolve => {
      const backdrop = document.createElement('div');
      backdrop.className = 'vibe-confirm-backdrop';
      const skipText = skipped > 0 ? `<br>${skipped} already exist and will be skipped.` : '';
      backdrop.innerHTML = `
        <div class="vibe-confirm">
          <div class="vibe-confirm-title">Import annotations</div>
          <div class="vibe-confirm-msg">${newCount} annotation${newCount !== 1 ? 's' : ''} will be imported.${skipText}</div>
          <div class="vibe-confirm-actions">
            <button class="vibe-btn vibe-btn-secondary vibe-confirm-no">Cancel</button>
            <button class="vibe-btn vibe-btn-primary vibe-confirm-yes">Import</button>
          </div>
        </div>
      `;
      root.appendChild(backdrop);

      backdrop.querySelector('.vibe-confirm-no').addEventListener('click', () => { backdrop.remove(); resolve(false); });
      backdrop.querySelector('.vibe-confirm-yes').addEventListener('click', () => { backdrop.remove(); resolve(true); });
      backdrop.addEventListener('click', (e) => { if (e.target === backdrop) { backdrop.remove(); resolve(false); } });
    });
  }

  function isLocalDev() {
    const h = window.location.hostname;
    return h === 'localhost' || h === '127.0.0.1' || h === '0.0.0.0'
      || h.endsWith('.local') || h.endsWith('.test') || h.endsWith('.localhost');
  }

  function showRemapConfirm(root, sourceOrigin, currentOrigin) {
    return new Promise(resolve => {
      const backdrop = document.createElement('div');
      backdrop.className = 'vibe-confirm-backdrop';
      backdrop.innerHTML = `
        <div class="vibe-confirm">
          <div class="vibe-confirm-title">Remap annotations?</div>
          <div class="vibe-confirm-msg">
            These annotations were exported from <strong>${escapeHTML(sourceOrigin)}</strong>.
            Remap URLs to <strong>${escapeHTML(currentOrigin)}</strong> for local development?
          </div>
          <div style="font-size:12px;color:var(--v-text-secondary);margin-top:8px;margin-bottom:4px;line-height:1.5;">
            Important: Annotations might not perfectly anchor or apply the styling changes if the selectors aren't identical.
          </div>
          <div class="vibe-confirm-actions">
            <button class="vibe-btn vibe-btn-secondary vibe-confirm-no">Cancel</button>
            <button class="vibe-btn vibe-btn-primary vibe-confirm-yes">Remap & Import</button>
          </div>
        </div>
      `;
      root.appendChild(backdrop);

      backdrop.querySelector('.vibe-confirm-no').addEventListener('click', () => { backdrop.remove(); resolve(false); });
      backdrop.querySelector('.vibe-confirm-yes').addEventListener('click', () => { backdrop.remove(); resolve(true); });
      backdrop.addEventListener('click', (e) => { if (e.target === backdrop) { backdrop.remove(); resolve(false); } });
    });
  }

  function showInfoModal(title, message) {
    const root = VibeShadowHost.getRoot();
    if (!root) return;

    const backdrop = document.createElement('div');
    backdrop.className = 'vibe-confirm-backdrop';
    backdrop.innerHTML = `
      <div class="vibe-confirm">
        <div class="vibe-confirm-title">${escapeHTML(title)}</div>
        <div class="vibe-confirm-msg">${escapeHTML(message)}</div>
        <div class="vibe-confirm-actions">
          <button class="vibe-btn vibe-btn-secondary vibe-confirm-no">OK</button>
        </div>
      </div>
    `;
    root.appendChild(backdrop);

    backdrop.querySelector('.vibe-confirm-no').addEventListener('click', () => backdrop.remove());
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) backdrop.remove(); });
  }

  // --- Helpers ---

  function escapeHTML(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  // Compact variant picker for a View all card: one radio row per variant, then
  // Choose / Update selection. On another route the rows show but stay disabled.
  function variantPickerHTML(a) {
    if (!isReviewable(a)) return '';
    const ctx = variantContext(a);
    if (!ctx.variants.length) return '';
    const current = currentVariant(ctx);
    const rows = ctx.variants.map(v => {
      const val = String(v.value);
      const on = val === current;
      return `<label class="vibe-variant-row compact${on ? ' active' : ''}">
        <input type="radio" name="vibe-variant-${escapeHTML(a.id)}" value="${escapeHTML(val)}"${on ? ' checked' : ''}${ctx.container ? '' : ' disabled'}>
        <span>${escapeHTML(v.name || val)}</span>
        ${ctx.chosen === val ? '<span class="vibe-variant-chosen-mark">Chosen</span>' : ''}
      </label>`;
    }).join('');
    const footer = ctx.container
      ? `<button type="button" class="vibe-btn vibe-btn-primary vibe-viewall-variant-choose">${chooseLabel(ctx.chosen, current)}</button>`
      : '<div class="vibe-viewall-variant-note">Open this page to preview and choose.</div>';
    return `<div class="vibe-viewall-variants" data-id="${escapeHTML(a.id)}">
      <div class="vibe-variant-list">${rows}</div>
      ${footer}
    </div>`;
  }

  function chooseLabel(chosen, selected) {
    if (chosen != null && chosen === selected) return 'Chosen ✓';
    return chosen != null ? 'Update selection' : 'Choose this variant';
  }

  function wireVariantPicker(box, a) {
    const ctx = variantContext(a);
    const chooseBtn = box.querySelector('.vibe-viewall-variant-choose');
    let chosen = ctx.chosen;
    const selected = () => box.querySelector('input[type="radio"]:checked')?.value ?? null;
    const refresh = () => {
      if (!chooseBtn) return;
      chooseBtn.textContent = chooseLabel(chosen, selected());
      chooseBtn.disabled = chosen != null && chosen === selected();
    };
    refresh();

    // Preview live and bring it into view: the badge may have lost its anchor
    // when a variant reshaped the page, but the variant itself is still there.
    box.querySelectorAll('input[type="radio"]').forEach(input => {
      input.addEventListener('change', () => {
        previewVariant(a, ctx, input.value);
        box.querySelectorAll('.vibe-variant-row').forEach(r => r.classList.toggle('active', r.contains(input)));
        variantElement(ctx, input.value)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        refresh();
      });
    });

    chooseBtn?.addEventListener('click', async () => {
      const value = selected();
      if (value == null) return;
      try {
        await chooseVariant(a, value);
        chosen = value;
        refresh();
      } catch (err) { console.warn('[Vibe] choose variant failed:', err); }
    });
  }

  // Lifecycle chip for a variants annotation in a state that awaits agent action.
  // Returns null for normal annotations and for terminal 'resolved' (filtered out).
  function variantStatusLabel(a) {
    if (!a || a.mode !== 'variants') return null;
    switch (a.status) {
      case 'variants-ready': return { text: 'Variants ready — pick one below', cls: 'ready' };
      case 'variant-chosen': return { text: 'Chosen — awaiting agent finalize', cls: 'chosen' };
      case 'variants-discarded': return { text: 'Pending agent deletion', cls: 'discarded' };
      default: return null;
    }
  }

  function formatShortcut(sc) {
    const parts = [];
    if (sc.ctrlKey) parts.push(isMac ? '\u2303' : 'Ctrl');
    if (sc.metaKey) parts.push(isMac ? '\u2318' : 'Win');
    if (sc.altKey) parts.push(isMac ? '\u2325' : 'Alt');
    if (sc.shiftKey) parts.push(isMac ? '\u21E7' : 'Shift');
    // Friendly key name
    const keyMap = { ',': ',', '.': '.', '/': '/', ' ': 'Space', ArrowUp: '\u2191', ArrowDown: '\u2193', ArrowLeft: '\u2190', ArrowRight: '\u2192' };
    const keyLabel = keyMap[sc.key] || (sc.key.length === 1 ? sc.key.toUpperCase() : sc.key);
    parts.push(keyLabel);
    return isMac ? parts.join('') : parts.join('+');
  }

  // --- Clipboard format ---



  function formatAnnotationsForClipboard(annotations) {
    const host = window.location.host;
    const count = annotations.length;

    let header = `# Vibe Annotations \u2014 ${host}`;
    header += ` \u00B7 ${count} annotation${count !== 1 ? 's' : ''}`;

    // Group by route
    const routeGroups = {};
    for (const a of annotations) {
      const route = a.url_path || (() => { try { return new URL(a.url).pathname; } catch { return '/'; } })();
      if (!routeGroups[route]) routeGroups[route] = [];
      routeGroups[route].push(a);
    }

    const sections = [];
    let globalIdx = 0;
    for (const route of Object.keys(routeGroups).sort()) {
      const items = routeGroups[route];
      const routeHeader = `## ${route} (${items.length})`;

      const blocks = items.map(a => {
        globalIdx++;
        const isStylesheet = a.type === 'stylesheet';

        if (isStylesheet) {
          const lines = [];
          lines.push(`${globalIdx}. [Stylesheet change]`);
          if (a.comment) lines.push(`   Comment: ${a.comment}`);
          if (a.css) lines.push(`   CSS rules:\n${a.css.split('\n').map(l => '      ' + l).join('\n')}`);
          return lines.join('\n');
        }

        const ec = a.element_context || {};
        const tag = ec.tag ? `<${ec.tag}>` : '';
        const text = ec.text ? truncate(ec.text, 40) : '';
        const identity = [tag, text ? `"${text}"` : ''].filter(Boolean).join(' ');

        const lines = [];
        lines.push(`${globalIdx}. ${identity}`);
        if (a.comment) lines.push(`   Comment: ${a.comment}`);
        lines.push(`   Selector: ${formatAnnotationSelector(a)}`);
        const pathStr = formatAnnotationPath(a);
        if (pathStr) lines.push(`   Path: ${pathStr}`);

        if (a.source_file_path) {
          let src = a.source_file_path;
          if (a.source_line_range) src += ` (lines ${a.source_line_range})`;
          lines.push(`   Source: ${src}`);
        }

        const pc = a.pending_changes;
        if (pc) {
          const changes = [];
          if (pc.fontSize) changes.push(`font-size: ${pc.fontSize.original} \u2192 ${pc.fontSize.value}`);
          if (pc.fontWeight) changes.push(`font-weight: ${pc.fontWeight.original} \u2192 ${pc.fontWeight.value}`);
          if (pc.lineHeight) changes.push(`line-height: ${pc.lineHeight.original} \u2192 ${pc.lineHeight.value}`);
          if (pc.textAlign) changes.push(`text-align: ${pc.textAlign.original} \u2192 ${pc.textAlign.value}`);
          ['paddingTop','paddingRight','paddingBottom','paddingLeft','marginTop','marginRight','marginBottom','marginLeft'].filter(p => pc[p]).forEach(p => {
            changes.push(`${camelToKebab(p)}: ${pc[p].original} \u2192 ${pc[p].value}`);
          });
          if (pc.display) changes.push(`display: ${pc.display.original} \u2192 ${pc.display.value}`);
          if (pc.flexDirection) changes.push(`flex-direction: ${pc.flexDirection.original} \u2192 ${pc.flexDirection.value}`);
          if (pc.flexWrap) changes.push(`flex-wrap: ${pc.flexWrap.original} \u2192 ${pc.flexWrap.value}`);
          if (pc.justifyContent) changes.push(`justify-content: ${pc.justifyContent.original} \u2192 ${pc.justifyContent.value}`);
          if (pc.alignItems) changes.push(`align-items: ${pc.alignItems.original} \u2192 ${pc.alignItems.value}`);
          if (pc.gridTemplateColumns) changes.push(`grid-template-columns: ${pc.gridTemplateColumns.original} \u2192 ${pc.gridTemplateColumns.value}`);
          if (pc.gridTemplateRows) changes.push(`grid-template-rows: ${pc.gridTemplateRows.original} \u2192 ${pc.gridTemplateRows.value}`);
          if (pc.gap) changes.push(`gap: ${pc.gap.original} \u2192 ${pc.gap.value}`);
          if (pc.columnGap) changes.push(`column-gap: ${pc.columnGap.original} \u2192 ${pc.columnGap.value}`);
          if (pc.rowGap) changes.push(`row-gap: ${pc.rowGap.original} \u2192 ${pc.rowGap.value}`);
          if (pc.borderWidth) changes.push(`border-width: ${pc.borderWidth.original} \u2192 ${pc.borderWidth.value}`);
          if (pc.borderRadius) changes.push(`border-radius: ${pc.borderRadius.original} \u2192 ${pc.borderRadius.value}`);
          if (pc.color) changes.push(`color: ${pc.color.original} \u2192 ${pc.color.variable ? `var(${pc.color.variable})` : pc.color.value}`);
          if (pc.backgroundColor) changes.push(`background-color: ${pc.backgroundColor.original} \u2192 ${pc.backgroundColor.variable ? `var(${pc.backgroundColor.variable})` : pc.backgroundColor.value}`);
          if (pc.borderColor) changes.push(`border-color: ${pc.borderColor.original} \u2192 ${pc.borderColor.variable ? `var(${pc.borderColor.variable})` : pc.borderColor.value}`);
          if (pc.width) changes.push(`width: ${pc.width.original} \u2192 ${pc.width.value}`);
          if (pc.minWidth) changes.push(`min-width: ${pc.minWidth.original} \u2192 ${pc.minWidth.value}`);
          if (pc.maxWidth) changes.push(`max-width: ${pc.maxWidth.original} \u2192 ${pc.maxWidth.value}`);
          if (pc.height) changes.push(`height: ${pc.height.original} \u2192 ${pc.height.value}`);
          if (pc.minHeight) changes.push(`min-height: ${pc.minHeight.original} \u2192 ${pc.minHeight.value}`);
          if (pc.maxHeight) changes.push(`max-height: ${pc.maxHeight.original} \u2192 ${pc.maxHeight.value}`);
          const standardProps = new Set(['fontSize','fontWeight','lineHeight','textAlign','paddingTop','paddingRight','paddingBottom','paddingLeft','marginTop','marginRight','marginBottom','marginLeft','display','flexDirection','flexWrap','justifyContent','alignItems','gridTemplateColumns','gridTemplateRows','gap','columnGap','rowGap','borderWidth','borderRadius','borderStyle','color','backgroundColor','borderColor','width','minWidth','maxWidth','height','minHeight','maxHeight']);
          for (const [prop, change] of Object.entries(pc)) {
            if (!standardProps.has(prop) && change.original && change.value) {
              changes.push(`${camelToKebab(prop)}: ${change.original} \u2192 ${change.value}`);
            }
          }
          if (changes.length) {
            lines.push(`   Design changes: ${changes.join(', ')}`);
          }
        }

        if (a.css) {
          lines.push(`   CSS rules:\n${a.css.split('\n').map(l => '      ' + l).join('\n')}`);
        }

        return lines.join('\n');
      });

      sections.push(routeHeader + '\n\n' + blocks.join('\n\n'));
    }

    return header + '\n\nFollow my instructions on these elements.\nWhen applying design changes, map values to the project design system (Tailwind classes, CSS variables, or design tokens).\n\n---\n\n' + sections.join('\n\n---\n\n');
  }

  function formatAnnotationPath(annotation) {
    const ec = annotation.element_context || {};
    if (ec.path) return ec.path;

    const segments = [];
    if (annotation.parent_chain?.length) {
      annotation.parent_chain
        .slice()
        .reverse()
        .forEach(node => segments.push(formatPathNode(node)));
    }
    if (ec.tag) {
      segments.push(formatPathNode({
        tag: ec.tag,
        classes: ec.classes || [],
        id: ec.id || null,
        role: ec.role || null
      }));
    }

    if (!segments.length) return '';
    return segments.slice(-4).join(' > ');
  }

  function formatAnnotationSelector(annotation) {
    if (annotation.selector_preview) return annotation.selector_preview;

    const ec = annotation.element_context || {};
    const attrs = [];
    const classes = VibeElementContext.getDisplayClasses(ec.classes).slice(0, 6);
    if (classes.length) attrs.push(`class="${classes.join(' ')}"`);
    if (ec.id) attrs.push(`id="${ec.id}"`);
    if (ec.role) attrs.push(`role="${ec.role}"`);

    if (ec.tag) {
      return `<${ec.tag}${attrs.length ? ' ' + attrs.join(' ') : ''}>`;
    }

    return annotation.selector;
  }

  function formatPathNode(node) {
    const tag = node.tag || 'element';
    if (node.id) return `${tag}#${sanitizePathToken(node.id)}`;

    const classes = VibeElementContext.getDisplayClasses(node.classes).slice(0, 4);
    if (classes.length) {
      return `${tag}[class="${classes.map(c => sanitizePathToken(c, 48)).join(' ')}"]`;
    }

    if (node.role) return `${tag}[role="${sanitizePathToken(node.role)}"]`;
    return tag;
  }

  function sanitizePathToken(value, maxLen = 48) {
    return String(value).replace(/\s+/g, ' ').trim().slice(0, maxLen);
  }

  function applyBadgeColor(color) {
    const root = VibeShadowHost.getRoot();
    if (root) root.host.style.setProperty('--v-badge-bg', color);
  }

  function camelToKebab(str) {
    return str.replace(/[A-Z]/g, m => '-' + m.toLowerCase());
  }

  function truncate(str, max) {
    const clean = str.replace(/\s+/g, ' ').trim();
    if (clean.length <= max) return clean;
    return clean.substring(0, max) + '\u2026';
  }

const VibeToolbar = { init, animateOut: animateToolbarOut };
export default VibeToolbar;
