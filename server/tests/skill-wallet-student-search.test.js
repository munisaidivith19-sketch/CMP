import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

let ctx;
let leaderTok;

before(async () => {
  ctx = await startServer();
  const leader = await ctx.createUser({
    role: 'student',
    name: 'Leader One',
    rollNo: '1107250001',
    department: 'CSE',
    year: 2,
    semester: 3,
    section: 'A',
  });
  await ctx.createUser({
    role: 'student',
    name: 'Gautham P',
    rollNo: '1107250042',
    department: 'CSE',
    year: 2,
    semester: 3,
    section: 'A',
  });
  await ctx.createUser({
    role: 'club_admin',
    name: 'Lalit K',
    rollNo: '1107250099',
    department: 'ECE',
    year: 2,
    semester: 3,
    section: 'B',
  });
  await ctx.createUser({
    role: 'student',
    name: 'Other Batch',
    rollNo: '1107240010',
    department: 'CSE',
    year: 3,
    semester: 5,
    section: 'A',
  });
  await ctx.createUser({
    role: 'faculty',
    name: 'Prof 110725',
    employeeId: 'EMP-110725',
    department: 'CSE',
  });

  leaderTok = (await ctx.loginWeb(leader)).token;
});

after(async () => {
  await ctx.stop();
});

test('students/search matches rollNo prefix and name, excluding self and non-students', async () => {
  const byPrefix = await ctx.request('GET', '/skill-wallet/students/search?q=110725', { token: leaderTok });
  assert.equal(byPrefix.status, 200);
  assert.deepEqual(
    byPrefix.body.map((u) => u.rollNo),
    ['1107250042', '1107250099']
  );

  const byName = await ctx.request('GET', '/skill-wallet/students/search?q=Lalit', { token: leaderTok });
  assert.equal(byName.status, 200);
  assert.deepEqual(
    byName.body.map((u) => u.rollNo),
    ['1107250099']
  );

  const single = await ctx.request('GET', '/skill-wallet/students/search?q=1', { token: leaderTok });
  assert.equal(single.status, 200);
  assert.ok(single.body.length >= 2);

  const empty = await ctx.request('GET', '/skill-wallet/students/search?q=', { token: leaderTok });
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.body, []);
});
