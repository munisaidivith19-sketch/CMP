/**
 * Regressions for the SonarQube blocker/critical fixes: explicit sort
 * comparators keep the exact previous order for identifiers, numeric lists
 * sort numerically, and the AI-doubts unblock never hands a request value
 * (e.g. an operator object) to a MongoDB query. No database is needed: every
 * rejected input fails before a query runs.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byCodeUnit, byNumber } from '../src/utils/compare.js';
import { scopeLabel } from '../src/services/exams.js';
import { unblock } from '../ai/strikes.js';
import { POLICY_CATALOGUE, normalizePolicies } from '../src/policies.js';

test('byCodeUnit gives exactly the default string sort order (stored ids do not move)', () => {
  const ids = ['view_all', 'viewer', 'View', 'approve', 'a_b', 'aB', 'ab', 'Z', '10', '9', 'é', 'e'];
  assert.deepEqual([...ids].sort(byCodeUnit), [...ids].sort());
});

test('byNumber sorts numerically, unlike the default sort', () => {
  assert.deepEqual([10, 2, 1].sort(byNumber), [1, 2, 10]);
  assert.deepEqual(['10', '2'].sort(byNumber), ['2', '10']);
});

test('exam scope label lists years in numeric order', () => {
  assert.equal(scopeLabel({ years: [4, 1, 2] }), 'All Departments · 1st, 2nd, 4th Year · All Sections');
  assert.equal(scopeLabel({ years: [6, 5] }), 'All Departments · 5th, 6th Year · All Sections');
});

test('AI-doubts unblock rejects anything but a 24-hex id before any query', async () => {
  for (const bad of [{ $ne: null }, { $gt: '' }, ['507f1f77bcf86cd799439011'], 'aaaaaaaaaaaa', '', null, undefined, 123]) {
    await assert.rejects(unblock(bad), (err) => err.status === 400, JSON.stringify(bad) ?? String(bad));
  }
});

test('policy actions are still stored in canonical (code-unit) order', () => {
  // A module with several actions, requested in reverse order.
  const [module, def] = Object.entries(POLICY_CATALOGUE).find(([, d]) => Object.keys(d.actions).length > 1 && d.scopes.includes('campus'));
  const actions = Object.keys(def.actions).reverse();
  const [policy] = normalizePolicies([{ module, actions, scope: 'campus' }]);
  assert.deepEqual(policy.actions, [...actions].sort());
});
