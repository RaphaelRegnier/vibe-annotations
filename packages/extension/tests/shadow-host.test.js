import test from 'node:test';
import assert from 'node:assert';

import VibeShadowHost from '../lib/content/shadow-host.js';

// Just enough DOM for the host element and its listeners.
function setup() {
  const page = new EventTarget();
  page.body = { appendChild() {} };
  page.createElement = () => {
    const el = new EventTarget();
    el.style = {};
    el.attachShadow = () => ({ appendChild() {} });
    return el;
  };
  globalThis.document = page;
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
