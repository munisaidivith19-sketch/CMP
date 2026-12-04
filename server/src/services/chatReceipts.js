import mongoose from 'mongoose';
import Conversation from '../models/Conversation.js';
import Message from '../models/Message.js';
import User from '../models/User.js';
import { privateChatAllowed } from '../utils/chatScope.js';
import { ApiError } from '../utils/http.js';
import { emitToUsers } from '../config/socket.js';

const idOf = (value) => String(value?._id || value);
const idsOf = (values = []) => values.map(idOf);
const objectId = (value) => new mongoose.Types.ObjectId(idOf(value));

export async function receiptConversation(userId, conversationId) {
  const [conv, user] = await Promise.all([
    Conversation.findOne({ _id: conversationId, participants: userId, isActive: true }).lean(),
    User.findOne({ _id: userId, isActive: true }).lean(),
  ]);
  if (!conv || !user) throw new ApiError(403, 'Not a member of this conversation');
  const other = conv.participants.find((id) => idOf(id) !== idOf(userId));
  if (conv.type === 'private' && other && !(await privateChatAllowed(user, other))) {
    throw new ApiError(403, 'This conversation is outside your chat scope');
  }
  return conv;
}

export function eligibleRecipient(message, userId) {
  return idOf(message.sender) !== idOf(userId) &&
    (!Array.isArray(message.recipientIds) || idsOf(message.recipientIds).includes(idOf(userId)));
}

// Only an aggregate is public. Per-account receipt timestamps stay on the server.
export function receiptSummary(message, conv) {
  const reads = new Set(idsOf(message.readBy));
  const entries = message.receipts instanceof Map ? Object.fromEntries(message.receipts) : message.receipts || {};
  const legacy = !Array.isArray(message.recipientIds);
  const targets = !legacy ? idsOf(message.recipientIds) : conv?.type === 'private'
    ? idsOf(conv.participants).filter((id) => id !== idOf(message.sender)) : null;
  const base = { version: 1, legacy, sentAt: message.createdAt, deliveredAt: null, readAt: null };
  if (!targets) return { ...base, state: 'unknown', recipientCount: null, deliveredCount: null, readCount: reads.size - Number(reads.has(idOf(message.sender))) };
  const read = targets.filter((id) => reads.has(id) || entries[id]?.readAt);
  const delivered = targets.filter((id) => reads.has(id) || entries[id]?.deliveredAt || entries[id]?.readAt);
  const allRead = targets.length > 0 && read.length === targets.length;
  const allDelivered = targets.length > 0 && delivered.length === targets.length;
  const completedAt = (field) => targets.every((id) => entries[id]?.[field])
    ? new Date(Math.max(...targets.map((id) => new Date(entries[id][field]).getTime()))) : null;
  return {
    ...base, state: allRead ? 'read' : allDelivered ? 'delivered' : 'sent',
    recipientCount: targets.length, deliveredCount: delivered.length, readCount: read.length,
    deliveredAt: allDelivered ? completedAt('deliveredAt') : null,
    readAt: allRead ? completedAt('readAt') : null,
  };
}

// Read evidence, not a separately reset counter, is the source of truth.
// Simultaneous sends cannot be zeroed out, even on standalone MongoDB.
export async function unreadCounts(userId, conversationIds) {
  if (!conversationIds.length) return new Map();
  const uid = objectId(userId);
  const rows = await Message.aggregate([
    { $match: {
      conversation: { $in: conversationIds.map(objectId) }, sender: { $ne: uid },
      readBy: { $ne: uid }, deletedAt: null,
      $or: [{ recipientIds: { $exists: false } }, { recipientIds: uid }],
    } },
    { $group: { _id: '$conversation', count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((row) => [String(row._id), row.count]));
}

export const atOrBefore = (boundary) => ({ $or: [
  { createdAt: { $lt: boundary.createdAt } },
  { createdAt: boundary.createdAt, _id: { $lte: boundary._id } },
] });

async function publishReceipt(message, conv, userId) {
  const active = await Conversation.findOne({ _id: conv._id, isActive: true }).select('participants').lean();
  if (!active) return;
  const audience = idsOf(active.participants).filter((id) => id === idOf(message.sender) || id === idOf(userId));
  emitToUsers(audience, 'chat:receipt', {
    conversationId: String(conv._id), messageId: String(message._id), receipt: receiptSummary(message, conv),
    ...(!Array.isArray(message.recipientIds) ? { readBy: idsOf(message.readBy) } : {}),
  });
}

// Conditional updates are atomic per message. The first successful writer
// records the database clock; duplicate devices never overwrite that time.
async function record(message, conv, userId, kind) {
  const uid = objectId(userId);
  const key = idOf(userId);
  const delivered = `receipts.${key}.deliveredAt`;
  const read = `receipts.${key}.readAt`;
  const filter = { _id: message._id, conversation: conv._id, deletedAt: null, readBy: { $ne: uid } };
  const fields = {};
  if (kind === 'delivered') {
    filter[delivered] = { $exists: false };
    fields[delivered] = '$$NOW';
  } else {
    fields[delivered] = { $ifNull: [`$${delivered}`, '$$NOW'] };
    fields[read] = { $ifNull: [`$${read}`, '$$NOW'] };
    fields.readBy = { $setUnion: [{ $ifNull: ['$readBy', []] }, [uid]] };
  }
  const changed = await Message.findOneAndUpdate(filter, [{ $set: fields }], { returnDocument: 'after', updatePipeline: true }).lean();
  if (changed) await publishReceipt(changed, conv, userId);
  return changed || await Message.findById(message._id).lean();
}

export async function acknowledgeDelivery(userId, conversationId, messageIds) {
  const conv = await receiptConversation(userId, conversationId);
  if (!Array.isArray(messageIds) || !messageIds.length || messageIds.length > 100 ||
      messageIds.some((id) => typeof id !== 'string' || !/^[a-f\d]{24}$/i.test(id))) {
    throw new ApiError(422, 'Provide between 1 and 100 message IDs');
  }
  const ids = [...new Set(messageIds.map((id) => id.toLowerCase()))];
  const messages = await Message.find({ _id: { $in: ids }, conversation: conv._id, deletedAt: null }).lean();
  // Validate the whole batch before writing. A database failure after partial
  // progress can be retried safely: every per-message update is idempotent.
  if (messages.length !== ids.length || messages.some((m) => !eligibleRecipient(m, userId))) {
    throw new ApiError(403, 'One or more messages cannot be acknowledged');
  }
  const results = [];
  for (const message of messages) {
    const updated = await record(message, conv, userId, 'delivered');
    results.push({ messageId: String(message._id), receipt: receiptSummary(updated, conv) });
  }
  return { conversationId: String(conv._id), receipts: results };
}

export async function readConversation(userId, conversationId, throughMessageId) {
  const conv = await receiptConversation(userId, conversationId);
  let boundary;
  if (throughMessageId !== undefined) {
    if (typeof throughMessageId !== 'string' || !/^[a-f\d]{24}$/i.test(throughMessageId)) throw new ApiError(422, 'Invalid read boundary');
    boundary = await Message.findOne({ _id: throughMessageId, conversation: conv._id }).lean();
    if (!boundary) throw new ApiError(422, 'Read boundary must belong to this conversation');
  } else {
    boundary = await Message.findOne({ conversation: conv._id }).sort({ createdAt: -1, _id: -1 }).lean();
  }
  let updated = 0;
  if (boundary) {
    const cursor = Message.find({
      conversation: conv._id, sender: { $ne: userId }, readBy: { $ne: userId }, deletedAt: null,
      ...atOrBefore(boundary),
    }).lean().cursor();
    for await (const message of cursor) {
      if (!eligibleRecipient(message, userId)) continue;
      await record(message, conv, userId, 'read');
      updated += 1;
    }
  }
  const counts = await unreadCounts(userId, [conv._id]);
  const unreadCount = counts.get(String(conv._id)) || 0;
  emitToUsers([userId], 'chat:unread', { conversationId: String(conv._id), unreadCount });
  // Old clients interpret chat:read as "all". New clients use chat:receipt.
  if (throughMessageId === undefined && unreadCount === 0) {
    emitToUsers(conv.participants, 'chat:read', { conversationId: String(conv._id), userId: idOf(userId), readAt: new Date(), updated });
  }
  return true;
}
