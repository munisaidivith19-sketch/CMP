import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

let ctx;
const tok = {};
const u = {};

before(async () => {
  ctx = await startServer();
  const mk = (o) => ctx.createUser(o);

  u.admin = await mk({ role: 'admin', name: 'JNN Admin', employeeId: 'ADM-1' });
  u.gautham = await mk({
    role: 'student',
    name: 'Gautham P',
    department: 'CSE',
    year: 3,
    semester: 5,
    section: 'A',
    rollNo: '23CS042',
  });
  u.gauthaman = await mk({
    role: 'student',
    name: 'Gauthaman R',
    department: 'ECE',
    year: 2,
    semester: 3,
    section: 'B',
    rollNo: '24EC019',
  });
  u.faculty = await mk({
    role: 'faculty',
    name: 'Dr. Kavitha',
    department: 'CSE',
    employeeId: 'EMP-909',
  });
  u.classmate = await mk({
    role: 'student',
    name: 'Arun K',
    department: 'CSE',
    year: 3,
    semester: 5,
    section: 'A',
    rollNo: '23CS001',
  });

  for (const k of ['admin', 'gautham', 'classmate']) {
    tok[k] = (await ctx.loginWeb(u[k])).token;
  }

  const club = await ctx.models.Club.create({
    name: 'Gautham Coding Club',
    slug: 'gautham-coding-club',
    description: 'Competitive programming and open source',
    category: 'technical',
    status: 'approved',
    createdBy: u.admin._id,
    members: [u.gautham._id],
  });

  await ctx.models.Event.create({
    title: 'Gautham Memorial Hackathon',
    description: 'Annual 24-hour coding hackathon',
    category: 'hackathon',
    club: club._id,
    organizer: u.admin._id,
    startDate: new Date(Date.now() + 86400000),
    endDate: new Date(Date.now() + 2 * 86400000),
    venue: 'Main Auditorium',
  });
});

after(async () => {
  await ctx.stop();
});

const search = (who, qs) => ctx.request('GET', `/search?${qs}`, { token: tok[who] });

test('admin search merges exact and partial matches across people, clubs, and events', async () => {
  const res = await search('admin', 'q=gautham');
  assert.equal(res.status, 200);
  const names = res.body.users.map((x) => x.name);
  assert.ok(names.includes('Gautham P'), 'exact word user should match');
  assert.ok(names.includes('Gauthaman R'), 'partial substring user should also match');
  assert.equal(res.body.clubs.length, 1);
  assert.equal(res.body.clubs[0].name, 'Gautham Coding Club');
  assert.equal(res.body.events.length, 1);
  assert.equal(res.body.events[0].title, 'Gautham Memorial Hackathon');
});

test('admin can search users by rollNo and employeeId', async () => {
  const byRoll = await search('admin', 'q=23CS042');
  assert.equal(byRoll.status, 200);
  assert.deepEqual(
    byRoll.body.users.map((x) => x.rollNo),
    ['23CS042']
  );

  const byEmp = await search('admin', 'q=EMP-909');
  assert.equal(byEmp.status, 200);
  assert.deepEqual(
    byEmp.body.users.map((x) => x.employeeId),
    ['EMP-909']
  );
});

test('type filter restricts results to the requested category', async () => {
  const onlyClubs = await search('admin', 'q=gautham&type=clubs');
  assert.equal(onlyClubs.status, 200);
  assert.equal(onlyClubs.body.clubs.length, 1);
  assert.equal(onlyClubs.body.users.length, 0);
  assert.equal(onlyClubs.body.events.length, 0);
});

test('student search respects people scope while returning matching clubs and events', async () => {
  const res = await search('classmate', 'q=gautham');
  assert.equal(res.status, 200);
  const names = res.body.users.map((x) => x.name);
  assert.ok(names.includes('Gautham P'), 'classmate in same section should be visible');
  assert.ok(!names.includes('Gauthaman R'), 'student in another department/year must not be visible');
  assert.equal(res.body.clubs.length, 1);
  assert.equal(res.body.events.length, 1);
});
