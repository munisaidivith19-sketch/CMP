// Hard cases at the gate: many scanners on one QR, what a guard's screen is sent,
// accounts removed after approval, and counts that must agree with each other.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, PASSWORD } from './helpers.js';
import { generateGatePassSecurityCode, normalizeGateCode } from '../src/models/GatePass.js';

const DAY = 86400000;
const DESKTOP = { 'x-client-platform': 'gate-desktop', 'x-device-name': 'Gate PC', 'user-agent': 'JNNGateScanner/1.0.0' };
let ctx;
let security;
let admin;
let seq = 0;

const student = async (extra = {}) => {
  seq += 1;
  const u = await ctx.createUser({ name: `Hard Student ${seq}`, rollNo: `HS${seq}`, department: 'CSE', section: 'A', year: 3, phone: '9000000001', parentPhone: '9876504321', ...extra });
  return { u, ...(await ctx.loginWeb(u)) };
};
const today = () => new Date(new Date().toISOString().slice(0, 10));
async function passFor(s, extra = {}) {
  const code = generateGatePassSecurityCode();
  const pass = await ctx.models.GatePass.create({
    student: s.u._id,
    regarding: 'home',
    description: 'Going home',
    parentPhone: '9876504321',
    destination: { state: 'Tamil Nadu', district: 'Chennai', area: 'Adyar' },
    department: 'CSE',
    section: 'A',
    fromDate: today(),
    toDate: new Date(today().getTime() + DAY),
    status: 'approved',
    verificationCode: code,
    ...extra,
  });
  return { pass, code, qr: `CCGP:${code}` };
}
async function outside(s, extra = {}) {
  seq += 1;
  const token = `return-token-${seq}-`.padEnd(32, 'x');
  const made = await passFor(s, { status: 'active', verificationCode: undefined, actualExit: new Date(), returnToken: token, returnCredentialExpiresAt: new Date(Date.now() + 600000), ...extra });
  return { ...made, returnQr: `CCRT:${token}` };
}
const scan = (payload, gate = 'Main Gate') => {
  seq += 1;
  return ctx.request('POST', '/gate-scanner/scans', { token: security.desk, headers: { ...DESKTOP, 'x-gate-name': gate }, body: { scanId: `hard-scan-${seq}`, payload, source: 'hid' } });
};

before(async () => {
  ctx = await startServer();
  const make = async (role) => {
    const u = await ctx.createUser({ role, name: `${role} user`, employeeId: `HC-${role}` });
    return { u, ...(await ctx.loginWeb(u)) };
  };
  security = await make('security');
  admin = await make('admin');
  const desk = await ctx.request('POST', '/auth/login', { body: { email: security.u.email, password: PASSWORD }, headers: DESKTOP });
  security.desk = desk.body.accessToken;
});
after(async () => ctx?.stop());

test('twelve scanners on one QR at the same moment record it exactly once, exit and return', async () => {
  for (let round = 0; round < 5; round += 1) {
    const exit = await passFor(await student());
    const outs = await Promise.all(Array.from({ length: 12 }, (_, i) => scan(exit.qr, `Gate ${i}`)));
    assert.equal(outs.filter((r) => r.body.code === 'EXIT_RECORDED').length, 1);
    const back = await outside(await student());
    const ins = await Promise.all(Array.from({ length: 12 }, (_, i) => scan(back.returnQr, `Gate ${i}`)));
    assert.equal(ins.filter((r) => r.body.code === 'RETURN_RECORDED').length, 1);
    assert.ok([...outs, ...ins].every((r) => r.status === 200));
  }
});

test('Security never receives the student’s email or phone, nor the parent’s full number, on any gate action', async () => {
  const exit = await passFor(await student());
  const back = await outside(await student());
  const call = (method, path, body, token = security.token) => ctx.request(method, path, { token, body });
  const answers = {
    verify: await call('POST', '/gate-pass/verify', { code: exit.code }),
    out: await call('PATCH', `/gate-pass/${exit.pass._id}/out`, { code: exit.code }),
    returnVerify: await call('POST', '/gate-pass/return/verify', { code: back.returnQr }),
    in: await call('PATCH', `/gate-pass/${back.pass._id}/in`, { code: back.returnQr }),
  };
  for (const [name, r] of Object.entries(answers)) {
    assert.equal(r.status, 200, `${name}: ${JSON.stringify(r.body)}`);
    const raw = JSON.stringify(r.body);
    assert.doesNotMatch(raw, /9876504321|9000000001|@test\.edu/, name);
    const pass = r.body.pass || r.body;
    assert.match(pass.student.name, /^Hard Student/, `${name}: the guard can still recognise the student`);
    assert.match(pass.parentPhone, /4321$/, name);
  }
  const asAdmin = await passFor(await student());
  const full = await call('POST', '/gate-pass/verify', { code: asAdmin.code }, admin.token);
  assert.equal(full.body.pass.parentPhone, '9876504321', 'admins are unchanged');
});

test('a student whose account was deleted cannot leave on a pass approved earlier', async () => {
  const s = await student();
  const { pass, qr, code } = await passFor(s);
  await ctx.models.User.collection.updateOne({ _id: s.u._id }, { $set: { deletedAt: new Date(), isActive: false } });
  const r = await scan(qr);
  assert.equal(r.body.outcome, 'rejected');
  assert.match(r.body.message, /account/i);
  const web = await ctx.request('PATCH', `/gate-pass/${pass._id}/out`, { token: security.token, body: { code } });
  assert.equal(web.status, 422);
  assert.equal((await ctx.models.GatePass.findById(pass._id)).status, 'approved');
});

test('the Security cards, the lists behind them and the Gate Scanner dashboard agree', async () => {
  const gone = await student();
  await outside(gone);
  await ctx.models.User.updateOne({ _id: gone.u._id }, { $set: { isActive: false } });
  await outside(await student());

  const cards = (await ctx.request('GET', '/gate-pass/dashboard/security', { token: security.token })).body;
  const list = async (view) => (await ctx.request('GET', `/gate-pass/dashboard/security/students?view=${view}`, { token: security.token })).body.total;
  const desk = (await ctx.request('GET', '/gate-scanner/dashboard', { token: security.desk, headers: DESKTOP })).body.population;
  assert.equal(await list('out'), cards.outside);
  assert.equal(await list('in'), cards.inside);
  assert.equal(cards.outsideStudents.length, cards.outside);
  assert.deepEqual({ out: cards.outside, in: cards.inside }, { out: desk.outsideOnPass, in: desk.notOnActivePass });
});

test('a request’s dates are stored as campus days; malformed values get a plain message', async () => {
  const body = { regarding: 'home', description: 'Going home', destination: { state: 'Tamil Nadu', district: 'Chennai', area: 'Adyar' } };
  const ask = async (extra) => ctx.request('POST', '/gate-pass', { token: (await student()).token, body: { ...body, ...extra } });
  // 23:30 IST on 4 Jan is still 4 January on campus, so the exit opens at 00:00 that day.
  const timed = await ask({ fromDate: '2027-01-04T23:30:00+05:30', toDate: '2027-01-05T18:00:00Z' });
  assert.equal(timed.status, 201, JSON.stringify(timed.body));
  assert.equal(timed.body.fromDate, '2027-01-04T00:00:00.000Z');
  assert.equal(timed.body.toDate, '2027-01-05T00:00:00.000Z');

  for (const extra of [{ fromDate: '20270104', toDate: '20270105' }, { fromDate: '2027-01-04', toDate: '2027-01-05', description: { a: 1 } }, { fromDate: '2027-01-04', toDate: '2027-01-05', destination: { ...body.destination, state: { a: 1 } } }]) {
    const r = await ask(extra);
    assert.equal(r.status, 422, JSON.stringify(extra));
    assert.doesNotMatch(r.body.message, /Cast to/);
  }
});

test('gate codes: generated codes always survive normalising, as typed, spaced or scanned', () => {
  for (let i = 0; i < 2000; i += 1) {
    const code = generateGatePassSecurityCode();
    assert.equal(normalizeGateCode(`ccgp:${code.toLowerCase()}`, 'CCGP:'), code);
    assert.equal(normalizeGateCode(`${code.slice(0, 2)}-${code.slice(2)} `), code);
  }
});
