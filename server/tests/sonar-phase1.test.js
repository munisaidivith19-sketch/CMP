/**
 * Regressions for SonarQube phase 1 (javascript:S8786, javascript:S9383):
 * - the linear trailing-slash trim and email check give exactly the results
 *   of the regular expressions they replace, and stay fast on inputs that
 *   made those expressions backtrack for seconds or minutes;
 * - fire-and-forget notification helpers never reject (Node 24 exits on an
 *   unhandled rejection).
 * No database is needed.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLooseEmail, trimTrailingSlashes } from '../src/utils/strings.js';
import User from '../src/models/User.js';
import { notifyRoles } from '../src/utils/notify.js';
import { announceClassAttendance } from '../src/services/attendanceLive.js';

const OLD_TRIM = (s) => s.replace(/\/+$/, '');
const OLD_EMAIL = (s) => /^\S+@\S+\.\S+$/.test(s);

/** Every string up to `len` characters over a small alphabet. */
function* strings(alphabet, len) {
  yield '';
  for (let n = 1; n <= len; n += 1) {
    const idx = new Array(n).fill(0);
    for (;;) {
      yield idx.map((i) => alphabet[i]).join('');
      let k = n - 1;
      while (k >= 0 && idx[k] === alphabet.length - 1) idx[k--] = 0;
      if (k < 0) break;
      idx[k] += 1;
    }
  }
}

function elapsedMs(fn) {
  const t = performance.now();
  fn();
  return performance.now() - t;
}

test('trimTrailingSlashes matches s.replace(/\\/+$/, "") exactly', () => {
  for (const s of strings(['/', 'a', '.', ' '], 6)) assert.equal(trimTrailingSlashes(s), OLD_TRIM(s), JSON.stringify(s));
  for (const s of ['/api/auth/login/', '/api//', '/', '', '/api/x/y', 'http://h:1/base///']) assert.equal(trimTrailingSlashes(s), OLD_TRIM(s));
});

test('trimTrailingSlashes is linear on a long run of slashes that does not end the path', () => {
  const path = `/api${'/'.repeat(200_000)}x`;
  assert.ok(elapsedMs(() => trimTrailingSlashes(path)) < 50);
  assert.equal(trimTrailingSlashes(path), path);
});

test('isLooseEmail matches /^\\S+@\\S+\\.\\S+$/ exactly', () => {
  for (const s of strings(['a', '@', '.', ' '], 7)) assert.equal(isLooseEmail(s), OLD_EMAIL(s), JSON.stringify(s));
  for (const s of ['a@b.co', 'first.last@college.edu.in', 'a@b.', '@b.co', 'a@.co', 'a b@c.d', 'a@b.c\t', 'a @b.co', 'a@@b..c', 'x@y.z.']) {
    assert.equal(isLooseEmail(s), OLD_EMAIL(s), JSON.stringify(s));
  }
});

test('isLooseEmail is fast on the input that took the old expression over a minute', () => {
  const attack = `${'@.'.repeat(100_000)} `;
  assert.ok(elapsedMs(() => assert.equal(isLooseEmail(attack), false)) < 50);
});

/** Validation errors of a new User, or {} when it is valid. */
async function userErrors(fields) {
  try {
    await new User({ name: 'A B', password: 'x'.repeat(12), ...fields }).validate();
    return {};
  } catch (err) {
    return err.errors || {};
  }
}

test('User email validation keeps its rule and message, and is fast on crafted input', async () => {
  assert.equal((await userErrors({ email: 'a@b.co' })).email, undefined);
  assert.equal((await userErrors({ email: 'not-an-email' })).email.message, 'Invalid email');
  const t = performance.now();
  const crafted = await userErrors({ email: `${'@.'.repeat(5000)}x x` });
  assert.ok(performance.now() - t < 200);
  assert.equal(crafted.email.message, 'Invalid email');
  // Empty value is still reported by `required`, not by the email rule.
  assert.equal((await userErrors({})).email.kind, 'required');
});

test('notifyRoles resolves to [] instead of rejecting when the role lookup fails', async () => {
  const realFind = User.find;
  User.find = () => ({ distinct: async () => { throw new Error('db down'); } });
  try {
    assert.deepEqual(await notifyRoles(['admin'], { type: 'system', title: 't', message: 'm' }), []);
  } finally {
    User.find = realFind;
  }
});

test('announceClassAttendance resolves (does not reject) for a day that is not a Date', async () => {
  await assert.doesNotReject(announceClassAttendance({ department: 'CSE', year: 2, section: 'A', day: '2026-01-05' }, null));
});
