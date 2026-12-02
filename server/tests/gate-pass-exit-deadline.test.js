/**
 * After approval the student must leave campus within 48 hours (or within 48
 * hours of the exit opening, when the departure is later). An unused pass then
 * expires: the gate refuses it, the student is told and may request again.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';
import { EXIT_WINDOW_MS, exitDeadlineFor, exitOpensAt, expireGatePasses } from '../src/controllers/gatePassController.js';

const PARENT = '9876504321';
const HOUR = 3600000;
const DAY = 24 * HOUR;
let ctx;
const staff = {};
let n = 0;

const makeStudent = async () => {
  n += 1;
  const u = await ctx.createUser({ role: 'student', name: `Deadline Student ${n}`, rollNo: `DL${n}`, department: 'CSE', section: 'A', year: 3, parentPhone: PARENT });
  return { u, ...(await ctx.loginWeb(u)) };
};

/** A request waiting on the principal, departing `fromOffset` from now. */
const waitingPass = (student, fromOffset = 0) =>
  ctx.models.GatePass.create({
    student: student.u._id,
    regarding: 'home',
    description: 'Going home for the weekend',
    parentPhone: PARENT,
    destination: { state: 'Tamil Nadu', district: 'Chennai', area: 'Tambaram' },
    department: 'CSE',
    section: 'A',
    fromDate: new Date(Date.now() + fromOffset),
    toDate: new Date(Date.now() + fromOffset + 2 * DAY),
    status: 'pending_principal',
  });

const approve = (id) => ctx.request('PATCH', `/gate-pass/${id}/principal-review`, { token: staff.principal.token, body: { action: 'approve' } });
const codeOf = async (id) => (await ctx.models.GatePass.findById(id).select('+verificationCode').lean()).verificationCode;

before(async () => {
  ctx = await startServer();
  const make = async (role) => {
    const u = await ctx.createUser({ role, name: `${role} user`, employeeId: `E-${role}` });
    return { u, ...(await ctx.loginWeb(u)) };
  };
  staff.principal = await make('principal');
  staff.security = await make('security');
});

after(async () => ctx?.stop());

test('approval sets a leave-by deadline 48 hours later, and the student sees it with their code', async () => {
  const s = await makeStudent();
  const pass = await waitingPass(s);
  const before = Date.now();
  const res = await approve(pass._id);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const deadline = new Date(res.body.exitDeadline).getTime();
  assert.ok(deadline >= before + EXIT_WINDOW_MS && deadline <= Date.now() + EXIT_WINDOW_MS, 'about 48 hours after approval');

  const qr = await ctx.request('GET', `/gate-pass/${pass._id}/qr`, { token: s.token });
  assert.equal(qr.status, 200);
  assert.equal(new Date(qr.body.exitDeadline).getTime(), deadline);
});

test('a pass approved early for a later departure gets 48 hours from when the exit opens', async () => {
  const s = await makeStudent();
  const pass = await waitingPass(s, 7 * DAY);
  const res = await approve(pass._id);
  assert.equal(res.status, 200);
  const opens = exitOpensAt(await ctx.models.GatePass.findById(pass._id).lean());
  assert.equal(new Date(res.body.exitDeadline).getTime(), opens.getTime() + EXIT_WINDOW_MS);
  // Pure helper: the later of approval and opening.
  const approvedAt = new Date();
  assert.equal(exitDeadlineFor({ fromDate: new Date(approvedAt.getTime() - 3 * DAY) }, approvedAt).getTime(), approvedAt.getTime() + EXIT_WINDOW_MS);
});

test('used within 48 hours: the exit is recorded as usual', async () => {
  const s = await makeStudent();
  const pass = await waitingPass(s);
  await approve(pass._id);
  const out = await ctx.request('PATCH', `/gate-pass/${pass._id}/out`, { token: staff.security.token, body: { code: await codeOf(pass._id) } });
  assert.equal(out.status, 200, JSON.stringify(out.body));
  assert.equal(out.body.status, 'active');
});

test('not used within 48 hours: the gate refuses it, it expires, the student is told and may request again', async () => {
  const s = await makeStudent();
  const pass = await waitingPass(s);
  await approve(pass._id);
  const code = await codeOf(pass._id);
  await ctx.models.GatePass.updateOne({ _id: pass._id }, { $set: { exitDeadline: new Date(Date.now() - 1000) } });

  // The exit commit refuses it even before the sweep runs.
  const out = await ctx.request('PATCH', `/gate-pass/${pass._id}/out`, { token: staff.security.token, body: { code } });
  assert.equal(out.status, 422);
  assert.match(out.body.message, /exit window has closed/i);

  assert.equal(await expireGatePasses(), 1);
  assert.equal((await ctx.models.GatePass.findById(pass._id)).status, 'expired');
  assert.equal(await expireGatePasses(), 0, 'expires once');

  const verify = await ctx.request('POST', '/gate-pass/verify', { token: staff.security.token, body: { code } });
  assert.equal(verify.body.valid, false);
  assert.match(verify.body.problems[0], /expired/i);

  const notes = await ctx.request('GET', '/notifications', { token: s.token });
  assert.ok(notes.body.items.some((x) => x.title === 'Gate pass expired'), 'student is told');

  const again = await ctx.request('POST', '/gate-pass', {
    token: s.token,
    body: { regarding: 'home', description: 'Going home again', fromDate: new Date().toISOString(), toDate: new Date(Date.now() + DAY).toISOString(), destination: { state: 'Tamil Nadu', district: 'Chennai', area: 'Tambaram' } },
  });
  assert.equal(again.status, 201, 'an expired pass does not block a new request');
});

test('passes approved before the rule (no deadline) and pending requests never expire', async () => {
  const s = await makeStudent();
  const old = await waitingPass(s);
  await ctx.models.GatePass.updateOne({ _id: old._id }, { $set: { status: 'approved', fromDate: new Date(Date.now() - 30 * DAY) } });
  const s2 = await makeStudent();
  const pending = await waitingPass(s2, -30 * DAY);
  assert.equal(await expireGatePasses(), 0);
  assert.equal((await ctx.models.GatePass.findById(old._id)).status, 'approved');
  assert.equal((await ctx.models.GatePass.findById(pending._id)).status, 'pending_principal');
});
