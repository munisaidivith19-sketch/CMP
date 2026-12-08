import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, nextEvent, noEvent, emitAck } from './helpers.js';
import { generateDeviceKey, encryptMessage, decryptMessage } from '../../client/src/services/e2eCrypto.js';
import { seal } from '../src/utils/cipher.js';
import crypto from 'node:crypto';
import { resetFcmForTests } from '../src/services/fcm.js';

let ctx, a, b, c, admin;
before(async () => {
  ctx = await startServer();
  const users = await Promise.all(['A', 'B', 'C', 'Admin'].map((name) => ctx.createUser({ name, department: 'CSE', section: 'A', ...(name === 'Admin' ? { role: 'admin' } : {}) })));
  [a, b, c, admin] = await Promise.all(users.map(async (user) => ({ user, ...(await ctx.loginWeb(user)) })));
  a.socket = await ctx.connect(a.token);
});
after(async () => { await ctx?.stop(); });
const request = (who, method, path, body) => ctx.request(method, `/chat${path}`, { token: who.token, body });
async function conversation(who = a, participants = [b], type = 'private') {
  const r = await request(who, 'POST', '/conversations', { type, name: 'Receipt test', participantIds: participants.map((p) => String(p.user._id)) });
  assert.ok([200, 201].includes(r.status), JSON.stringify(r.body));
  return r.body._id;
}
async function send(id, who = a, body = { body: 'Receipt test' }) {
  const r = await request(who, 'POST', `/conversations/${id}/messages`, body);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}
const delivered = (id, who, ids) => request(who, 'POST', `/conversations/${id}/delivered`, { messageIds: ids });
const read = (id, who, throughMessageId) => request(who, 'PATCH', `/conversations/${id}/read`, throughMessageId ? { throughMessageId } : {});
const lookup = (id, who, msg) => request(who, 'GET', `/conversations/${id}/messages/${msg}`);

test('persisted and broadcast is only sent; explicit receipt persists and notifies sender', async () => {
  const id = await conversation();
  const m = await send(id);
  assert.equal(m.receipt.state, 'sent');
  assert.equal((await lookup(id, b, m._id)).body.receipt.state, 'sent', 'history lookup does not acknowledge');
  const event = nextEvent(a.socket, 'chat:receipt', (e) => e.messageId === m._id);
  assert.equal((await delivered(id, b, [m._id, m._id])).status, 200);
  assert.equal((await event).receipt.state, 'delivered');
  const history = await request(a, 'GET', `/conversations/${id}/messages`);
  assert.equal(history.body.messages.find((x) => x._id === m._id).receipt.state, 'delivered');
  assert.equal(history.body.messages[0].receipts, undefined);
  assert.equal(history.body.messages[0].recipientIds, undefined);
});

test('concurrent devices and duplicates preserve first receipt timestamp', async () => {
  const id = await conversation();
  const m = await send(id);
  const second = { user: b.user, ...(await ctx.loginMobile(b.user)) };
  const responses = await Promise.all([delivered(id, b, [m._id]), delivered(id, second, [m._id])]);
  responses.forEach((r) => assert.equal(r.status, 200));
  const first = (await lookup(id, a, m._id)).body.receipt.deliveredAt;
  assert.ok(first);
  const silent = noEvent(a.socket, 'chat:receipt', 100);
  await delivered(id, b, [m._id]);
  assert.equal((await lookup(id, a, m._id)).body.receipt.deliveredAt, first);
  assert.ok(await silent);
});

test('read before delivery remains read and keeps its first timestamps', async () => {
  const id = await conversation();
  const m = await send(id);
  assert.equal((await read(id, b, m._id)).status, 200);
  const first = (await lookup(id, a, m._id)).body.receipt;
  assert.equal(first.state, 'read');
  assert.equal(first.deliveredAt, first.readAt);
  await Promise.all([delivered(id, b, [m._id]), read(id, b, m._id)]);
  assert.deepEqual((await lookup(id, a, m._id)).body.receipt, first);
});

test('outsiders, sender and mixed-conversation batches cannot change receipts', async () => {
  const id = await conversation();
  const other = await conversation(a, [c]);
  const m = await send(id);
  const wrong = await send(other);
  assert.equal((await delivered(id, c, [m._id])).status, 403);
  assert.equal((await delivered(id, a, [m._id])).status, 403);
  assert.equal((await delivered(id, b, [m._id, wrong._id])).status, 403);
  assert.equal((await lookup(id, a, m._id)).body.receipt.state, 'sent');
  assert.equal((await delivered(id, b, ['invalid'])).status, 422);
  assert.equal((await delivered(id, b, Array(101).fill(m._id))).status, 422);
  assert.equal((await lookup(id, c, m._id)).status, 403);
});

test('group snapshot survives adding/removing members, with no invented receipts', async () => {
  const id = await conversation(admin, [a, b], 'group');
  const m = await send(id, admin);
  await delivered(id, a, [m._id]);
  assert.equal((await lookup(id, admin, m._id)).body.receipt.state, 'sent');
  assert.equal((await request(admin, 'POST', `/conversations/${id}/members`, { userIds: [String(c.user._id)] })).status, 200);
  assert.equal((await delivered(id, c, [m._id])).status, 403);
  await delivered(id, b, [m._id]);
  assert.equal((await lookup(id, admin, m._id)).body.receipt.state, 'delivered');
  await read(id, a, m._id);
  await read(id, b, m._id);
  assert.equal((await lookup(id, admin, m._id)).body.receipt.state, 'read');
  const newer = await send(id, admin);
  await request(admin, 'DELETE', `/conversations/${id}/members/${b.user._id}`);
  assert.equal((await delivered(id, b, [newer._id])).status, 403);
  await delivered(id, a, [newer._id]);
  await delivered(id, c, [newer._id]);
  const incomplete = (await lookup(id, admin, newer._id)).body.receipt;
  assert.equal(incomplete.recipientCount, 3);
  assert.equal(incomplete.deliveredCount, 2);
  assert.equal(incomplete.state, 'sent');
});

test('bounded reads preserve newer unread messages and never send legacy all-read events', async () => {
  const id = await conversation();
  await read(id, b);
  const first = await send(id);
  const last = await send(id);
  const silent = noEvent(a.socket, 'chat:read', 150);
  assert.equal((await read(id, b, first._id)).status, 200);
  assert.ok(await silent);
  assert.equal((await lookup(id, a, first._id)).body.receipt.state, 'read');
  assert.equal((await lookup(id, a, last._id)).body.receipt.state, 'sent');
  assert.equal((await request(b, 'GET', `/conversations/${id}`)).body.unreadCount, 1);
  const [r, arriving] = await Promise.all([read(id, b, first._id), send(id)]);
  assert.equal(r.status, 200);
  assert.equal((await lookup(id, a, arriving._id)).body.receipt.state, 'sent');
  assert.equal((await request(b, 'GET', `/conversations/${id}`)).body.unreadCount, 2);
  const wrong = await conversation(a, [c]);
  const foreign = await send(wrong);
  assert.equal((await read(id, b, foreign._id)).status, 422);
});

test('legacy read proof has no fabricated date; legacy group target set stays unknown', async () => {
  const id = await conversation();
  const legacy = await ctx.models.Message.create({ conversation: id, sender: a.user._id, body: seal('old'), readBy: [a.user._id, b.user._id] });
  const r = await lookup(id, a, legacy._id);
  assert.equal(r.body.receipt.state, 'read');
  assert.equal(r.body.receipt.readAt, null);
  await delivered(id, b, [String(legacy._id)]);
  assert.equal((await lookup(id, a, legacy._id)).body.receipt.deliveredAt, null);
  const group = await conversation(admin, [a, b], 'group');
  const oldGroup = await ctx.models.Message.create({ conversation: group, sender: admin.user._id, body: seal('old group'), readBy: [admin.user._id, a.user._id] });
  const summary = (await lookup(group, admin, oldGroup._id)).body.receipt;
  assert.equal(summary.state, 'unknown');
  assert.equal(summary.recipientCount, null);
  assert.equal(summary.readCount, 1);
  const socket = await ctx.connect(admin.token);
  const changed = nextEvent(socket, 'chat:receipt', (event) => event.messageId === String(oldGroup._id));
  await read(group, b, String(oldGroup._id));
  const event = await changed;
  assert.equal(event.receipt.state, 'unknown');
  assert.ok(event.readBy.includes(String(b.user._id)), 'legacy read evidence is updated live without inventing targets');
});

test('old socket read remains compatible and a new socket can use a boundary', async () => {
  const id = await conversation();
  const socket = await ctx.connect(b.token);
  const first = await send(id);
  const second = await send(id);
  assert.equal((await emitAck(socket, 'chat:read', { conversationId: id, throughMessageId: first._id })).ok, true);
  assert.equal((await lookup(id, a, second._id)).body.receipt.state, 'sent');
  const legacyEvent = nextEvent(a.socket, 'chat:read');
  assert.equal((await emitAck(socket, 'chat:read', { conversationId: id })).ok, true);
  await legacyEvent;
  assert.equal((await lookup(id, a, second._id)).body.receipt.state, 'read');
});

test('exact encrypted lookup filters wraps; inactive keys can read history, revoked keys cannot', async () => {
  const id = await conversation();
  const devices = [];
  for (const who of [a, b]) {
    const pair = await generateDeviceKey();
    const registered = await request(who, 'POST', '/e2e/devices', { platform: 'web', publicKey: pair.publicKey });
    assert.equal(registered.status, 201);
    devices.push({ ...pair, deviceId: registered.body.deviceId });
  }
  const encrypted = await encryptMessage(id, 'Private preview', devices);
  const m = await send(id, a, { e2e: encrypted });
  await ctx.models.ChatDevice.updateOne({ deviceId: devices[1].deviceId }, { $set: { lastSeenAt: new Date('2020-01-01') } });
  const found = (await lookup(id, b, m._id)).body;
  assert.equal(found.e2e.keys.length, 1);
  assert.equal(await decryptMessage(id, found.e2e, devices[1]), 'Private preview');
  assert.equal(found.receipt.state, 'sent');
  assert.equal((await lookup(id, c, m._id)).status, 403);
  await request(b, 'DELETE', `/e2e/devices/${devices[1].deviceId}`);
  assert.equal((await lookup(id, b, m._id)).body.e2e.keys.length, 0);
});

test('equal-timestamp history pages use the ID tie breaker without losing messages', async () => {
  const id = await conversation();
  const createdAt = new Date('2024-01-01');
  const rows = await ctx.models.Message.create(Array.from({ length: 3 }, () => ({ conversation: id, sender: a.user._id, body: seal('tie'), createdAt })));
  rows.sort((x, y) => String(x._id).localeCompare(String(y._id)));
  const r = await request(a, 'GET', `/conversations/${id}/messages?before=${createdAt.toISOString()}&beforeId=${rows[2]._id}&limit=2`);
  assert.deepEqual(r.body.messages.map((m) => m._id), rows.slice(0, 2).map((m) => String(m._id)));
});

test('encrypted FCM push uses routing metadata and generic text; provider success is not delivery', async () => {
  const oldAccount = process.env.FCM_SERVICE_ACCOUNT;
  const realFetch = globalThis.fetch;
  const pushes = [];
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  process.env.FCM_SERVICE_ACCOUNT = JSON.stringify({ project_id: 'chat-test', client_email: 'chat@test.invalid', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) });
  resetFcmForTests();
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).startsWith('https://oauth2.googleapis.com/')) return Response.json({ access_token: 'fake', expires_in: 3600 });
    if (String(url).startsWith('https://fcm.googleapis.com/')) { pushes.push(JSON.parse(options.body).message.data); return Response.json({ name: 'accepted' }); }
    if (String(url).startsWith('https://exp.host/')) return Response.json({ data: [] });
    return realFetch(url, options);
  };
  try {
    const id = await conversation();
    const device = await generateDeviceKey();
    await request(b, 'POST', '/e2e/devices', { platform: 'android', publicKey: device.publicKey });
    const keys = (await request(a, 'GET', `/conversations/${id}/e2e-keys`)).body.devices;
    const session = await ctx.models.Session.findOne({ user: b.user._id, revokedAt: null });
    await ctx.models.DeviceToken.create({ user: b.user._id, session: session._id, token: 'test-chat-receipt-device' });
    const encrypted = await encryptMessage(id, 'Do not send this text to the push provider', keys);
    const message = await send(id, a, { e2e: encrypted });
    for (let attempt = 0; attempt < 50 && !pushes.length; attempt++) await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(pushes.length, 1);
    assert.deepEqual(pushes[0], {
      version: '1', type: 'chat', conversationId: id, messageId: message._id,
      recipientId: String(b.user._id),
      title: 'A', body: 'New message', link: `/chat/${id}`, category: 'chat',
    });
    assert.equal((await lookup(id, a, message._id)).body.receipt.state, 'sent');
  } finally {
    globalThis.fetch = realFetch;
    process.env.FCM_SERVICE_ACCOUNT = oldAccount || '{}';
    resetFcmForTests();
    await ctx.models.DeviceToken.deleteMany({ token: 'test-chat-receipt-device' });
  }
});

test('unread summary counts distinct unread conversations alongside total unread messages', async () => {
  const freshUser = await ctx.createUser({ name: 'UnreadReader', department: 'CSE', section: 'A' });
  const reader = { user: freshUser, ...(await ctx.loginWeb(freshUser)) };
  const unreadOf = async (who) => (await request(who, 'GET', '/unread')).body;
  const dm = await conversation(a, [reader], 'private');
  const dmMsgs = [];
  for (let i = 0; i < 5; i += 1) dmMsgs.push(await send(dm, a, { body: `dm-${i}` }));
  assert.deepEqual(await unreadOf(reader), { total: 5, conversations: 1 });

  const grp = await conversation(admin, [a, reader], 'group');
  const grpMsg1 = await send(grp, admin, { body: 'grp-admin' });
  await send(grp, a, { body: 'grp-a' });
  assert.deepEqual(await unreadOf(reader), { total: 7, conversations: 2 });

  // Partial read in both chats keeps each conversation counted until its last message is read.
  await read(dm, reader, dmMsgs[2]._id);
  await read(grp, reader, grpMsg1._id);
  assert.deepEqual(await unreadOf(reader), { total: 3, conversations: 2 });

  await read(dm, reader);
  assert.deepEqual(await unreadOf(reader), { total: 1, conversations: 1 });

  await read(grp, reader);
  assert.deepEqual(await unreadOf(reader), { total: 0, conversations: 0 });
});
