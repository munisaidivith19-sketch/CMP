import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

/**
 * Documents uploaded with ?kind=document (gate-pass, OD/leave and grievance
 * documents) never open for whoever happens to hold a link: they live in
 * private storage and download only through a short-lived link that the API
 * signed for a viewer it had already authorized.
 */
process.env.CLOUDINARY_CLOUD_NAME = '';
process.env.CLOUDINARY_API_KEY = '';
process.env.CLOUDINARY_API_SECRET = '';
// Keep the bytes in the throw-away test database, not on this machine's disk.
process.env.SKILL_WALLET_PRIVATE_STORAGE = 'db';
const { startServer } = await import('./helpers.js');
const { addDays, dayKey, today } = await import('../src/utils/dates.js');
const { signToken } = await import('../src/services/privateDocuments.js');
const { UPLOAD_ROOT } = await import('../src/utils/storage.js');
const fs = await import('node:fs/promises');
const path = await import('node:path');

let ctx;
const u = {};
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
const MOBILE = { 'x-client-platform': 'mobile', 'x-device-name': 'Pixel 8', 'user-agent': 'okhttp/4.12.0' };
const call = (who, method, url, body) => ctx.request(method, url, { token: who.token, body, headers: MOBILE });
const SIGNED = /^\/uploads\/private\/[0-9a-f-]{36}\.(pdf|png)\?t=\d+\.[0-9a-f]{24}\.[\w-]{43}$/;
const bare = (url) => url.split('?')[0];
const nameOf = (url) => bare(url).split('/').pop();

async function upload(who, kind, bytes = PDF, filename = 'medical.pdf', type = 'application/pdf') {
  const form = new FormData();
  form.append('file', new Blob([bytes], { type }), filename);
  const res = await fetch(`${ctx.base}/api/uploads?kind=${kind}`, { method: 'POST', headers: { authorization: `Bearer ${who.token}`, ...MOBILE }, body: form });
  return { status: res.status, body: await res.json() };
}

/** A plain browser-style GET of a file link: no Bearer token, no cookie. */
const open = (url) => fetch(`${ctx.base}${url}`);

const odBody = (doc) => {
  const day = dayKey(addDays(today(), 3));
  return {
    requestType: 'leave',
    category: 'Medical / Sick Leave',
    fromDate: day,
    toDate: day,
    description: 'Fever, doctor advised two days of rest.',
    document: { url: doc.url, name: doc.name, mimeType: doc.mimeType },
  };
};

before(async () => {
  ctx = await startServer();
  const make = async (role, extra = {}) => {
    const user = await ctx.createUser({ role, name: `${role} pd`, ...extra });
    return { u: user, ...(await ctx.loginMobile(user)) };
  };
  u.faculty = await make('faculty', { department: 'CSE', section: 'A', inChargeYear: 3, inChargeSemester: 5, employeeId: 'PD-F' });
  u.student = await make('student', { department: 'CSE', section: 'A', year: 3, semester: 5, rollNo: 'PD001', parentPhone: '9000000011' });
  u.other = await make('student', { department: 'CSE', section: 'A', year: 3, semester: 5, rollNo: 'PD002', parentPhone: '9000000012' });
});

after(async () => {
  if (ctx) await ctx.stop();
});

test('a document upload is private: the bare path and the old public path open nothing', async () => {
  const up = await upload(u.student, 'document');
  assert.equal(up.status, 201, JSON.stringify(up.body));
  assert.match(up.body.url, SIGNED);

  // The uploader's own signed link works, with no login and no caching.
  const ok = await open(up.body.url);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('cache-control'), 'private, no-store');
  assert.equal(ok.headers.get('referrer-policy'), 'no-referrer');
  assert.deepEqual(Buffer.from(await ok.arrayBuffer()), PDF);

  // Without the token, or at the old public location, it does not exist.
  assert.equal((await open(bare(up.body.url))).status, 404);
  assert.equal((await open(`/uploads/${nameOf(up.body.url)}`)).status, 404);
  // Nothing about it reached the public stores.
  assert.equal(await ctx.models.StoredFile.countDocuments({}), 0);
});

test('a tampered or expired link is refused', async () => {
  const up = await upload(u.student, 'document');
  const url = up.body.url;
  const [path, query] = url.split('?t=');
  const [exp, viewer, sig] = query.split('.');

  // Another file name with this token, a longer expiry, someone else as viewer, a changed signature.
  const otherName = path.replace(/[0-9a-f](?=[0-9a-f-]*\.pdf$)/, (c) => (c === '0' ? '1' : '0'));
  assert.equal((await open(`${otherName}?t=${query}`)).status, 404);
  assert.equal((await open(`${path}?t=${Number(exp) + 3600}.${viewer}.${sig}`)).status, 404);
  assert.equal((await open(`${path}?t=${exp}.${String(u.other.u._id)}.${sig}`)).status, 404);
  assert.equal((await open(`${path}?t=${exp}.${viewer}.${sig.slice(0, -1)}${sig.endsWith('A') ? 'B' : 'A'}`)).status, 404);

  // A genuine token whose time is up.
  const stale = signToken(nameOf(url), u.student.u._id, Date.now() - 6 * 60 * 60 * 1000);
  const expired = await open(`${path}?t=${stale}`);
  assert.equal(expired.status, 410);
  assert.match(await expired.text(), /expired/);
});

test('OD/leave: stored bare, and each authorized viewer gets a link of their own', async () => {
  const up = await upload(u.student, 'document');
  const created = await call(u.student, 'POST', '/attendance/od-leave', odBody(up.body));
  assert.equal(created.status, 201, JSON.stringify(created.body));

  // The database holds the bare reference, never a token.
  const row = await ctx.models.ODLeaveRequest.findById(created.body._id).lean();
  assert.equal(row.document.url, bare(up.body.url));

  // The class in-charge reviewing it gets a link signed for them that opens.
  const queue = await call(u.faculty, 'GET', '/attendance/od-leave/reviews?limit=30&status=pending_faculty');
  assert.equal(queue.status, 200, JSON.stringify(queue.body));
  const seen = queue.body.requests.find((r) => r._id === created.body._id);
  assert.ok(seen, 'the request is in the in-charge queue');
  assert.match(seen.document.url, SIGNED);
  assert.ok(seen.document.url.includes(`.${String(u.faculty.u._id)}.`), 'signed for the faculty viewer');
  assert.equal((await open(seen.document.url)).status, 200);
});

test("another student cannot attach someone else's document, with or without a link", async () => {
  const up = await upload(u.student, 'document');
  // Bare reference (e.g. a leaked file name).
  const viaName = await call(u.other, 'POST', '/attendance/od-leave', odBody({ ...up.body, url: bare(up.body.url) }));
  assert.equal(viaName.status, 403);
  // The owner's own signed link, passed on.
  const viaLink = await call(u.other, 'POST', '/attendance/od-leave', odBody(up.body));
  assert.equal(viaLink.status, 403);
  // A malformed reference is rejected outright.
  const junk = await call(u.other, 'POST', '/attendance/od-leave', odBody({ ...up.body, url: '/uploads/private/../../etc/passwd' }));
  assert.equal(junk.status, 422);
  assert.equal(await ctx.models.ODLeaveRequest.countDocuments({ student: u.other.u._id }), 0);
});

test('searching for a leaked document path does not return a signed link', async () => {
  const up = await upload(u.student, 'document');
  const res = await call(u.other, 'GET', `/search?q=${encodeURIComponent(bare(up.body.url))}`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(JSON.stringify(res.body).includes('?t='), false, JSON.stringify(res.body));
  assert.equal('q' in res.body, false, 'the search text is not repeated back');
});

test('a document path written as ordinary text is never turned into a link', async () => {
  const up = await upload(u.student, 'document');
  // The leading space is trimmed by validation, after the body check ran.
  const post = await call(u.other, 'POST', '/discussions', { title: ` ${bare(up.body.url)}`, body: 'Has anybody seen this before?', category: 'general' });
  assert.equal(JSON.stringify(post.body).includes('?t='), false, JSON.stringify(post.body));
  const list = await call(u.other, 'GET', '/discussions');
  assert.equal(list.status, 200);
  assert.equal(JSON.stringify(list.body).includes('?t='), false, 'nor when it is read back');
});

test("padding a request body does not get someone else's document past the ownership check", async () => {
  const up = await upload(u.student, 'document');
  const doc = { ...up.body, url: bare(up.body.url) };
  const wide = await call(u.other, 'POST', '/attendance/od-leave', { pad: new Array(6000).fill(0), ...odBody(doc) });
  assert.equal(wide.status, 403, JSON.stringify(wide.body));
  assert.equal(await ctx.models.ODLeaveRequest.countDocuments({ student: u.other.u._id }), 0);
});

test('a deactivated viewer’s links stop working', async () => {
  const leaver = await ctx.createUser({ role: 'student', name: 'leaver pd', department: 'CSE', section: 'A', year: 3, semester: 5, rollNo: 'PD003', parentPhone: '9000000013' });
  const who = await ctx.loginMobile(leaver);
  const up = await upload(who, 'document');
  assert.equal((await open(up.body.url)).status, 200);
  await ctx.models.User.updateOne({ _id: leaver._id }, { $set: { isActive: false } });
  assert.equal((await open(up.body.url)).status, 404);
});

test('images (avatars, posters) stay public and cacheable', async () => {
  const img = await upload(u.student, 'image', PNG, 'poster.png', 'image/png');
  assert.equal(img.status, 201, JSON.stringify(img.body));
  assert.match(img.body.url, /^\/uploads\/[0-9a-f-]{36}\.png$/);
  const res = await open(img.body.url);
  assert.equal(res.status, 200);
  assert.notEqual(res.headers.get('cache-control'), 'private, no-store');
  await fs.rm(path.join(UPLOAD_ROOT, nameOf(img.body.url)), { force: true });
});
