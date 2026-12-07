/**
 * End-to-end encrypted chat in the browser (docs/05-technical-reference/chat-e2e.md).
 *
 * Each browser profile is one device: its private key is a non-extractable
 * CryptoKey kept in IndexedDB (per signed-in user), so even this page's own
 * code cannot read it out. Messages are encrypted for every device of every
 * participant; the server only ever sees ciphertext.
 */
import { useEffect, useMemo, useState } from 'react';
import { store } from '../app/store';
import { api } from './api';
import { NoKeyForDevice, decryptMessage, encryptMessage, generateDeviceKey } from './e2eCrypto';
import { loadDeviceRecord, saveDeviceRecord } from './chatDeviceStore';
import { chatSession } from '../utils/chatSession';

export const TEXT = {
  pending: '🔒 Decrypting…',
  noKey: '🔒 This message has no encrypted key for this browser. It may predate this browser’s chat setup, or its chat keys may have been reset. Try the original browser profile and site address. New messages can be read here once this browser is registered.',
  failed: '🔒 This message could not be decrypted on this device.',
};

export const supported = () => Boolean(globalThis.crypto?.subtle && globalThis.indexedDB);

const currentUserId = () => {
  const u = store.getState().auth.user;
  return u?._id ? String(u._id) : null;
};

// ── This device ──────────────────────────────────────────────────────
const devices = new Map(); // userId -> Promise<{ deviceId, privateKey }>

async function setUp(userId, session) {
  const check = () => { if (chatSession(store.getState().auth) !== session) throw new Error('Chat session changed'); };
  let rec = await loadDeviceRecord(userId);
  check();
  if (!rec) {
    rec = await saveDeviceRecord({ userId, deviceId: null, ...(await generateDeviceKey()) });
  }
  check();
  // Announce the key every start: registers it, or marks the device as still in use.
  const res = await store.dispatch(api.endpoints.registerChatDevice.initiate({ publicKey: rec.publicKey, platform: 'web' }));
  check();
  if (res.error?.data?.code === 'E2E_DEVICE_REVOKED') {
    // Removed from the account: start again with a brand-new key.
    await saveDeviceRecord({ userId, deviceId: null, ...(await generateDeviceKey()) }, rec.publicKey);
    return setUp(userId, session);
  }
  if (res.error) throw new Error('could not register this device for encrypted chat');
  if (rec.deviceId !== res.data.deviceId) {
    const saved = await saveDeviceRecord({ ...rec, deviceId: res.data.deviceId }, rec.publicKey);
    if (!saved || saved.publicKey !== rec.publicKey) return setUp(userId, session);
    rec = saved;
  }
  return { deviceId: rec.deviceId, privateKey: rec.privateKey };
}

/** This browser's chat device for the signed-in user (set up once per session). */
export function ensureDevice() {
  const userId = currentUserId();
  const session = chatSession(store.getState().auth);
  if (!userId || !supported()) return Promise.resolve(null);
  if (!devices.has(session)) {
    devices.clear();
    const p = setUp(userId, session).catch((err) => {
      devices.delete(session); // try again next time
      throw err;
    });
    devices.set(session, p);
  }
  return devices.get(session);
}

// ── Sending ──────────────────────────────────────────────────────────
const plainCache = new WeakMap(); // exact delivered envelope -> reader/conversation -> text
// History and sockets may return different key subsets for the same ciphertext.
// Never reuse a missing-key result for an envelope that now has the key, or
// another signed-in user's plaintext for the same conversation.
const cacheScope = (conversationId) => `${currentUserId()}|${conversationId}`;
const remember = (env, scope, text) => {
  if (!plainCache.has(env)) plainCache.set(env, new Map());
  plainCache.get(env).set(scope, text);
};

async function conversationKeys(conversationId, fresh) {
  const sub = store.dispatch(api.endpoints.getChatKeys.initiate(conversationId, { forceRefetch: fresh }));
  try {
    return await sub.unwrap();
  } finally {
    sub.unsubscribe();
  }
}

const devicesChanged = (err) => err?.status === 409 && err?.data?.code === 'E2E_DEVICES_CHANGED';

/**
 * Send (or edit) `text` in a conversation: end-to-end encrypted when every
 * participant has a device that supports it, otherwise plain (still encrypted
 * at rest on the server). `request(payload)` performs the API call with
 * `{ e2e }` or `{ body }` and returns the RTK promise's unwrap().
 */
export async function sendSecure(conversationId, text, request) {
  const session = chatSession(store.getState().auth);
  const check = () => { if (chatSession(store.getState().auth) !== session) throw new Error('Chat session changed'); };
  const attempt = async (fresh) => {
    const me = await ensureDevice();
    check();
    let keys = me ? await conversationKeys(conversationId, fresh) : null;
    // A cached answer may predate this device's registration: confirm before sending unencrypted.
    if (keys && !fresh && (!keys.complete || !keys.devices.some((d) => d.deviceId === me.deviceId))) {
      keys = await conversationKeys(conversationId, true);
    }
    if (keys?.complete && !keys.devices.some((d) => d.deviceId === me.deviceId)) {
      throw new Error('This browser’s chat device is no longer registered. Reload before sending.');
    }
    check();
    if (!keys?.complete) return request({ body: text });
    const e2e = await encryptMessage(conversationId, text, keys.devices);
    check();
    return request({ e2e });
  };
  try {
    return await attempt(false);
  } catch (err) {
    // Someone set up a new device (or one expired): re-read the keys and try once more.
    if (devicesChanged(err)) return attempt(true);
    throw err;
  }
}

// ── Reading ──────────────────────────────────────────────────────────
/** Plain text of an envelope on this device (never throws). */
export async function openEnvelope(conversationId, env) {
  const scope = cacheScope(conversationId);
  if (plainCache.get(env)?.has(scope)) return plainCache.get(env).get(scope);
  let me;
  try {
    me = await ensureDevice();
  } catch {
    return TEXT.failed; // not remembered: this device may be set up on the next try
  }
  let text;
  try {
    text = me ? await decryptMessage(conversationId, env, me) : TEXT.failed;
  } catch (err) {
    text = err instanceof NoKeyForDevice ? TEXT.noKey : TEXT.failed;
  }
  remember(env, scope, text);
  return text;
}

const known = (conversationId, env) => plainCache.get(env)?.get(cacheScope(conversationId));

/** A copy of `item` whose `body` is the readable text when it carries `e2e`. */
function withText(conversationId, item) {
  if (!item?.e2e) return { ...item };
  return { ...item, body: known(conversationId, item.e2e) ?? TEXT.pending };
}

/**
 * Decrypts the end-to-end encrypted messages of a list (and their reply
 * quotes / conversation previews) and returns the list with readable `body`
 * text. `convIdOf(item)` names each item's conversation.
 */
export function useDecrypted(items, convIdOf) {
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let live = true;
    const todo = [];
    for (const item of items || []) {
      const convId = convIdOf(item);
      for (const part of [item, item?.replyTo, item?.lastMessage]) {
        if (part?.e2e && known(convId, part.e2e) === undefined) todo.push(openEnvelope(convId, part.e2e));
      }
    }
    if (todo.length) void Promise.all(todo).then(() => live && setVersion((v) => v + 1));
    return () => {
      live = false;
    };
  }, [items]); // eslint-disable-line react-hooks/exhaustive-deps

  return useMemo(
    () =>
      (items || []).map((item) => {
        if (!item || !(item.e2e || item.replyTo?.e2e || item.lastMessage?.e2e)) return item;
        const convId = convIdOf(item);
        const out = withText(convId, item);
        if (item.replyTo?.e2e) out.replyTo = withText(convId, item.replyTo);
        if (item.lastMessage?.e2e) out.lastMessage = withText(convId, item.lastMessage);
        return out;
      }),
    [items, version] // eslint-disable-line react-hooks/exhaustive-deps
  );
}

/** Readable text of one socket/toast message (plain body, or decrypted). */
export const textOf = (conversationId, message) =>
  message?.e2e ? openEnvelope(conversationId, message.e2e) : Promise.resolve(message?.body ?? '');
