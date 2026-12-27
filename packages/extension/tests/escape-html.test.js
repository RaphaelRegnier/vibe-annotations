import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { escapeHTML } from '../lib/content/escape-html.js';

test('escapes tags and both kinds of quotes', () => {
  assert.equal(escapeHTML(`"><img onerror='x'>&`), '&quot;&gt;&lt;img onerror=&#39;x&#39;&gt;&amp;');
});

test('accepts numbers and missing values', () => {
  assert.equal(escapeHTML(12), '12');
  assert.equal(escapeHTML(undefined), '');
  assert.equal(escapeHTML(null), '');
});

test('annotation ids and sizes are escaped in the templates', () => {
  const read = (f) => readFileSync(new URL(`../lib/content/${f}`, import.meta.url), 'utf8');
  assert.doesNotMatch(read('floating-toolbar.js'), /"[^"\n]*\$\{a\.id\}/);
  assert.doesNotMatch(read('popover-panels.js'), /\$\{vals\./);
});
