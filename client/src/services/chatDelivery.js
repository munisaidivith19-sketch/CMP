import { store } from '../app/store';
import { api } from './api';
import { createDeliveryQueue } from '../utils/chatReceipts';
import { chatSession, receivedMessage } from '../utils/chatSession';

let current;
let owner;
export function stopChatDelivery() {
  current?.stop();
  current = null;
  owner = null;
}
function queue() {
  const userId = store.getState().auth.user?._id;
  const session = chatSession(store.getState().auth);
  if (!userId) { stopChatDelivery(); return null; }
  if (owner !== session) {
    stopChatDelivery();
    owner = session;
    current = createDeliveryQueue(async (id, messageIds) => {
      if (chatSession(store.getState().auth) !== session) throw { status: 403 };
      const request = store.dispatch(api.endpoints.deliverChatMessages.initiate({ id, messageIds }));
      try { return await request.unwrap(); } finally { request.reset(); }
    });
  }
  return current;
}
export function acknowledgeReceived(conversationId, messages) {
  const userId = store.getState().auth.user?._id;
  const ids = messages.filter((m) => receivedMessage(m, userId)).map((m) => m._id);
  if (ids.length) queue()?.receive(conversationId, ids);
}
export function flushChatDelivery() { return queue()?.flush(); }
