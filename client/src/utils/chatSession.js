// Access-token refresh keeps sid; logout/login changes the local generation.
export function sessionId(token) {
  try { return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sid || ''; }
  catch { return ''; }
}
export const chatSession = (auth) => `${auth.user?._id || ''}:${sessionId(auth.accessToken)}:${auth.generation || 0}`;
export const unreadConversations = (summary) => Number.isInteger(summary?.conversations) ? Math.max(0, summary.conversations) : 0;
export const chatDestination = (id) => /^[a-f\d]{24}$/i.test(id || '') ? `/chat/${id}` : null;
export const receivedMessage = (m, userId) => Boolean(m?._id && m.sender && m.createdAt && !m.deletedAt && m.receiptEligible !== false && String(m.sender?._id || m.sender) !== String(userId));
export const canReadThread = ({ visible, focused, active, atBottom, searching, readable }) => visible && focused && active && atBottom && !searching && readable;

export async function savedPreview({ allowed, message, conversationId, userId, load, decrypt }) {
  if (!allowed || message?.deletedAt) return 'New message';
  try {
    if (!message?.e2e) return message?.body?.slice(0, 200) || 'New message';
    const device = await load(userId);
    if (!device?.deviceId || !device.privateKey) return 'New message';
    return (await decrypt(conversationId, message.e2e, device))?.slice(0, 200) || 'New message';
  } catch { return 'New message'; }
}
