import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chatDestination, chatSession, unreadConversations, receivedMessage, canReadThread, savedPreview } from '../src/utils/chatSession.js';
import { generateDeviceKey, encryptMessage, decryptMessage } from '../src/services/e2eCrypto.js';
import { createDeliveryQueue } from '../src/utils/chatReceipts.js';

const room = '6650a1b2c3d4e5f601234567';
test('authoritative navigation count is independent of row counts, search, groups and duplicate events', () => {
  const rows = [{ unreadCount: 5 }, { unreadCount: 2 }];
  assert.equal(unreadConversations({ total: 5, conversations: 1 }), 1);
  assert.equal(rows[0].unreadCount, 5);
  for (let duplicate = 0; duplicate < 3; duplicate++) assert.equal(unreadConversations({ total: 7, conversations: 2 }), 2);
  assert.equal(unreadConversations({ total: 3, conversations: 2 }), 2); // partial read
  assert.equal(unreadConversations({ total: 2, conversations: 1 }), 1); // another device read
  assert.equal(unreadConversations({ total: 0, conversations: 0 }), 0);
  assert.equal(unreadConversations({ total: 5 }), 0); // never use messages as conversations
});

test('delivery accepts an encrypted record but not a push containing only IDs', () => {
  assert.equal(receivedMessage({ _id: 'm', sender: 'other', createdAt: 'today', e2e: {} }, 'me'), true);
  for (const m of [{ _id: 'm' }, { messageId: 'm', conversationId: room }, { _id: 'm', sender: 'me', createdAt: 'today' }]) assert.equal(receivedMessage(m, 'me'), false);
  const visible = { visible: true, focused: true, active: true, atBottom: true, searching: false, readable: true };
  assert.equal(canReadThread(visible), true);
  for (const field of ['visible', 'focused', 'active', 'atBottom', 'readable']) assert.equal(canReadThread({ ...visible, [field]: false }), false);
});

test('preview decryption reuses a structured-cloned saved key; failure never generates a device', async () => {
  const device = { deviceId: 'browser', ...(await generateDeviceKey()) };
  const envelope = await encryptMessage(room, 'Private hello', [device]);
  let loads = 0;
  const options = { allowed: true, message: { e2e: envelope }, conversationId: room, userId: 'me', load: async () => { loads++; return structuredClone(device); }, decrypt: decryptMessage };
  assert.equal(await savedPreview(options), 'Private hello');
  assert.equal(await savedPreview(options), 'Private hello'); // reload, identical device identity
  assert.equal(await savedPreview({ ...options, allowed: false }), 'New message');
  assert.equal(loads, 2);
  assert.equal(await savedPreview({ ...options, load: async () => null }), 'New message');
  assert.equal(await savedPreview({ ...options, decrypt: async () => { throw Error('bad ciphertext'); } }), 'New message');
});

test('account and session changes fence async work; click destinations cannot escape chat', () => {
  const token = (sid) => `x.${Buffer.from(JSON.stringify({ sid })).toString('base64url')}.x`;
  const a = { user: { _id: 'a' }, accessToken: token('one'), generation: 1 };
  assert.equal(chatSession(a), chatSession({ ...a, accessToken: token('one') }));
  assert.notEqual(chatSession(a), chatSession({ ...a, generation: 2 }));
  assert.notEqual(chatSession(a), chatSession({ ...a, accessToken: token('two') }));
  assert.equal(chatDestination(room), `/chat/${room}`);
  for (const value of ['//evil.example', '../settings', '', null]) assert.equal(chatDestination(value), null);
});

test('one rejected delivery record does not discard the rest of a batch', async () => {
  const delivered = [];
  const queue = createDeliveryQueue(async (_id, ids) => {
    if (ids.includes('deleted')) throw { status: 404 };
    delivered.push(...ids);
  }, { schedule: () => 1, cancel: () => {} });
  queue.receive(room, ['good', 'deleted', 'also-good']);
  await queue.flush();
  assert.deepEqual(delivered, ['good', 'also-good']);
  queue.stop();
});

// Exercise the actual coordinator with isolated browser/session dependencies.
test('two tabs elect one alert; disabled notifications, visible thread and stale previews are suppressed', async () => {
  const source = readFileSync(new URL('../src/services/chatAlerts.js', import.meta.url), 'utf8')
    .replace(/^import .*;\r?\n/gm, '')
    .replace('await claimAlert(', 'await deps.claim(');
  const state = { auth: { user: { _id: 'me' }, generation: 1, accessToken: '' } };
  let disabled = [], resolvePreview;
  const deps = {
    store: { getState: () => state, dispatch: () => ({ unwrap: async () => ({ disabled }), unsubscribe() {} }) },
    api: { endpoints: { getChatNotificationPreferences: { initiate() {} } } },
    loadDeviceRecord: async () => null, decryptMessage,
    chatDestination, chatSession, sessionId: () => 'sid',
    savedPreview: async () => resolvePreview ? new Promise((r) => { resolvePreview = r; }) : 'Opened locally',
    claims: new Set(), claim: async (key) => { if (deps.claims.has(key)) return false; deps.claims.add(key); return true; },
  };
  globalThis.__chatTestDeps = deps;
  const prefix = 'const deps = globalThis.__chatTestDeps; const {store,api,loadDeviceRecord,decryptMessage,chatDestination,chatSession,savedPreview,sessionId} = deps;\n';
  const { startChatAlerts, alertOwner } = await import(`data:text/javascript;base64,${Buffer.from(prefix + source).toString('base64')}`);
  const peers = [{ id: 'b', visible: true, path: '/' }, { id: 'a', visible: true, path: '/' }];
  assert.equal(alertOwner(peers, room), 'a');
  assert.equal(alertOwner([...peers, { id: 'c', visible: true, path: `/chat/${room}` }], room), null);
  const originals = Object.fromEntries(['window', 'document', 'localStorage'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  const document = new EventTarget(); document.visibilityState = 'visible'; document.hasFocus = () => true;
  const window = new EventTarget(); window.focus = () => {};
  Object.assign(globalThis, { document, window, localStorage: { getItem: () => null } });
  const shown = [], opened = [];
  let path = '/';
  const options = { path: () => path, show: (alert) => { shown.push(alert); return () => {}; }, open: (target) => opened.push(target) };
  const a = startChatAlerts(options), b = startChatAlerts(options);
  const message = (id) => ({ _id: id, sender: { _id: 'other', name: 'Sender' } });
  try {
    await Promise.all([a.receive(room, message('1')), b.receive(room, message('1'))]);
    assert.equal(shown.length, 1);
    shown[0].onClick(); assert.deepEqual(opened, [`/chat/${room}`]);
    path = `/chat/${room}`;
    await a.receive(room, message('2')); assert.equal(shown.length, 1);
    path = '/'; disabled = ['chat'];
    await a.receive(room, message('3')); assert.equal(shown.length, 1);
    disabled = []; resolvePreview = true;
    const pending = a.receive(room, message('4'));
    await new Promise((r) => setTimeout(r, 10));
    state.auth.generation++;
    resolvePreview('Old account secret'); await pending;
    assert.equal(shown.length, 1);
    shown[0].onClick(); assert.equal(opened.length, 1);
  } finally {
    a.stop(); b.stop(); delete globalThis.__chatTestDeps;
    for (const [k, descriptor] of Object.entries(originals)) {
      if (descriptor) Object.defineProperty(globalThis, k, descriptor); else delete globalThis[k];
    }
  }
});
