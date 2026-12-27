import test from 'node:test';
import assert from 'node:assert';

import VibeShadowHost from '../lib/content/shadow-host.js';

// Just enough DOM for the host element and its listeners.
function setup() {
  const page = new EventTarget();
  page.body = { appendChild(el) { el.parentNode = page.body; }, removeChild() {} };
  page.querySelectorAll = () => []; // no open modal
  page.createElement = () => {
    const el = new EventTarget();
    el.style = {};
    el.attachShadow = () => ({ appendChild() {} });
    el.matches = () => false;
    el.removeAttribute = () => {};
    return el;
  };
  globalThis.document = page;
  globalThis.MutationObserver = class { observe() {} disconnect() {} };
  globalThis.window = {
    handlers: {},
    addEventListener(type, fn) { this.handlers[type] = fn; },
    removeEventListener(type) { delete this.handlers[type]; },
  };
  VibeShadowHost.destroy();
  VibeShadowHost.init();
  return { page, host: VibeShadowHost.getHost() };
}

test('keys typed in the Vibe UI do not reach the page', () => {
  const { host } = setup();

  for (const type of ['keydown', 'keypress', 'keyup']) {
    const event = new Event(type, { bubbles: true });
    host.dispatchEvent(event);
    assert.strictEqual(event.cancelBubble, true, type);
  }
});

test('Vibe key handlers run for keys in the Vibe UI and on the page', () => {
  const { page, host } = setup();
  const seen = [];
  const handler = (e) => seen.push(e.type);

  VibeShadowHost.addKeydownListener(handler);
  host.dispatchEvent(new Event('keydown', { bubbles: true }));
  page.dispatchEvent(new Event('keydown'));
  assert.strictEqual(seen.length, 2);

  VibeShadowHost.removeKeydownListener(handler);
  host.dispatchEvent(new Event('keydown', { bubbles: true }));
  page.dispatchEvent(new Event('keydown'));
  assert.strictEqual(seen.length, 2);
});

// Sends a mouse event through the window listeners; returns whether the page gets it.
function reachesPage(type, target, { isTrusted = true, detail = 1 } = {}) {
  let reached = true;
  window.handlers[type]({
    type, isTrusted, detail,
    composedPath: () => [target],
    preventDefault() {},
    stopImmediatePropagation() { reached = false; },
  });
  return reached;
}

test('a press that starts in the Vibe UI never clicks the page', () => {
  const { page, host } = setup();

  reachesPage('pointerdown', host);
  assert.strictEqual(reachesPage('mousedown', page), false);
  assert.strictEqual(reachesPage('click', page), false);
  assert.strictEqual(reachesPage('click', page), true, 'only that press');

  reachesPage('pointerdown', host);
  assert.strictEqual(reachesPage('click', host), true, 'Vibe gets its own clicks');
});

test('picking an element keeps the rest of the press from the page', () => {
  const { page } = setup();

  reachesPage('pointerdown', page);
  VibeShadowHost.claimPress();
  assert.strictEqual(reachesPage('mousedown', page), false);
  assert.strictEqual(reachesPage('click', page), false);
});

test('ordinary, scripted and keyboard clicks reach the page', () => {
  const { page, host } = setup();

  reachesPage('pointerdown', page);
  assert.strictEqual(reachesPage('mousedown', page), true);
  assert.strictEqual(reachesPage('click', page), true);

  reachesPage('pointerdown', host); // released without a click
  assert.strictEqual(reachesPage('click', page, { isTrusted: false }), true);
  assert.strictEqual(reachesPage('click', page, { detail: 0 }), true);
});
