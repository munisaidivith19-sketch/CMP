import User from '../models/User.js';
import DeviceToken from '../models/DeviceToken.js';
import Notification from '../models/Notification.js';
import Session from '../models/Session.js';
import { env } from '../config/env.js';
import { fcmConfigured, sendToToken } from './fcm.js';

/**
 * Every push becomes a visible notification on the phone, so every push is
 * sent HIGH priority: Android delivers it at once, even in Doze, instead of
 * waiting for the next maintenance window (minutes to hours for NORMAL).
 * (While the app is open, non-urgent pushes show in-app instead; FCM allows
 * that, it only deprioritises apps that never show anything.)
 */
const PRIORITY = 'high';

/**
 * How long FCM keeps a push for a phone that is off or offline. After that it
 * is dropped (the notification is still in the in-app list). Time-bound
 * categories expire with their moment; everything else waits up to 3 days.
 */
const TTL_SECONDS = { reminder: 60 * 60, substitute: 2 * 60 * 60, sos: 12 * 60 * 60 };
const DEFAULT_TTL_SECONDS = 3 * 24 * 60 * 60;
export const pushTtlSeconds = (category) => TTL_SECONDS[category] ?? DEFAULT_TTL_SECONDS;

/** Failed pushes are retried this many times in all (push.retry_failed job). */
export const MAX_PUSH_ATTEMPTS = 8;

/**
 * Push stored notifications to the recipients' Android devices over FCM, and
 * record the outcome on each notification (sent / skipped / failed).
 *
 * Only devices registered from a session that is still signed in receive
 * anything; tokens FCM reports as unregistered are deleted. The message is
 * data-only — title, text, link and category — and the app shows it on the
 * channel for its category, hiding the text on the lock screen. The Expo
 * tokens of the legacy app are served by sendPushToUsers below as before
 * (first attempt only: retries of failed FCM sends never repeat an Expo push).
 */
export async function deliverPush(docs, { expo = true } = {}) {
  const userIds = [...new Set(docs.map((d) => String(d.user)))];
  // Legacy Expo app devices, unchanged behaviour: one call per distinct message.
  if (expo) {
    const groups = new Map();
    for (const d of docs) {
      const k = `${d.type}|${d.title}|${d.message}|${d.link}`;
      if (!groups.has(k)) groups.set(k, { d, users: [] });
      groups.get(k).users.push(d.user);
    }
    for (const { d, users } of groups.values()) void sendPushToUsers(users, { title: d.title, body: d.message, data: { type: d.type, link: d.link } });
  }

  const tokens = fcmConfigured() ? await DeviceToken.find({ user: { $in: userIds } }).lean() : [];
  const live = tokens.length
    ? new Set((await Session.find({ _id: { $in: tokens.map((t) => t.session).filter(Boolean) }, revokedAt: null, expiresAt: { $gt: new Date() } }).distinct('_id')).map(String))
    : new Set();
  const byUser = new Map();
  for (const t of tokens) {
    if (!t.session || !live.has(String(t.session))) continue;
    if (!byUser.has(String(t.user))) byUser.set(String(t.user), []);
    byUser.get(String(t.user)).push(t);
  }

  const invalid = new Set();
  await Promise.all(
    docs.map(async (d) => {
      const devices = byUser.get(String(d.user)) || [];
      let status = 'skipped';
      let sent = 0;
      if (devices.length) {
        const results = await Promise.all(
          devices.map((t) =>
            sendToToken(
              t.token,
              { notificationId: d._id, title: d.title, body: d.message || '', link: d.link || '', category: d.category || 'system' },
              { priority: PRIORITY, ttlSeconds: pushTtlSeconds(d.category) }
            ).then((r) => {
              if (r === 'invalid') invalid.add(t.token);
              return r;
            })
          )
        );
        sent = results.filter((r) => r === 'sent').length;
        status = sent ? 'sent' : results.every((r) => r === 'skipped') ? 'skipped' : 'failed';
      }
      await Notification.updateOne(
        { _id: d._id },
        { $set: { 'delivery.status': status, 'delivery.devices': sent, 'delivery.at': new Date() }, $inc: { 'delivery.attempts': devices.length ? 1 : 0 } }
      );
    })
  );
  if (invalid.size) await DeviceToken.deleteMany({ token: { $in: [...invalid] } });
}

/**
 * Retry notifications whose push failed (FCM down, network error, timeout),
 * while they are still worth delivering (within their TTL) and up to
 * MAX_PUSH_ATTEMPTS in all. Devices that were signed out meanwhile get
 * nothing, as for a first send. Returns how many were retried.
 */
export async function retryFailedPushes({ limit = 200 } = {}) {
  if (!fcmConfigured()) return 0;
  const now = Date.now();
  const docs = await Notification.find({
    'delivery.status': 'failed',
    'delivery.attempts': { $lt: MAX_PUSH_ATTEMPTS },
    createdAt: { $gt: new Date(now - DEFAULT_TTL_SECONDS * 1000) },
  })
    .sort({ createdAt: 1 })
    .limit(limit)
    .lean();
  const due = docs.filter((d) => now - new Date(d.createdAt).getTime() < pushTtlSeconds(d.category) * 1000);
  if (due.length) await deliverPush(due, { expo: false });
  return due.length;
}

/**
 * A push that is NOT kept as an in-app notification (a chat message: the chat
 * itself is the history). Honours the category preference, active sessions
 * and invalid-token cleanup exactly like deliverPush. Never throws.
 */
export async function pushNow(userIds, { title, body, link, category = 'system', data = {} }) {
  try {
    const ids = [...new Set((userIds || []).map(String))];
    if (!ids.length || !fcmConfigured()) return;
    const off = new Set((await User.find({ _id: { $in: ids }, 'notificationPrefs.disabled': category }).distinct('_id')).map(String));
    const wanted = ids.filter((id) => !off.has(id));
    const tokens = await DeviceToken.find({ user: { $in: wanted } }).lean();
    const live = new Set((await Session.find({ _id: { $in: tokens.map((t) => t.session).filter(Boolean) }, revokedAt: null, expiresAt: { $gt: new Date() } }).distinct('_id')).map(String));
    const invalid = [];
    await Promise.all(
      tokens
        .filter((t) => t.session && live.has(String(t.session)))
        .map(async (t) => {
          const routing = category === 'chat' ? {
            version: data.version, type: data.type, conversationId: data.conversationId, messageId: data.messageId,
            recipientId: String(t.user),
          } : {};
          const r = await sendToToken(t.token, { ...routing, title, body: body || '', link: link || '', category }, { priority: PRIORITY, ttlSeconds: pushTtlSeconds(category) });
          if (r === 'invalid') invalid.push(t.token);
        })
    );
    if (invalid.length) await DeviceToken.deleteMany({ token: { $in: invalid } });
  } catch (err) {
    console.error('[push] failed:', err.message);
  }
}

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const isExpoToken = (t) => /^Expo(nent)?PushToken\[[\w-]+\]$/.test(t);

/**
 * Send an Expo push notification to every registered device of the given users.
 * Used by the central notification helper, so web and Android share one set of
 * business rules. Never throws — a failed push must not fail the request.
 */
export async function sendPushToUsers(userIds, { title, body, data } = {}) {
  try {
    const ids = [...new Set((userIds || []).map(String))];
    if (!ids.length) return;
    const users = await User.find({ _id: { $in: ids }, isActive: true, 'pushTokens.0': { $exists: true } })
      .select('+pushTokens')
      .lean();
    // Only tokens bound to a live session (as for FCM devices): a token whose
    // session was revoked, expired or signed out, or that was registered before
    // tokens were bound to sessions, gets nothing until the app registers again.
    const sessionIds = users.flatMap((u) => (u.pushTokens || []).map((t) => t.session).filter(Boolean));
    const live = sessionIds.length
      ? new Set((await Session.find({ _id: { $in: sessionIds }, revokedAt: null, expiresAt: { $gt: new Date() } }).distinct('_id')).map(String))
      : new Set();
    const messages = users.flatMap((u) =>
      (u.pushTokens || [])
        .filter((t) => t.session && live.has(String(t.session)))
        .map((t) => t.token)
        .filter(isExpoToken)
        .map((to) => ({ to, title: String(title || '').slice(0, 120), body: String(body || '').slice(0, 240), data, sound: 'default', channelId: 'default' }))
    );
    if (!messages.length) return;

    const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (env.expoAccessToken) headers.Authorization = `Bearer ${env.expoAccessToken}`;
    // Expo accepts up to 100 messages per request.
    for (let i = 0; i < messages.length; i += 100) {
      const res = await fetch(EXPO_PUSH_URL, { method: 'POST', headers, body: JSON.stringify(messages.slice(i, i + 100)) });
      if (!res.ok) {
        console.error('[push] Expo push request failed:', res.status);
        continue;
      }
      const { data: tickets = [] } = await res.json().catch(() => ({}));
      // Forget tokens for uninstalled apps.
      const dead = tickets
        .map((t, k) => (t?.details?.error === 'DeviceNotRegistered' ? messages[i + k].to : null))
        .filter(Boolean);
      if (dead.length) await User.updateMany({}, { $pull: { pushTokens: { token: { $in: dead } } } });
    }
  } catch (err) {
    console.error('[push] failed:', err.message);
  }
}
