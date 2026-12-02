/**
 * 2. A day scholar's emergency pass completes at the exit (no return step), and
 *    one left "outside" from before is completed by the start-up clean-up.
 * 4. The approval notification never contains the exit code.
 * 5. Mass outpass: passes are created first, pending requests are cancelled only
 *    for students who got a pass, and every student left out is recorded with
 *    the reason and shown to the Principal, their HOD, their faculty and them.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';
import { completeDayScholarEmergencyPasses } from '../src/controllers/gatePassController.js';

const PARENT = '9876504321';
const DAY = 86400000;
let ctx;
const u = {};
let n = 0;

const login = async (fields) => {
  const user = await ctx.createUser(fields);
  return { u: user, ...(await ctx.loginWeb(user)) };
};
const student = (extra = {}) => {
  n += 1;
  return login({ role: 'student', name: `Student ${n}`, rollNo: `GF${String(n).padStart(3, '0')}`, department: 'CSE', section: 'A', year: 3, parentPhone: PARENT, stayType: 'hosteler', ...extra });
};
const codeOf = async (id) => (await ctx.models.GatePass.findById(id).select('+verificationCode').lean()).verificationCode;
const passOf = (id) => ctx.models.GatePass.findById(id).lean();
const minutes = (m) => new Date(Date.now() + m * 60000).toISOString();

const basePass = (s, extra = {}) => ({
  student: s.u._id,
  regarding: 'home',
  description: 'Going home for the weekend',
  parentPhone: PARENT,
  destination: { state: 'Tamil Nadu', district: 'Chennai', area: 'Tambaram' },
  department: s.u.department,
  section: s.u.section,
  fromDate: new Date(),
  toDate: new Date(Date.now() + DAY),
  ...extra,
});

before(async () => {
  ctx = await startServer();
  u.principal = await login({ role: 'principal', name: 'Principal', employeeId: 'GF-P' });
  u.ao = await login({ role: 'ao', name: 'AO', employeeId: 'GF-AO' });
  u.security = await login({ role: 'security', name: 'Guard', employeeId: 'GF-S' });
  u.hodCse = await login({ role: 'hod', name: 'HOD CSE', department: 'CSE', employeeId: 'GF-H1' });
  u.hodEce = await login({ role: 'hod', name: 'HOD ECE', department: 'ECE', employeeId: 'GF-H2' });
  u.facultyA = await login({ role: 'faculty', name: 'In-charge CSE 3A', department: 'CSE', section: 'A', inChargeYear: 3, inChargeSemester: 5, employeeId: 'GF-F1' });
  u.facultyB = await login({ role: 'faculty', name: 'In-charge CSE 3B', department: 'CSE', section: 'B', inChargeYear: 3, inChargeSemester: 5, employeeId: 'GF-F2' });
});

after(async () => ctx?.stop());

/* ── 2. Day scholar emergency pass ─────────────────────────────────── */

test('2. a day scholar emergency pass completes at the exit; a hosteller one still waits for the return', async () => {
  const ds = await student({ stayType: 'day_scholar' });
  const body = { authority: 'ao', reason: 'Family emergency at home', destination: 'Home', leaveAt: minutes(5), expectedReturnAt: minutes(300) };
  const created = await ctx.request('POST', '/gate-pass/emergency', { token: ds.token, body });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.endsAtExit, true);
  assert.equal((await ctx.request('PATCH', `/gate-pass/${created.body._id}/emergency-review`, { token: u.ao.token, body: { action: 'approve' } })).status, 200);

  const out = await ctx.request('PATCH', `/gate-pass/${created.body._id}/out`, { token: u.security.token, body: { code: await codeOf(created.body._id) } });
  assert.equal(out.status, 200, JSON.stringify(out.body));
  assert.equal(out.body.status, 'completed', 'no return step for a day scholar');
  // Not blocked: a new request is accepted straight away.
  assert.equal((await ctx.request('POST', '/gate-pass/emergency', { token: ds.token, body: { ...body, leaveAt: minutes(10) } })).status, 201);

  const hs = await student();
  const h = await ctx.request('POST', '/gate-pass/emergency', { token: hs.token, body });
  assert.equal(h.body.endsAtExit, false);
  await ctx.request('PATCH', `/gate-pass/${h.body._id}/emergency-review`, { token: u.ao.token, body: { action: 'approve' } });
  const hOut = await ctx.request('PATCH', `/gate-pass/${h.body._id}/out`, { token: u.security.token, body: { code: await codeOf(h.body._id) } });
  assert.equal(hOut.body.status, 'active', 'a hosteller still returns through the gate');
});

test('2. start-up clean-up completes a day scholar emergency pass left outside from before', async () => {
  const ds = await student({ stayType: 'day_scholar' });
  const stuck = await ctx.models.GatePass.create(
    basePass(ds, { passType: 'emergency', emergencyAuthority: 'ao', status: 'active', actualExit: new Date(Date.now() - 3 * DAY), returnCode: 'ZZ99' })
  );
  const hs = await student();
  const hosteller = await ctx.models.GatePass.create(basePass(hs, { passType: 'emergency', emergencyAuthority: 'ao', status: 'active', actualExit: new Date() }));

  assert.ok((await completeDayScholarEmergencyPasses()) >= 1);
  const done = await ctx.models.GatePass.findById(stuck._id).select('+returnCode').lean();
  assert.equal(done.status, 'completed');
  assert.equal(done.endsAtExit, true);
  assert.equal(done.actualReturn, undefined, 'no return time is invented');
  assert.equal(done.returnCode, undefined);
  assert.equal((await passOf(hosteller._id)).status, 'active', 'hostellers are untouched');
  assert.equal(await completeDayScholarEmergencyPasses(), 0, 'idempotent');
});

/* ── 4. No code in the approval notification ───────────────────────── */

test('4. the approval notification tells the student to open the app and never contains the code', async () => {
  const s = await student();
  const pass = await ctx.models.GatePass.create(basePass(s, { status: 'pending_principal' }));
  assert.equal((await ctx.request('PATCH', `/gate-pass/${pass._id}/principal-review`, { token: u.principal.token, body: { action: 'approve' } })).status, 200);
  const code = await codeOf(pass._id);
  const notes = await ctx.request('GET', '/notifications', { token: s.token });
  const note = notes.body.items.find((x) => x.title === 'Gate pass approved');
  assert.ok(note, 'student is told');
  assert.match(note.message, /open the app/i);
  assert.ok(!note.message.includes(code), 'the code is not in the notification');
});

/* ── 5. Mass outpass ───────────────────────────────────────────────── */

test('5. mass outpass: issues passes, keeps requests of students left out, and records every reason', async () => {
  // Start from a clean set of hostellers for this test.
  await ctx.models.User.updateMany({ role: 'student' }, { $set: { stayType: 'day_scholar' } });
  const ok = await student({ name: 'Gets A Pass', section: 'A' });
  const okPending = await student({ name: 'Had A Pending Request', section: 'A' });
  const pendingPass = await ctx.models.GatePass.create(basePass(okPending, { status: 'pending_hod' }));
  const noPhone = await student({ name: 'No Parent Phone', section: 'A', parentPhone: '' });
  const noPhonePending = await ctx.models.GatePass.create(basePass(noPhone, { status: 'pending_faculty', parentPhone: PARENT }));
  const outside = await student({ name: 'Already Outside', section: 'B' });
  await ctx.models.GatePass.create(basePass(outside, { status: 'active', actualExit: new Date() }));
  const approved = await student({ name: 'Already Approved', department: 'ECE', section: 'A' });
  await ctx.models.GatePass.create(basePass(approved, { status: 'approved', verificationCode: 'QW23' }));
  const firstYear = await student({ name: 'First Year No Phone', year: 1, section: 'A', parentPhone: '' });

  const res = await ctx.request('POST', '/gate-pass/mass-approve', {
    token: u.principal.token,
    body: { fromDate: new Date().toISOString(), toDate: new Date(Date.now() + 3 * DAY).toISOString(), regarding: 'home', description: 'Pongal holidays' },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.count, 2);
  assert.equal(res.body.failedCount, 0);
  const reasons = Object.fromEntries(res.body.notIssued.map((x) => [x.name, x.reason]));
  assert.deepEqual(reasons, {
    'No Parent Phone': 'no_parent_phone',
    'Already Outside': 'already_outside',
    'Already Approved': 'already_approved',
    'First Year No Phone': 'no_parent_phone',
  });
  const entry = res.body.notIssued.find((x) => x.name === 'No Parent Phone');
  assert.equal(entry.rollNo, noPhone.u.rollNo);
  assert.equal(entry.department, 'CSE');
  assert.match(entry.reasonText, /parent mobile/i);
  assert.match(res.body.message, /not issued/i);

  // Pending requests: cancelled for students who got a pass, kept for the ones who did not.
  assert.equal((await passOf(pendingPass._id)).status, 'cancelled');
  assert.equal((await passOf(noPhonePending._id)).status, 'pending_faculty', 'a student left out keeps their request');
  const okPass = await ctx.models.GatePass.findOne({ student: ok.u._id, status: 'approved' }).lean();
  assert.ok(okPass?.massOutpass, 'the pass records its mass outpass');
  assert.ok(okPass.exitDeadline, 'mass passes get the leave-by deadline too');

  // The student left out is told why.
  const notes = await ctx.request('GET', '/notifications', { token: noPhone.token });
  assert.ok(notes.body.items.some((x) => x.title === 'Mass outpass: no pass issued for you' && /parent mobile/i.test(x.message)));

  // Who sees which entries on the gate pass page.
  const names = async (who) => {
    const r = await ctx.request('GET', '/gate-pass/mass-outpass/not-issued', { token: who.token });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body.items.flatMap((i) => i.notIssued.map((x) => x.name)).sort();
  };
  assert.deepEqual(await names(u.principal), ['Already Approved', 'Already Outside', 'First Year No Phone', 'No Parent Phone']);
  assert.deepEqual(await names(u.hodCse), ['Already Outside', 'No Parent Phone'], 'CSE HOD: CSE, not 1st years');
  assert.deepEqual(await names(u.hodEce), ['Already Approved']);
  assert.deepEqual(await names(u.facultyA), ['No Parent Phone'], 'class in-charge 3A: their class only');
  assert.deepEqual(await names(u.facultyB), ['Already Outside']);
  assert.deepEqual(await names(noPhone), ['No Parent Phone'], 'a student sees only themselves');
  assert.deepEqual(await names(ok), [], 'a student who got a pass sees nothing');
  assert.deepEqual(await names(firstYear), ['First Year No Phone']);

  const own = await ctx.request('GET', '/gate-pass/mass-outpass/not-issued', { token: noPhone.token });
  assert.equal(own.body.items[0].issuedCount, undefined, 'students do not see the college totals');
  assert.equal((await ctx.request('GET', '/gate-pass/mass-outpass/not-issued', { token: u.security.token })).status, 403);
});

test('5. a pass that fails to save is reported as failed with the reason, and the student keeps their request', async () => {
  await ctx.models.User.updateMany({ role: 'student' }, { $set: { stayType: 'day_scholar' } });
  const good = await student({ name: 'Saved OK' });
  const bad = await student({ name: 'Save Fails' });
  const badPending = await ctx.models.GatePass.create(basePass(bad, { status: 'pending_hod' }));

  // Simulate a database write failure for one student's pass.
  const { GatePass } = ctx.models;
  const real = GatePass.insertMany.bind(GatePass);
  GatePass.insertMany = async (docs, opts) => {
    const keep = docs.filter((d) => String(d.student) !== String(bad.u._id));
    const failIndex = docs.findIndex((d) => String(d.student) === String(bad.u._id));
    await real(keep, opts);
    if (failIndex >= 0) {
      const err = new Error('write failed');
      err.writeErrors = [{ index: failIndex, code: 121, errmsg: 'Document failed validation on the server' }];
      throw err;
    }
  };
  let res;
  try {
    res = await ctx.request('POST', '/gate-pass/mass-approve', {
      token: u.principal.token,
      body: { fromDate: new Date().toISOString(), toDate: new Date(Date.now() + DAY).toISOString(), description: 'Short break' },
    });
  } finally {
    GatePass.insertMany = real;
  }
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.count, 1);
  assert.equal(res.body.failedCount, 1);
  const failed = res.body.notIssued.find((x) => x.name === 'Save Fails');
  assert.equal(failed.reason, 'create_failed');
  assert.match(failed.detail, /failed validation/);
  assert.match(res.body.message, /1 failed/);
  assert.ok(await GatePass.findOne({ student: good.u._id, status: 'approved' }), 'the others still get their pass');
  assert.equal((await passOf(badPending._id)).status, 'pending_hod', 'the failed student keeps their request');

  const own = await ctx.request('GET', '/gate-pass/mass-outpass/not-issued', { token: bad.token });
  const mine = own.body.items.flatMap((i) => i.notIssued).find((x) => x.name === 'Save Fails');
  assert.match(mine.reasonText, /server error/i);
  assert.equal(mine.detail, undefined, 'students do not see the technical detail');
});
