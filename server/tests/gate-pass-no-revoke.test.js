/**
 * Revoking a gate pass has been removed. There is no revoke endpoint for any
 * role, and an approved pass stays usable. Passes revoked before the removal
 * keep their "revoked" status and are still refused at the gate.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

const PARENT = '9876504321';
const DAY = 86400000;
let ctx;
const staff = {};
let student;

const approvedPass = async (code, extra = {}) => {
  const now = Date.now();
  return ctx.models.GatePass.create({
    student: student.u._id,
    regarding: 'outing',
    description: 'Going home for the weekend',
    parentPhone: PARENT,
    destination: { state: 'Tamil Nadu', district: 'Chennai', area: 'Tambaram' },
    department: 'CSE',
    section: 'A',
    fromDate: new Date(now - DAY),
    toDate: new Date(now + DAY),
    status: 'approved',
    principalReview: { by: staff.principal.u._id, at: new Date(), action: 'approved' },
    verificationCode: code,
    ...extra,
  });
};
const revoke = (who, id) => ctx.request('PATCH', `/gate-pass/${id}/revoke`, { token: who.token, body: { reason: 'Campus lockdown' } });

before(async () => {
  ctx = await startServer();
  const make = async (role, extra = {}) => {
    const u = await ctx.createUser({ role, name: `${role} user`, employeeId: `E-${role}`, ...extra });
    return { u, ...(await ctx.loginWeb(u)) };
  };
  staff.principal = await make('principal');
  staff.admin = await make('admin');
  staff.security = await make('security');
  student = await make('student', { name: 'No Revoke Student', rollNo: 'NR01', department: 'CSE', section: 'A', year: 3, parentPhone: PARENT });
});

after(async () => ctx?.stop());

test('there is no revoke endpoint: an approved pass stays approved and can be used at the gate', async () => {
  const pass = await approvedPass('NR2A');
  for (const who of ['principal', 'admin']) {
    assert.equal((await revoke(staff[who], pass._id)).status, 404, `${who} cannot revoke`);
  }
  assert.equal((await ctx.models.GatePass.findById(pass._id)).status, 'approved');

  const out = await ctx.request('PATCH', `/gate-pass/${pass._id}/out`, { token: staff.security.token, body: { code: 'NR2A' } });
  assert.equal(out.status, 200, JSON.stringify(out.body));
  assert.equal(out.body.status, 'active');
});

test('a pass revoked before the removal is still shown as revoked and refused at the gate', async () => {
  const pass = await approvedPass('NR3B');
  await ctx.models.GatePass.updateOne(
    { _id: pass._id },
    { $set: { status: 'revoked', revokedBy: staff.principal.u._id, revokedAt: new Date(), revokeReason: 'Old revoke' }, $unset: { verificationCode: 1 } }
  );
  const got = await ctx.request('GET', `/gate-pass/${pass._id}`, { token: student.token });
  assert.equal(got.body.status, 'revoked');
  assert.equal(got.body.revokeReason, 'Old revoke');
  assert.equal((await ctx.request('POST', '/gate-pass/verify', { token: staff.security.token, body: { code: 'NR3B' } })).status, 404);
  assert.notEqual((await ctx.request('PATCH', `/gate-pass/${pass._id}/out`, { token: staff.security.token, body: { code: 'NR3B' } })).status, 200);
});
