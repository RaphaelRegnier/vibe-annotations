// The "Vibe needs access" modal. Shown inside the page (Chrome) and as the
// content of the extension's own permission window (Firefox).

function escapeHTML(str) {
  return String(str).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

export function siteModalContent(hostname) {
  return {
    title: 'Enable Vibe Annotations?',
    bodyHTML: `Grant access to <strong>${escapeHTML(hostname || 'this site')}</strong> so the annotation toolbar can load here.`,
    actions: [
      { value: 'site', label: 'Enable on this site' },
      { value: 'all', label: 'Enable on all sites' },
    ],
  };
}

export function screenshotModalContent() {
  return {
    title: 'Allow screenshots?',
    bodyHTML: 'Firefox only allows screenshots with access to all sites. Vibe Annotations takes one when you save an annotation with Screenshots on, or when you ask for one.',
    actions: [{ value: 'screenshots', label: 'Continue' }],
  };
}

// request(value) → { granted, error? }. It runs directly in the click handler,
// before anything async: Firefox only accepts permission requests from there.
export function createPermissionModal({ title, bodyHTML, actions }, { request, onGranted, onCancel }) {
  const backdrop = document.createElement('div');
  backdrop.className = 'vibe-permission-backdrop';
  backdrop.innerHTML = `
    <div class="vibe-permission-modal">
      <img class="vibe-permission-logo" src="${chrome.runtime.getURL('assets/icons/icon-hq.png')}" alt="">
      <h2 class="vibe-permission-title">${title}</h2>
      <p class="vibe-permission-body">${bodyHTML}</p>
      <div class="vibe-permission-actions">
        ${actions.map((a, i) => `<button class="vibe-permission-btn vibe-permission-${i ? 'secondary' : 'primary'}" data-value="${a.value}" type="button">${a.label}</button>`).join('')}
        <button class="vibe-permission-btn vibe-permission-cancel" type="button">Cancel</button>
      </div>
      <div class="vibe-permission-status" aria-live="polite"></div>
    </div>
  `;

  const statusEl = backdrop.querySelector('.vibe-permission-status');
  const setBusy = (busy) => {
    backdrop.querySelectorAll('.vibe-permission-btn').forEach(b => { b.disabled = busy; });
    backdrop.classList.toggle('vibe-permission-busy', busy);
  };

  backdrop.querySelector('.vibe-permission-cancel').addEventListener('click', onCancel);
  backdrop.querySelectorAll('[data-value]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const pending = request(btn.dataset.value);
      setBusy(true);
      statusEl.textContent = 'Requesting permission…';
      try {
        const { granted, error } = await pending;
        if (granted) {
          statusEl.textContent = 'Granted';
          await onGranted(btn.dataset.value);
          return;
        }
        statusEl.textContent = error || 'Permission was not granted.';
      } catch (err) {
        statusEl.textContent = err?.message || 'Request failed.';
      }
      setBusy(false);
    });
  });

  return backdrop;
}
