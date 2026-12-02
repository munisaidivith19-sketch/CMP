import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { io as ioClient } from 'socket.io-client';
import { startServer, PASSWORD } from './helpers.js';

const legal = await import('../src/services/legal.js');
const { POLICY_REGISTRY } = await import('../src/legal/registry.js');

let ctx;
before(async () => {
  ctx = await startServer();
});
after(async () => {
  await ctx.stop();
});

const PAST = '2025-01-01T00:00:00.000Z';
const TEXT = {
  'terms-a.md': '# Terms A\n\nFirst terms.',
  'terms-b.md': '# Terms B\n\nMaterial change.',
  'terms-c.md': '# Terms C\n\nTypo fix.',
  'privacy-a.md': '# Privacy A',
  'privacy-b.md': '# Privacy B',
  'terms-draft.md': '# Draft terms',
};
const readContent = async (file) => TEXT[file];
const entry = (policyId, version, file, extra = {}) => ({ policyId, version, file, status: 'published', effectiveAt: PAST, requiresAcceptance: policyId === 'terms', ...extra });
const publish = (...entries) => legal.syncPolicyVersions({ registry: entries, readContent, log: { warn() {} } });

const MOBILE = { 'x-client-platform': 'mobile', 'user-agent': 'okhttp/4.12.0' };
const DESKTOP = { 'x-client-platform': 'gate-desktop', 'x-device-name': 'Main Gate PC', 'x-gate-name': 'Main Gate', 'user-agent': 'VEXONGateScanner/1.0.0 (Windows NT 10.0)' };

// The Terms gate applies to the Gate Scanner only; the web, Android and iOS apps are never asked.
let guardSeq = 0;
async function loginGuard(u) {
  const res = await ctx.request('POST', '/auth/login', { body: { email: u.email, password: PASSWORD }, headers: DESKTOP });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return { token: res.body.accessToken, refreshToken: res.body.refreshToken, user: res.body.user };
}
async function guard(extra = {}) {
  guardSeq += 1;
  const u = await ctx.createUser({ role: 'security', employeeId: `LP-${guardSeq}`, ...extra });
  return { u, ...(await loginGuard(u)) };
}
async function webStudent() {
  const u = await ctx.createUser({ role: 'student', department: 'CSE', section: 'A' });
  return { u, ...(await ctx.loginWeb(u)) };
}
async function mobileStudent() {
  const u = await ctx.createUser({ role: 'student', department: 'CSE', section: 'A' });
  return { u, ...(await ctx.loginMobile(u)) };
}
const accept = (s, body) => ctx.request('POST', '/legal/accept', { token: s.token, headers: DESKTOP, body });
const dashboard = (s) => ctx.request('GET', '/gate-scanner/dashboard', { token: s.token, headers: DESKTOP });
// The Terms are for signed-in readers only; these tests read them as a student.
let readerToken;
async function readTerms(path) {
  if (!readerToken) readerToken = (await ctx.loginMobile(await ctx.createUser({ role: 'student', department: 'CSE', section: 'A' }))).token;
  return ctx.request('GET', path, { token: readerToken, headers: MOBILE });
}

// ── Before anything is published ───────────────────────────────────

test('no published Terms: nobody is gated and the public documents are 404', async () => {
  const s = await guard();
  assert.equal(s.user.legal.termsRequired, false);
  assert.equal(s.user.legal.termsVersion, null);
  assert.equal((await dashboard(s)).status, 200);
  assert.equal((await readTerms('/legal/policies/terms')).status, 404);
  assert.equal((await accept(s, { policyId: 'terms', version: 1, agreed: true })).status, 404);
});

test('the shipped registry syncs: every published Terms and Privacy Policy version, idempotently', async () => {
  // Read-only check in a throw-away collection state: sync, inspect, then remove.
  const first = await legal.syncPolicyVersions();
  assert.equal(first.inserted, POLICY_REGISTRY.length);
  const again = await legal.syncPolicyVersions();
  assert.equal(again.inserted, 0);
  assert.equal(again.unchanged, POLICY_REGISTRY.length);
  const docs = await ctx.models.PolicyVersion.find().lean();
  assert.deepEqual(docs.map((d) => `${d.policyId} v${d.version}`).sort(), POLICY_REGISTRY.map((e) => `${e.policyId} v${e.version}`).sort());
  assert.ok(['privacy v1', 'privacy v2', 'privacy v4', 'terms v3'].every((k) => docs.some((d) => `${d.policyId} v${d.version}` === k && d.status === 'published')));
  for (const d of docs) {
    const shipped = POLICY_REGISTRY.find((e) => e.policyId === d.policyId && e.version === d.version);
    assert.equal(d.status, shipped.status === 'draft' ? 'draft' : 'published');
    assert.match(d.contentHash, /^[a-f0-9]{64}$/);
    assert.equal(d.contentHash, legal.hashContent(d.content));
    // Public documents never expose internal infrastructure details.
    assert.doesNotMatch(d.content, /mongodb(\+srv)?:\/\/|\b\d{1,3}(\.\d{1,3}){3}\b|onrender\.com|API_KEY|SECRET|password\s*[:=]/i);
  }
  // Remove them through the raw driver (the model refuses deletes by design).
  await ctx.models.PolicyVersion.collection.deleteMany({});
  legal.clearLegalCache();
});

test('the newest Privacy Policy is finished and covers what Google Play asks for', () => {
  const newest = POLICY_REGISTRY.filter((e) => e.policyId === 'privacy' && e.status === 'published').sort((a, b) => b.version - a.version)[0];
  const text = readFileSync(new URL(`../src/legal/content/${newest.file}`, import.meta.url), 'utf8');
  assert.doesNotMatch(text, /\[(TO BE|CONFIRM|COLLEGE|BOTH)/i, 'no unfilled placeholders');
  // App name, a privacy contact, what is collected, who receives it, security, retention, deletion.
  for (const needed of [/J\.N\.N Campus Connect/, /[\w.]+@[\w.]+\.\w+/, /^## .*Information we collect/m, /^## .*Who can see/m, /^## .*protect/m, /^## .*How long/m, /^## .*Deleting your account/m]) {
    assert.match(text, needed);
  }
});

// ── Publishing and public access ───────────────────────────────────

test('publish v1: the Privacy Policy is public, the Terms need a signed-in reader', async () => {
  const r = await publish(entry('terms', 1, 'terms-a.md'), entry('privacy', 1, 'privacy-a.md', { requiresAcceptance: true }));
  assert.equal(r.inserted, 2);

  const list = await readTerms('/legal/policies');
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.policies.map((p) => [p.policyId, p.version]).sort(), [['privacy', 1], ['terms', 1]]);
  assert.ok(list.body.policies.every((p) => p.content === undefined), 'the list carries no text');

  // Signed out: only the Privacy Policy is public; the Terms are refused.
  const anonList = await ctx.request('GET', '/legal/policies');
  assert.deepEqual(anonList.body.policies.map((p) => p.policyId), ['privacy']);
  assert.equal((await ctx.request('GET', '/legal/policies/terms')).status, 401);
  assert.equal((await ctx.request('GET', '/legal/policies/terms/versions/1')).status, 401);

  const terms = await readTerms('/legal/policies/terms');
  assert.equal(terms.status, 200);
  assert.equal(terms.body.title, 'Terms and Conditions');
  assert.equal(terms.body.version, 1);
  assert.equal(terms.body.content, TEXT['terms-a.md']);
  assert.ok(terms.body.effectiveAt);
  assert.equal(terms.body._id, undefined, 'no internal ids');
  assert.match(terms.headers.get('cache-control'), /private/);

  const privacy = await ctx.request('GET', '/legal/policies/privacy');
  assert.equal(privacy.status, 200);
  assert.equal(privacy.body.requiresAcceptance, false, 'only the Terms can require acceptance');

  assert.equal((await ctx.request('GET', '/legal/policies/cookies')).status, 422);
  assert.equal((await readTerms('/legal/policies/terms/versions/1')).body.version, 1);
  assert.equal((await readTerms('/legal/policies/terms/versions/9')).status, 404);
});

test('legal documents stay readable during maintenance', async () => {
  await ctx.models.PlatformState.updateOne({ _id: 'platform' }, { $set: { mode: 'maintenance' } }, { upsert: true });
  const { invalidatePlatformCache } = await import('../src/services/platformState.js');
  invalidatePlatformCache();
  try {
    assert.equal((await ctx.request('GET', '/legal/policies/privacy')).status, 200);
    assert.equal((await readTerms('/legal/policies/terms')).status, 200);
    assert.equal((await ctx.request('GET', '/announcements')).status, 503, 'other public endpoints are closed');
  } finally {
    await ctx.models.PlatformState.updateOne({ _id: 'platform' }, { $set: { mode: 'normal' } });
    invalidatePlatformCache();
  }
});

// ── The gate ───────────────────────────────────────────────────────

test('first sign-in on the Gate Scanner: user.legal says acceptance is required and protected APIs refuse', async () => {
  const s = await guard();
  assert.equal(s.user.legal.termsRequired, true);
  assert.equal(s.user.legal.termsVersion, 1);
  assert.equal(s.user.legal.termsAcceptedVersion, null);
  assert.equal(s.user.legal.privacyVersion, 1);

  const res = await dashboard(s);
  assert.equal(res.status, 403);
  assert.equal(res.body.code, 'TERMS_ACCEPTANCE_REQUIRED');

  // Open while gated: identity, status, the documents.
  assert.equal((await ctx.request('GET', '/auth/me', { token: s.token, headers: DESKTOP })).body.legal.termsRequired, true);
  assert.equal((await ctx.request('GET', '/legal/status', { token: s.token, headers: DESKTOP })).body.termsRequired, true);
  assert.equal((await ctx.request('GET', '/legal/policies/terms', { token: s.token })).status, 200);

  // A refreshed (existing) session is still gated: the token is not the record.
  const refreshed = await ctx.request('POST', '/auth/refresh', { body: { refreshToken: s.refreshToken }, headers: DESKTOP });
  assert.equal(refreshed.status, 200);
  assert.equal(refreshed.body.user.legal.termsRequired, true);
});

test('the Android and iOS apps are never asked: mobile sessions are not gated and legal.termsRequired is false', async () => {
  const m = await mobileStudent();
  assert.equal(m.user.legal.termsRequired, false);
  assert.equal(m.user.legal.termsVersion, 1, 'the documents are still versioned for display');
  const headers = MOBILE;
  assert.equal((await ctx.request('GET', '/dashboard', { token: m.token, headers })).status, 200);
  assert.equal((await ctx.request('GET', '/auth/me', { token: m.token, headers })).body.legal.termsRequired, false);
  assert.equal((await ctx.request('GET', '/legal/status', { token: m.token, headers })).body.termsRequired, false);
  const refreshed = await ctx.request('POST', '/auth/refresh', { body: { refreshToken: m.refreshToken }, headers });
  assert.equal(refreshed.status, 200);
  assert.equal(refreshed.body.user.legal.termsRequired, false);
  assert.equal(await ctx.models.PolicyAcceptance.countDocuments({ user: m.u._id }), 0);

  for (const role of ['faculty', 'principal', 'hod']) {
    const u = await ctx.createUser({ role, department: role === 'hod' || role === 'faculty' ? 'CSE' : undefined });
    const s = await ctx.loginMobile(u);
    assert.notEqual((await ctx.request('GET', '/dashboard', { token: s.token, headers })).body?.code, 'TERMS_ACCEPTANCE_REQUIRED', role);
  }

  const socket = ioClient(ctx.base, { transports: ['websocket'], auth: { token: m.token }, reconnection: false, forceNew: true });
  try {
    await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject); });
    const emit = (ev, arg) => new Promise((resolve) => socket.emit(ev, arg, resolve));
    const id = '64b000000000000000000001';
    assert.notEqual((await emit('chat:join', id)).error, 'terms_required');
    assert.notEqual((await emit('transport:subscribe', 'all')).error, 'terms_required');
  } finally { socket.disconnect(); }
});

test('the web app is never asked: web sessions are not gated and legal.termsRequired is false', async () => {
  const w = await webStudent();
  assert.equal(w.user.legal.termsRequired, false);
  assert.equal(w.user.legal.termsVersion, 1, 'the documents are still versioned for display');
  assert.equal((await ctx.request('GET', '/dashboard', { token: w.token })).status, 200);
  assert.equal((await ctx.request('GET', '/auth/me', { token: w.token })).body.legal.termsRequired, false);
  assert.equal((await ctx.request('GET', '/legal/status', { token: w.token })).body.termsRequired, false);
  const socket = ioClient(ctx.base, { transports: ['websocket'], auth: { token: w.token }, reconnection: false, forceNew: true });
  try {
    await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject); });
    const res = await new Promise((resolve) => socket.emit('chat:join', '64b000000000000000000001', resolve));
    assert.notEqual(res.error, 'terms_required');
  } finally { socket.disconnect(); }
  assert.equal(await ctx.models.PolicyAcceptance.countDocuments({ user: w.u._id }), 0);
});

test('acceptance input is validated and requires a signed-in user', async () => {
  const s = await guard();
  assert.equal((await ctx.request('POST', '/legal/accept', { body: { policyId: 'terms', version: 1, agreed: true } })).status, 401);
  assert.equal((await accept(s, { policyId: 'terms', version: 1 })).status, 422, 'agreed is required');
  assert.equal((await accept(s, { policyId: 'terms', version: 1, agreed: 'true' })).status, 422, 'agreed must be literally true');
  assert.equal((await accept(s, { policyId: 'terms', version: 1, agreed: false })).status, 422);
  assert.equal((await accept(s, { policyId: 'privacy', version: 1, agreed: true })).status, 422);
  const stale = await accept(s, { policyId: 'terms', version: 7, agreed: true });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.code, 'POLICY_VERSION_CHANGED');
  assert.equal(stale.body.currentVersion, 1);
  assert.equal(await ctx.models.PolicyAcceptance.countDocuments({ user: s.u._id }), 0);
  assert.equal((await dashboard(s)).status, 403);
});

test('accepting unlocks the account, records the exact version server-side, and cannot target another user', async () => {
  const s = await guard();
  const other = await guard();
  const before = Date.now();
  const res = await accept(s, { policyId: 'terms', version: 1, agreed: true, user: String(other.u._id), userId: String(other.u._id), acceptedAt: '2000-01-01' });
  assert.equal(res.status, 200);
  assert.equal(res.body.termsRequired, false);
  assert.equal(res.body.termsAcceptedVersion, 1);

  assert.equal((await dashboard(s)).status, 200);
  assert.equal((await dashboard(other)).status, 403, 'the other user is still gated');
  assert.equal(await ctx.models.PolicyAcceptance.countDocuments({ user: other.u._id }), 0);

  const rec = await ctx.models.PolicyAcceptance.findOne({ user: s.u._id }).lean();
  const v1 = await ctx.models.PolicyVersion.findOne({ policyId: 'terms', version: 1 }).lean();
  assert.equal(rec.version, 1);
  assert.equal(String(rec.policyVersion), String(v1._id));
  assert.equal(rec.contentHash, v1.contentHash);
  assert.equal(rec.status, 'accepted');
  assert.equal(rec.method, 'checkbox');
  assert.match(rec.consentText, /read and agree/);
  assert.equal(rec.privacyVersionShown, 1);
  assert.equal(rec.client, 'gate_desktop');
  assert.ok(rec.acceptedAt.getTime() >= before - 1000, 'server time, not the client-sent date');
  for (const k of ['password', 'token', 'accessToken', 'refreshToken', 'ip']) assert.equal(rec[k], undefined, k);

  // The next sign-in does not ask again.
  const again = await loginGuard(s.u);
  assert.equal(again.user.legal.termsRequired, false);
});

test('accepting twice, or concurrently from two devices, keeps one record', async () => {
  const s = await guard();
  const s2 = { u: s.u, ...(await loginGuard(s.u)) };
  const results = await Promise.all([
    accept(s, { policyId: 'terms', version: 1, agreed: true }),
    accept(s2, { policyId: 'terms', version: 1, agreed: true }),
    accept(s, { policyId: 'terms', version: 1, agreed: true }),
  ]);
  assert.deepEqual(results.map((r) => r.status), [200, 200, 200]);
  assert.equal(await ctx.models.PolicyAcceptance.countDocuments({ user: s.u._id }), 1);
});

test('sign-out still works while acceptance is pending, and a temporary password comes first', async () => {
  const s = await guard();
  assert.equal((await ctx.request('POST', '/auth/logout', { headers: DESKTOP, body: { refreshToken: s.refreshToken } })).status, 200);

  const t = await guard({ mustChangePassword: true });
  assert.equal((await dashboard(t)).body.code, 'PASSWORD_CHANGE_REQUIRED');
});

// ── Versioning ─────────────────────────────────────────────────────

test('a material Terms update (requiresAcceptance) asks everyone again; a minor one does not', async () => {
  const s = await guard();
  assert.equal((await accept(s, { policyId: 'terms', version: 1, agreed: true })).status, 200);

  await publish(entry('terms', 1, 'terms-a.md'), entry('terms', 2, 'terms-b.md', { requiresAcceptance: true }));
  const me = await ctx.request('GET', '/auth/me', { token: s.token, headers: DESKTOP });
  assert.equal(me.body.legal.termsRequired, true);
  assert.equal(me.body.legal.termsVersion, 2);
  assert.equal(me.body.legal.termsAcceptedVersion, 1);
  assert.equal((await dashboard(s)).body.code, 'TERMS_ACCEPTANCE_REQUIRED');
  assert.equal((await accept(s, { policyId: 'terms', version: 1, agreed: true })).status, 409, 'the old version cannot be accepted any more');
  assert.equal((await accept(s, { policyId: 'terms', version: 2, agreed: true })).status, 200);
  assert.equal((await dashboard(s)).status, 200);

  // The v1 text the user accepted is still stored and served unchanged.
  assert.equal((await readTerms('/legal/policies/terms/versions/1')).body.content, TEXT['terms-a.md']);
  assert.equal(await ctx.models.PolicyAcceptance.countDocuments({ user: s.u._id }), 2);

  // v3: a correction that does not require renewed acceptance.
  await publish(entry('terms', 3, 'terms-c.md', { requiresAcceptance: false }));
  const after3 = await ctx.request('GET', '/auth/me', { token: s.token, headers: DESKTOP });
  assert.equal(after3.body.legal.termsVersion, 3);
  assert.equal(after3.body.legal.termsRequired, false, 'acceptance of v2 still satisfies v3');
  assert.equal((await dashboard(s)).status, 200);
  assert.equal((await readTerms('/legal/policies/terms')).body.version, 3);
});

test('a Privacy Policy update is independent and never gates anyone', async () => {
  const s = await guard();
  await accept(s, { policyId: 'terms', version: 3, agreed: true });
  await publish(entry('privacy', 2, 'privacy-b.md', { requiresAcceptance: true }));
  const me = await ctx.request('GET', '/auth/me', { token: s.token, headers: DESKTOP });
  assert.equal(me.body.legal.privacyVersion, 2);
  assert.equal(me.body.legal.termsVersion, 3);
  assert.equal(me.body.legal.termsRequired, false);
  assert.equal((await dashboard(s)).status, 200);
  assert.equal((await ctx.request('GET', '/legal/policies/privacy')).body.content, TEXT['privacy-b.md']);
});

test('drafts and future versions are never current, public or acceptable', async () => {
  const s = await guard();
  await accept(s, { policyId: 'terms', version: 3, agreed: true });
  await publish(
    entry('terms', 4, 'terms-draft.md', { status: 'draft', requiresAcceptance: true }),
    entry('terms', 5, 'terms-b.md', { effectiveAt: '2099-01-01T00:00:00.000Z', requiresAcceptance: true })
  );
  assert.equal((await readTerms('/legal/policies/terms')).body.version, 3);
  assert.equal((await readTerms('/legal/policies/terms/versions/4')).status, 404);
  assert.equal((await readTerms('/legal/policies/terms/versions/5')).status, 404);
  assert.equal((await dashboard(s)).status, 200, 'an unpublished requirement gates nobody');
  assert.equal((await accept(s, { policyId: 'terms', version: 4, agreed: true })).status, 409);

  // Publishing the draft later makes it current (and, here, required).
  await publish(entry('terms', 4, 'terms-draft.md', { requiresAcceptance: true }));
  assert.equal((await readTerms('/legal/policies/terms')).body.version, 4);
  assert.equal((await dashboard(s)).body.code, 'TERMS_ACCEPTANCE_REQUIRED');
});

test('published text is immutable: a changed file is refused (production) or ignored (development)', async () => {
  const changed = async (file) => (file === 'terms-a.md' ? '# Terms A — silently edited' : TEXT[file]);
  await assert.rejects(
    legal.syncPolicyVersions({ registry: [entry('terms', 1, 'terms-a.md')], readContent: changed, isProd: true }),
    /immutable/
  );
  const warnings = [];
  const r = await legal.syncPolicyVersions({ registry: [entry('terms', 1, 'terms-a.md')], readContent: changed, isProd: false, log: { warn: (m) => warnings.push(m) } });
  assert.deepEqual(r.mismatched, ['terms v1']);
  assert.equal(warnings.length, 1);
  assert.equal((await readTerms('/legal/policies/terms/versions/1')).body.content, TEXT['terms-a.md']);
});

test('two instances starting at once publish each version once and both start', async () => {
  const both = await Promise.all([
    publish(entry('terms', 6, 'terms-c.md', { requiresAcceptance: false, effectiveAt: '2099-01-01T00:00:00.000Z' })),
    publish(entry('terms', 6, 'terms-c.md', { requiresAcceptance: false, effectiveAt: '2099-01-01T00:00:00.000Z' })),
  ]);
  assert.equal(both.reduce((n, r) => n + r.inserted, 0), 1);
  assert.equal(await ctx.models.PolicyVersion.countDocuments({ policyId: 'terms', version: 6 }), 1);
});

test('stored versions and acceptance records cannot be altered or deleted through the models', async () => {
  const { PolicyVersion, PolicyAcceptance } = ctx.models;
  const v1 = await PolicyVersion.findOne({ policyId: 'terms', version: 1 });
  await PolicyVersion.updateOne({ _id: v1._id }, { $set: { content: 'tampered', requiresAcceptance: false } });
  await PolicyVersion.findOneAndUpdate({ _id: v1._id }, { $set: { content: 'tampered' } });
  assert.equal((await PolicyVersion.findById(v1._id).lean()).content, TEXT['terms-a.md']);
  v1.content = 'tampered';
  await assert.rejects(v1.save(), /cannot be modified/);
  await assert.rejects(PolicyVersion.deleteOne({ _id: v1._id }), /cannot be modified/);
  await assert.rejects(PolicyVersion.deleteMany({}), /cannot be modified/);
  await assert.rejects(PolicyVersion.updateMany({}, { $set: { status: 'draft' } }), /cannot be modified/);

  const rec = await PolicyAcceptance.findOne();
  const original = rec.toObject();
  await assert.rejects(PolicyAcceptance.updateOne({ _id: rec._id }, { $set: { version: 99 } }), /cannot be modified/);
  await assert.rejects(PolicyAcceptance.findOneAndUpdate({ _id: rec._id }, { $set: { user: rec._id } }), /cannot be modified/);
  await assert.rejects(PolicyAcceptance.deleteMany({}), /cannot be modified/);
  await assert.rejects(rec.deleteOne(), /cannot be modified/);
  rec.version = 99;
  await assert.rejects(rec.save(), /cannot be modified/);
  // A duplicate insert for the same user + version is refused by the unique index.
  await assert.rejects(
    PolicyAcceptance.create({ user: original.user, policyId: original.policyId, version: original.version, policyVersion: original.policyVersion, contentHash: original.contentHash, consentText: 'x', acceptedAt: new Date() }),
    (e) => e.code === 11000
  );
  assert.equal((await PolicyAcceptance.findById(original._id).lean()).version, original.version);
});

test('no API exposes acceptance history', async () => {
  const s = await guard();
  for (const path of ['/legal/acceptances', '/legal/history', '/legal/status/history', '/users/me/acceptances']) {
    const res = await ctx.request('GET', path, { token: s.token });
    assert.ok([403, 404].includes(res.status), `${path} → ${res.status}`);
  }
  const status = await ctx.request('GET', '/legal/status', { token: s.token, headers: DESKTOP });
  assert.deepEqual(Object.keys(status.body).sort(), ['privacyVersion', 'termsAcceptedVersion', 'termsRequired', 'termsVersion']);
});

// ── Role-specific editions of the Terms ─────────────────────────────

test('each role reads its own edition of the Terms; only chairman and AO see the developers', async () => {
  TEXT['terms-general.md'] = '# General terms';
  TEXT['terms-staff.md'] = '# Staff terms';
  TEXT['terms-management.md'] = '# Management terms\n\nMuni Sai Divith and Gautham';
  const reader = async (role) => {
    const u = await ctx.createUser({ role, department: 'CSE', employeeId: `ED-${role}-${Math.random().toString(36).slice(2, 6)}` });
    return (await ctx.loginMobile(u)).token;
  };
  const read = (token, path = '/legal/policies/terms') => ctx.request('GET', path, { token, headers: MOBILE });

  // Unpublished editions: staff and management fall back to the general Terms.
  await publish(entry('terms', 50, 'terms-general.md', { requiresAcceptance: false }), entry('terms_staff', 1, 'terms-staff.md', { status: 'draft' }));
  const early = await read(await reader('faculty'));
  assert.equal(early.body.content, TEXT['terms-general.md']);
  assert.equal(early.body.policyId, 'terms');

  await publish(entry('terms_staff', 1, 'terms-staff.md'), entry('terms_management', 1, 'terms-management.md'));
  const expect = {
    student: 'terms-general.md', admin: 'terms-general.md', security: 'terms-general.md', warden: 'terms-general.md',
    transport: 'terms-general.md', club_admin: 'terms-general.md', alumni: 'terms-general.md',
    dean: 'terms-staff.md', principal: 'terms-staff.md', faculty: 'terms-staff.md', hod: 'terms-staff.md', office: 'terms-staff.md', coe: 'terms-staff.md',
    chairman: 'terms-management.md', ao: 'terms-management.md',
  };
  for (const [role, file] of Object.entries(expect)) {
    const res = await read(await reader(role));
    assert.equal(res.status, 200, role);
    assert.equal(res.body.content, TEXT[file], role);
    assert.equal(res.body.policyId, 'terms', `${role}: internal edition ids are never exposed`);
    assert.equal(res.headers.get('cache-control'), 'private, no-store', role);
    if (file !== 'terms-management.md') assert.doesNotMatch(res.body.content, /Divith|Gautham/, role);
  }

  // Signed-out readers (and bad tokens) are refused: the Terms are never public.
  for (const token of [undefined, 'not-a-token']) {
    const anon = await read(token);
    assert.equal(anon.status, 401);
    assert.equal(anon.body.content, undefined);
  }
  const privacyAnon = await ctx.request('GET', '/legal/policies/privacy');
  assert.equal(privacyAnon.headers.get('cache-control'), 'public, max-age=300');
  assert.match(privacyAnon.headers.get('vary') || '', /Authorization/i);

  // Editions cannot be addressed directly, and versions resolve within the reader's edition.
  const chairman = await reader('chairman');
  for (const id of ['terms_staff', 'terms_management']) {
    assert.notEqual((await read(chairman, `/legal/policies/${id}`)).status, 200, id);
    assert.notEqual((await read(undefined, `/legal/policies/${id}/versions/1`)).status, 200, id);
  }
  assert.equal((await read(chairman, '/legal/policies/terms/versions/1')).body.content, TEXT['terms-management.md']);
  assert.notEqual((await read(undefined, '/legal/policies/terms/versions/1')).body?.content, TEXT['terms-management.md']);
  assert.equal((await read(await reader('student'), '/legal/policies/terms/versions/50')).body.content, TEXT['terms-general.md']);
  const list = await ctx.request('GET', '/legal/policies', { token: chairman, headers: MOBILE });
  assert.deepEqual(list.body.policies.map((p) => p.policyId).sort(), ['privacy', 'terms']);
});

test('the shipped Terms name the developers only in the chairman and AO edition', async () => {
  const fs = await import('node:fs/promises');
  const dir = new URL('../src/legal/content/', import.meta.url);
  for (const file of await fs.readdir(dir)) {
    const text = await fs.readFile(new URL(file, dir), 'utf8');
    if (file.startsWith('terms-management')) assert.match(text, /Muni Sai Divith/);
    else assert.doesNotMatch(text, /Divith|Gautham/i, file);
  }
});
