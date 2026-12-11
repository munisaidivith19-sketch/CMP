import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

let ctx;
const tok = {};
const u = {};

before(async () => {
  ctx = await startServer();
  const mk = (o) => ctx.createUser(o);

  u.hod = await mk({ role: 'hod', department: 'CSE', employeeId: 'EA-H1' });
  u.otherHod = await mk({ role: 'hod', department: 'ECE', employeeId: 'EA-H2' });
  u.principal = await mk({ role: 'principal', employeeId: 'EA-P1' });
  u.faculty = await mk({ role: 'faculty', department: 'CSE', employeeId: 'EA-F1' });
  u.s1 = await mk({ role: 'student', department: 'CSE', year: 3, semester: 5, section: 'A', rollNo: 'EA-S1' });
  u.s2 = await mk({ role: 'student', department: 'CSE', year: 3, semester: 5, section: 'A', rollNo: 'EA-S2' });
  u.s3 = await mk({ role: 'student', department: 'CSE', year: 3, semester: 5, section: 'A', rollNo: 'EA-S3' });

  for (const k of Object.keys(u)) {
    tok[k] = (await ctx.loginWeb(u[k])).token;
  }
});

after(async () => {
  await ctx.stop();
});

test('requireApproval event puts students in pending, enforces capacity on approval, and supports reject', async () => {
  const start = new Date(Date.now() + 86400000).toISOString();
  const end = new Date(Date.now() + 2 * 86400000).toISOString();

  const created = await ctx.request('POST', '/events', {
    token: tok.hod,
    body: {
      title: 'Shortlisted Hackathon',
      description: 'Organizer shortlists participants before confirming seats.',
      category: 'hackathon',
      venue: 'Seminar Hall',
      startDate: start,
      endDate: end,
      capacity: 1,
      requireApproval: true,
      facultyCoordinators: [u.faculty._id],
    },
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.requireApproval, true);
  const eventId = created.body._id;

  // s1, s2, s3 register -> all enter pending without consuming seat
  for (const who of ['s1', 's2', 's3']) {
    const reg = await ctx.request('POST', `/events/${eventId}/register`, { token: tok[who] });
    assert.equal(reg.status, 200);
    assert.equal(reg.body.status, 'pending');
  }

  const evAfterReg = await ctx.request('GET', `/events/${eventId}`, { token: tok.hod });
  assert.equal(evAfterReg.body.registeredCount, 0);

  // Non-creator HOD or faculty cannot approve
  const forbiddenHod = await ctx.request('PATCH', `/events/${eventId}/participants/${u.s1._id}/decision`, {
    token: tok.otherHod,
    body: { decision: 'approve' },
  });
  assert.equal(forbiddenHod.status, 403);

  const forbiddenFac = await ctx.request('PATCH', `/events/${eventId}/participants/${u.s1._id}/decision`, {
    token: tok.faculty,
    body: { decision: 'approve' },
  });
  assert.equal(forbiddenFac.status, 403);

  // Creator HOD approves s1 -> registeredCount becomes 1
  const approve1 = await ctx.request('PATCH', `/events/${eventId}/participants/${u.s1._id}/decision`, {
    token: tok.hod,
    body: { decision: 'approve' },
  });
  assert.equal(approve1.status, 200);
  assert.equal(approve1.body.status, 'registered');

  // Approving s2 fails with 409 because capacity is 1
  const approve2 = await ctx.request('PATCH', `/events/${eventId}/participants/${u.s2._id}/decision`, {
    token: tok.principal,
    body: { decision: 'approve' },
  });
  assert.equal(approve2.status, 409);

  // Reject s2 -> status becomes rejected; cannot mark attendance or cancel
  const reject2 = await ctx.request('PATCH', `/events/${eventId}/participants/${u.s2._id}/decision`, {
    token: tok.hod,
    body: { decision: 'reject' },
  });
  assert.equal(reject2.status, 200);
  assert.equal(reject2.body.status, 'rejected');

  const markPending = await ctx.request('PATCH', `/events/${eventId}/attendance/${u.s3._id}`, {
    token: tok.faculty,
    body: { attended: true },
  });
  assert.equal(markPending.status, 400);

  const markRejected = await ctx.request('PATCH', `/events/${eventId}/attendance/${u.s2._id}`, {
    token: tok.faculty,
    body: { attended: true },
  });
  assert.equal(markRejected.status, 400);

  // s3 can withdraw their own pending request
  const cancel3 = await ctx.request('DELETE', `/events/${eventId}/register`, { token: tok.s3 });
  assert.equal(cancel3.status, 200);
});
