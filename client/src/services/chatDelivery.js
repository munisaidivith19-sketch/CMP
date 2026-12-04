import { store } from '../app/store';
import { api } from './api';
import { createDeliveryQueue } from '../utils/chatReceipts';

let current;
let owner;
export function stopChatDelivery() {
  current?.stop();
  current = null;
  owner = null;
}
function queue() {
  const userId = store.getState().auth.user?._id;
  if (!userId) { stopChatDelivery(); return null; }
  if (owner !== userId) {
    stopChatDelivery();
    owner = userId;
    current = createDeliveryQueue(async (id, messageIds) => {
      if (store.getState().auth.user?._id !== userId) throw { status: 403 };
      const request = store.dispatch(api.endpoints.deliverChatMessages.initiate({ id, messageIds }));
      try { return await request.unwrap(); } finally { request.reset(); }
    });
  }
  return current;
}
export function acknowledgeReceived(conversationId, messages) {
  const userId = store.getState().auth.user?._id;
  const ids = messages.filter((m) => m?._id && !m.deletedAt && m.receiptEligible !== false &&
    String(m.sender?._id || m.sender) !== String(userId)).map((m) => m._id);
  if (ids.length) queue()?.receive(conversationId, ids);
}
export function flushChatDelivery() { return queue()?.flush(); }
