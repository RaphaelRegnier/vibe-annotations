import assert from 'node:assert/strict';
import test from 'node:test';
// Importing the wizard also checks that its dependencies load on this Node.
import { planServerStep } from '../lib/init/index.js';

const plan = (installed, running, latest) => {
  const p = planServerStep({ installed, running, latest });
  return Object.keys(p).filter(k => p[k]).join('+');
};

test('init installs, updates and restarts only when needed', () => {
  assert.equal(plan(null, null, '0.5.6'), 'install+start');
  assert.equal(plan('0.5.6', null, '0.5.6'), 'start');
  assert.equal(plan('0.5.6', '0.5.6', '0.5.6'), '');
  assert.equal(plan('0.5.4', '0.5.4', '0.5.6'), 'update+restart');
  assert.equal(plan('0.5.4', null, '0.5.6'), 'update+start');
  // Updated by hand, but the old process was never restarted.
  assert.equal(plan('0.5.6', '0.5.4', '0.5.6'), 'restart');
  // Running from another copy, such as a pnpm global install.
  assert.equal(plan(null, '0.5.4', '0.5.6'), 'install+restart');
  assert.equal(plan(null, '0.5.6', '0.5.6'), 'install');
});

test('init leaves the server alone when the latest version is unknown', () => {
  assert.equal(plan('0.5.4', '0.5.4', null), '');
  assert.equal(plan(null, '0.5.4', null), 'install');
  // A local build newer than npm is never downgraded.
  assert.equal(plan('0.6.0', '0.6.0', '0.5.6'), '');
});
