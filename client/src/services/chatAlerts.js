import { store } from '../app/store';
import { api } from './api';
import { loadDeviceRecord } from './chatDeviceStore';
import { decryptMessage } from './e2eCrypto';
import { chatDestination, chatSession, savedPreview, sessionId } from '../utils/chatSession';

export const previewEnabled = (userId) => {
  try { return localStorage.getItem(`chat-previews:${userId}`) !== 'off'; } catch { return false; }
};
export const setPreviewEnabled = (userId, enabled) => {
  try { localStorage.setItem(`chat-previews:${userId}`, enabled ? 'on' : 'off'); } catch { /* storage unavailable */ }
};

// Only opaque message IDs and expiry times are stored, never preview text or keys.
export async function claimAlert(key) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('cmp-chat-alerts', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('claims');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('claims', 'readwrite');
      const table = tx.objectStore('claims');
      let claimed = false;
      const request = table.get(key);
      request.onsuccess = () => {
        if (request.result > Date.now()) return;
        table.put(Date.now() + 86400000, key);
        claimed = true;
      };
      const cursor = table.openCursor();
      cursor.onsuccess = () => {
        const row = cursor.result;
        if (!row) return;
        if (row.value < Date.now()) row.delete();
        row.continue();
      };
      tx.oncomplete = () => resolve(claimed);
      tx.onabort = tx.onerror = () => reject(tx.error);
    });
  } finally { db.close(); }
}

export function alertOwner(peers, conversationId) {
  const visible = peers.filter((p) => p.visible);
  if (visible.some((p) => p.path === chatDestination(conversationId))) return null;
  return [...(visible.length ? visible : peers)].sort((a, b) => a.id.localeCompare(b.id))[0]?.id;
}

export function startChatAlerts({ path, show, open }) {
  const auth = store.getState().auth;
  const owner = chatSession(auth);
  const userId = String(auth.user._id);
  const account = `${userId}:${sessionId(auth.accessToken)}`;
  const id = crypto.randomUUID();
  let live = true;
  const valid = () => live && chatSession(store.getState().auth) === owner;
  const peers = new Map();
  const notifications = new Set();
  const dismiss = new Set();
  let channel;
  try { channel = new BroadcastChannel('cmp-chat-alerts'); } catch { /* IDB still deduplicates */ }
  const self = () => ({ id, account, path: path(), visible: document.visibilityState === 'visible' && document.hasFocus(), time: Date.now() });
  const announce = (query = false) => channel?.postMessage({ ...self(), query });
  if (channel) channel.onmessage = ({ data }) => {
    if (!valid() || data?.account !== account) return;
    if (data.gone) peers.delete(data.id);
    else peers.set(data.id, data);
    if (data.query) announce();
  };
  const visibility = () => {
    announce(true);
    if (document.visibilityState === 'visible') {
      notifications.forEach((n) => n.close()); notifications.clear();
    }
  };
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('focus', visibility);
  window.addEventListener('blur', visibility);
  const heartbeat = setInterval(() => announce(), 2000);
  announce(true);
  const currentPeers = () => [self(), ...[...peers.values()].filter((p) => p.time > Date.now() - 6000)];
  const destination = (conversationId) => {
    if (!valid()) return;
    const target = chatDestination(conversationId);
    if (target) { window.focus(); open(target); }
  };
  return {
    async receive(conversationId, message) {
      if (!valid() || !chatDestination(conversationId) || !message?._id || message.deletedAt || String(message.sender?._id || message.sender) === userId) return;
      announce(true);
      const request = store.dispatch(api.endpoints.getChatNotificationPreferences.initiate(undefined, { forceRefetch: true }));
      let prefs;
      try { prefs = await request.unwrap(); } catch { return; } finally { request.unsubscribe(); }
      if (!valid() || prefs.disabled?.includes('chat')) return;
      const allowed = previewEnabled(userId);
      const body = await Promise.race([
        savedPreview({ allowed, message, conversationId, userId, load: loadDeviceRecord, decrypt: decryptMessage }),
        new Promise((resolve) => setTimeout(() => resolve('New message'), 1000)),
      ]);
      // Let other tabs answer the presence query before selecting the alert surface.
      await new Promise((resolve) => setTimeout(resolve, 150));
      if (!valid() || alertOwner(currentPeers(), conversationId) !== id) return;
      const visible = self().visible;
      if (!visible && (!('Notification' in window) || Notification.permission !== 'granted')) return;
      try { if (!await claimAlert(`${account}:${conversationId}:${message._id}`)) return; }
      catch { return; } // No shared atomic storage: do not risk duplicate private alerts.
      if (!valid() || alertOwner(currentPeers(), conversationId) !== id) return;
      const title = message.sender?.name || 'New message';
      const safeBody = previewEnabled(userId) ? body : 'New message';
      if (self().visible) {
        const close = show({ title, body: safeBody, onClick: () => destination(conversationId) });
        if (close) dismiss.add(close);
        setTimeout(() => dismiss.delete(close), 4500);
      } else {
        try {
          const n = new Notification(title, { body: safeBody, tag: `chat-${conversationId}-${message._id}`, icon: '/favicon.svg' });
          notifications.add(n);
          n.onclick = () => { n.close(); destination(conversationId); };
          n.onclose = () => notifications.delete(n);
        } catch { /* permission changed; normal chat remains available */ }
      }
    },
    stop() {
      live = false;
      channel?.postMessage({ ...self(), gone: true }); channel?.close();
      clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('focus', visibility);
      window.removeEventListener('blur', visibility);
      notifications.forEach((n) => n.close());
      dismiss.forEach((close) => close());
    },
  };
}
