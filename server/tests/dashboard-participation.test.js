import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

let ctx;
const tok = {};
const u = {};

const byCatMap = (rows = []) => Object.fromEntries(rows.map((r) => [r.category, r.registrations]));

before(async () => {
  ctx = await startServer();
  const mk = (o) => ctx.createUser(o);

  const users = {
    sCse2A: { role: 'student', department: 'CSE', year: 2, semester: 3, section: 'A', rollNo: 'DP-S1' },
    sCse2B: { role: 'student', department: 'CSE', year: 2, semester: 3, section: 'B', rollNo: 'DP-S2' },
    sCse1A: { role: 'student', department: 'CSE', year: 1, semester: 1, section: 'A', rollNo: 'DP-S3' },
    sEce2A: { role: 'club_admin', department: 'ECE', year: 2, semester: 3, section: 'A', rollNo: 'DP-S4' },
    inChargeCse2A: {
      role: 'faculty',
      department: 'CSE',
      section: 'A',
      inChargeYear: 2,
      inChargeSemester: 3,
      employeeId: 'DP-F1',
    },
    plainFaculty: { role: 'faculty', department: 'CSE', employeeId: 'DP-F2' },
    hodCse: { role: 'hod', department: 'CSE', employeeId: 'DP-H1' },
    hodFy: { role: 'hod', department: 'Science & Humanities', employeeId: 'DP-H2' },
    principal: { role: 'principal', employeeId: 'DP-P1' },
    chairman: { role: 'chairman', employeeId: 'DP-C1' },
    dean: { role: 'dean', employeeId: 'DP-D1' },
    ao: { role: 'ao', employeeId: 'DP-AO1' },
    admin: { role: 'admin', employeeId: 'DP-A1' },
  };

  for (const [k, o] of Object.entries(users)) {
    u[k] = await mk(o);
    tok[k] = (await ctx.loginWeb(u[k])).token;
  }

  const start = new Date(Date.now() + 86400000);
  const end = new Date(Date.now() + 2 * 86400000);
  const mkEvent = (title, category, registrations) =>
    ctx.models.Event.create({
      title,
      description: 'Test event',
      category,
      organizer: u.admin._id,
      startDate: start,
      endDate: end,
      venue: 'Auditorium',
      registeredCount: registrations.length,
      registrations,
    });

  // sCse2A: 1 workshop (registered), 1 hackathon (attended), 1 sports (waitlisted - excluded)
  await mkEvent('Workshop 1', 'workshop', [
    { user: u.sCse2A._id, status: 'registered' },
    { user: u.sCse2B._id, status: 'attended' },
  ]);
  await mkEvent('Hackathon 1', 'hackathon', [
    { user: u.sCse2A._id, status: 'attended' },
    { user: u.sCse1A._id, status: 'registered' },
    { user: u.plainFaculty._id, status: 'registered' }, // faculty should not be counted in student/campus views
  ]);
  await mkEvent('Sports Waitlist', 'sports', [
    { user: u.sCse2A._id, status: 'waitlisted' },
    { user: u.sEce2A._id, status: 'registered' },
  ]);
  await mkEvent('Seminar ECE', 'seminar', [
    { user: u.sEce2A._id, status: 'attended' },
  ]);
});

after(async () => {
  await ctx.stop();
});

const getDash = (who, qs = '') => ctx.request('GET', `/dashboard${qs}`, { token: tok[who] });

test('student and club_admin see only their own registered/attended participation', async () => {
  const r1 = await getDash('sCse2A');
  assert.equal(r1.status, 200);
  assert.deepEqual(byCatMap(r1.body.participationByCategory), { workshop: 1, hackathon: 1 });
  assert.equal(r1.body.participationScope.mode, 'personal');

  const r2 = await getDash('sEce2A');
  assert.equal(r2.status, 200);
  assert.deepEqual(byCatMap(r2.body.participationByCategory), { sports: 1, seminar: 1 });
  assert.equal(r2.body.participationScope.mode, 'personal');
});

test('class in-charge sees their class students only; plain faculty sees personal only', async () => {
  const cic = await getDash('inChargeCse2A');
  assert.equal(cic.status, 200);
  assert.deepEqual(byCatMap(cic.body.participationByCategory), { workshop: 1, hackathon: 1 });
  assert.equal(cic.body.participationScope.mode, 'class');

  const fac = await getDash('plainFaculty');
  assert.equal(fac.status, 200);
  assert.deepEqual(byCatMap(fac.body.participationByCategory), { hackathon: 1 });
  assert.equal(fac.body.participationScope.mode, 'personal');
});

test('HOD sees only their scoped students and cannot override department via query', async () => {
  const cse = await getDash('hodCse', '?department=ECE');
  assert.equal(cse.status, 200);
  // CSE years 2-4: sCse2A (workshop: 1, hackathon: 1) + sCse2B (workshop: 1) -> workshop: 2, hackathon: 1
  assert.deepEqual(byCatMap(cse.body.participationByCategory), { workshop: 2, hackathon: 1 });
  assert.equal(cse.body.participationScope.mode, 'hod');

  const fy = await getDash('hodFy');
  assert.equal(fy.status, 200);
  // 1st year across all branches: sCse1A (hackathon: 1)
  assert.deepEqual(byCatMap(fy.body.participationByCategory), { hackathon: 1 });
  assert.equal(fy.body.participationScope.mode, 'hod');
});

test('chairman, dean, ao, principal, admin see campus-wide participation and can filter by department', async () => {
  for (const role of ['chairman', 'dean', 'ao', 'principal', 'admin']) {
    const all = await getDash(role);
    assert.equal(all.status, 200);
    assert.deepEqual(byCatMap(all.body.participationByCategory), {
      workshop: 2,
      hackathon: 2,
      sports: 1,
      seminar: 1,
    });
    assert.equal(all.body.participationScope.canFilterDepartment, true);
  }

  const cse = await getDash('principal', '?department=CSE');
  assert.equal(cse.status, 200);
  assert.deepEqual(byCatMap(cse.body.participationByCategory), { workshop: 2, hackathon: 2 });

  const ece = await getDash('chairman', '?department=ECE');
  assert.equal(ece.status, 200);
  assert.deepEqual(byCatMap(ece.body.participationByCategory), { sports: 1, seminar: 1 });

  const fy = await getDash('dean', '?department=Science%20%26%20Humanities');
  assert.equal(fy.status, 200);
  assert.deepEqual(byCatMap(fy.body.participationByCategory), { hackathon: 1 });
});
