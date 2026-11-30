import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, PASSWORD } from './helpers.js';

// New chairman / AO / faculty / principal accounts accept their edition of the
// Terms once, at their first sign-in, before anything else (even the password
// change), on every client. Nobody else, and never again.

const legal = await import('../src/services/legal.js');

let ctx;
let admin;
before(async () => {
  ctx = await startServer();
  const PAST = '2025-01-01T00:00:00.000Z';
  const TEXT = { 'g.md': '# General terms', 's.md': '# Staff terms', 'm.md': '# Management terms', 's2.md': '# Staff terms, version 2' };
  await legal.syncPolicyVersions({
    registry: [
      { policyId: 'terms', version: 1, file: 'g.md', status: 'published', effectiveAt: PAST, requiresAcceptance: false },
      { policyId: 'privacy', version: 1, file: 'g.md', status: 'published', effectiveAt: PAST },
      { policyId: 'terms_staff', version: 1, file: 's.md', status: 'published', effectiveAt: PAST },
      { policyId: 'terms_management', version: 1, file: 'm.md', status: 'published', effectiveAt: PAST },
    ],
    readContent: async (f) => TEXT[f],
    log: { warn() {} },
  });
  ctx.TEXT = TEXT;
  const a = await ctx.createUser({ role: 'admin', name: 'Admin User' });
  admin = { u: a, ...(await ctx.loginMobile(a)) };
});
after(async () => {
  await ctx.stop();
});

const MOBILE = { 'x-client-platform': 'mobile', 'user-agent': 'okhttp/4.12.0' };
const call = (s, method, path, body) => ctx.request(method, path, { token: s.token, headers: MOBILE, body });
let seq = 0;
/** A brand-new account exactly as the app creates it (temporary password, flag from the model). */
async function newAccount(role, extra = {}) {
  seq += 1;
  const u = await ctx.createUser({ role, department: 'CSE', employeeId: `FS-${role}-${seq}`, mustChangePassword: true, termsAcceptancePending: undefined, ...extra });
  return { u, ...(await ctx.loginMobile(u)) };
}

test('a new faculty account: agree first, then choose a password, then use the app', async () => {
  const s = await newAccount('faculty');
  assert.equal(s.user.legal.termsRequired, true, 'asked straight after entering credentials');
  assert.equal(s.user.legal.termsVersion, 1);

  // Everything is refused, the password change included, until the Terms are accepted.
  assert.equal((await call(s, 'GET', '/dashboard')).body.code, 'TERMS_ACCEPTANCE_REQUIRED');
  const early = await call(s, 'POST', '/auth/change-password', { currentPassword: PASSWORD, newPassword: 'NewPass@2026' });
  assert.equal(early.status, 403);
  assert.equal(early.body.code, 'TERMS_ACCEPTANCE_REQUIRED');

  // The account can read itself and its own edition of the Terms.
  assert.equal((await call(s, 'GET', '/auth/me')).status, 200);
  assert.equal((await call(s, 'GET', '/legal/policies/terms')).body.content, ctx.TEXT['s.md']);

  // Accepting needs the literal agreement and the version shown.
  assert.equal((await call(s, 'POST', '/legal/accept', { policyId: 'terms', version: 1, agreed: 'yes' })).status, 422);
  assert.equal((await call(s, 'POST', '/legal/accept', { policyId: 'terms', version: 7, agreed: true })).status, 409);
  const ok = await call(s, 'POST', '/legal/accept', { policyId: 'terms', version: 1, agreed: true });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.termsRequired, false);

  const record = await ctx.models.PolicyAcceptance.findOne({ user: s.u._id }).lean();
  assert.equal(record.policyId, 'terms_staff', 'the staff edition is the one accepted');
  assert.equal((await ctx.models.User.findById(s.u._id).lean()).termsAcceptancePending, false);

  // Next comes the password; then the app opens.
  assert.equal((await call(s, 'GET', '/dashboard')).body.code, 'PASSWORD_CHANGE_REQUIRED');
  const changed = await call(s, 'POST', '/auth/change-password', { currentPassword: PASSWORD, newPassword: 'NewPass@2026' });
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  assert.equal(changed.body.user.legal.termsRequired, false);
  assert.equal((await ctx.request('GET', '/dashboard', { token: changed.body.accessToken, headers: MOBILE })).status, 200);
});

test('never asked again: not at the next sign-in, and not for a new Terms version', async () => {
  const s = await newAccount('principal');
  assert.equal((await call(s, 'POST', '/legal/accept', { policyId: 'terms', version: 1, agreed: true })).status, 200);
  await ctx.models.User.updateOne({ _id: s.u._id }, { $set: { mustChangePassword: false } });

  await legal.syncPolicyVersions({
    registry: [{ policyId: 'terms_staff', version: 2, file: 's2.md', status: 'published', effectiveAt: '2025-06-01T00:00:00.000Z' }],
    readContent: async (f) => ctx.TEXT[f],
    log: { warn() {} },
  });
  const again = await ctx.loginMobile(s.u);
  assert.equal(again.user.legal.termsRequired, false);
  assert.equal((await ctx.request('GET', '/dashboard', { token: again.token, headers: MOBILE })).status, 200);
});

test('chairman and AO accept the management edition', async () => {
  for (const role of ['chairman', 'ao']) {
    const s = await newAccount(role);
    assert.equal(s.user.legal.termsRequired, true, role);
    assert.equal((await call(s, 'GET', '/legal/policies/terms')).body.content, ctx.TEXT['m.md'], role);
    assert.equal((await call(s, 'POST', '/legal/accept', { policyId: 'terms', version: 1, agreed: true })).status, 200, role);
    const record = await ctx.models.PolicyAcceptance.findOne({ user: s.u._id }).lean();
    assert.equal(record.policyId, 'terms_management', role);
  }
});

test('the web portal is gated the same way', async () => {
  seq += 1;
  const u = await ctx.createUser({ role: 'faculty', department: 'CSE', employeeId: `FS-web-${seq}`, termsAcceptancePending: undefined });
  const web = await ctx.loginWeb(u);
  assert.equal(web.user.legal.termsRequired, true);
  assert.equal((await ctx.request('GET', '/dashboard', { token: web.token })).body.code, 'TERMS_ACCEPTANCE_REQUIRED');
});

test('dean and HOD accounts are asked too, and accept the staff edition', async () => {
  for (const role of ['dean', 'hod']) {
    const s = await newAccount(role);
    assert.equal(s.user.legal.termsRequired, true, role);
    assert.equal((await call(s, 'GET', '/dashboard')).body.code, 'TERMS_ACCEPTANCE_REQUIRED', role);
    // The version to accept is the current staff edition, as the server reports it.
    assert.equal((await call(s, 'POST', '/legal/accept', { policyId: 'terms', version: s.user.legal.termsVersion, agreed: true })).status, 200, role);
    assert.equal((await ctx.models.PolicyAcceptance.findOne({ user: s.u._id }).lean()).policyId, 'terms_staff', role);
  }
});

test('only new chairman, AO, faculty, principal, dean and HOD accounts are asked', async () => {
  for (const role of ['student', 'office', 'coe', 'security', 'warden', 'transport']) {
    const s = await newAccount(role, ['student'].includes(role) ? { section: 'A' } : {});
    assert.equal(s.user.legal.termsRequired, false, role);
    assert.equal((await ctx.models.User.findById(s.u._id).lean()).termsAcceptancePending, undefined, role);
  }
});

test('an account created through the admin form is flagged; existing accounts and role changes are not', async () => {
  const created = await call(admin, 'POST', '/admin/users', {
    role: 'faculty', name: 'New Faculty', email: `newfac${Date.now()}@test.edu`, password: 'Welcome@123',
    employeeId: `E-${Date.now()}`, department: 'CSE', teachingYears: [2, 3], teachingSections: ['A', 'B'],
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal((await ctx.models.User.findById(created.body._id).lean()).termsAcceptancePending, true);

  // An account that existed before this feature (no flag stored) is never asked.
  const old = await ctx.createUser({ role: 'faculty', department: 'CSE', employeeId: `FS-old-${Date.now()}` });
  await ctx.models.User.collection.updateOne({ _id: old._id }, { $unset: { termsAcceptancePending: '' } });
  assert.equal((await ctx.loginMobile(old)).user.legal.termsRequired, false);

  // A student later made faculty is not a new account: not asked.
  const student = await ctx.createUser({ role: 'student', department: 'CSE', section: 'A', termsAcceptancePending: undefined });
  student.set({ role: 'faculty', employeeId: `FS-promo-${Date.now()}`, year: undefined, semester: undefined, section: undefined });
  await student.save();
  assert.equal((await ctx.loginMobile(student)).user.legal.termsRequired, false);
});
