import test from 'node:test';
import assert from 'node:assert/strict';
import { isOlderVersion, serverUpdateFor } from '../lib/server-update.js';

test('compares versions by number, not by text', () => {
  assert.equal(isOlderVersion('0.5.9', '0.5.10'), true);
  assert.equal(isOlderVersion('0.5.10', '0.5.9'), false);
  assert.equal(isOlderVersion('0.5.6', '0.5.6'), false);
  assert.equal(isOlderVersion('0.9.9', '1.0.0'), true);
});

test('a server that reports the latest version is compared with it', () => {
  assert.equal(serverUpdateFor('0.5.8', '0.5.8'), null);
  assert.equal(serverUpdateFor('0.6.0', '0.5.8'), null); // unreleased build
  assert.deepEqual(serverUpdateFor('0.5.8', '0.5.9'), { id: '0.5.9', current: '0.5.8', latest: '0.5.9', security: false });
});

test('a server too old to report it always has an update', () => {
  assert.deepEqual(serverUpdateFor('0.5.7', undefined), { id: 'unknown', current: '0.5.7', latest: null, security: false });
  assert.equal(serverUpdateFor('0.5.4', undefined).security, true);
  assert.equal(serverUpdateFor('0.5.5', undefined).security, true);
  assert.equal(serverUpdateFor('0.5.6', undefined).security, false);
});

test('says nothing when the version or the latest one is unknown', () => {
  assert.equal(serverUpdateFor(null, undefined), null);
  assert.equal(serverUpdateFor('0.5.8', null), null);
});
