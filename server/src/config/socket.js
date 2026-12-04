import { Server } from 'socket.io';
import mongoose from 'mongoose';
import { env } from './env.js';
import { authenticateAccessToken } from '../middleware/auth.js';
import Conversation from '../models/Conversation.js';
import { privateChatAllowed } from '../utils/chatScope.js';
import Discussion from '../models/Discussion.js';
import User from '../models/User.js';
import { markConversationRead } from '../services/chatService.js';
import Bus from '../models/Bus.js';
import { busFilter, canViewBus, viewerScope } from '../services/transport/access.js';
import { platformAllows } from '../services/platformState.js';
import { attachSocketMonitor } from '../services/soc/monitors.js';
import { forceHttpsEnabled, isSecureRawRequest } from '../middleware/https.js';
import { isConfinedRole } from '../middleware/coeGuard.js';
import { clientAddress } from '../utils/consoleNetwork.js';

let io = null;

// userId -> number of live sockets (a user can be on web and Android at once).
const online = new Map();

export const isUserOnline = (userId) => (online.get(String(userId)) || 0) > 0;
export const onlineUserIds = () => [...online.keys()];

/** Everyone who shares at least one conversation with the user (presence audience). */
async function contactsOf(userId) {
  const ids = await Conversation.find({ participants: userId, isActive: true }).distinct('participants');
  return ids.map(String).filter((id) => id !== String(userId));
}

async function broadcastPresence(userId, isOnline) {
  try {
    const contacts = await contactsOf(userId);
    const payload = { userId: String(userId), online: isOnline, lastSeenAt: isOnline ? null : new Date() };
    contacts.forEach((id) => emitTo(`user:${id}`, 'presence:update', payload));
  } catch (err) {
    console.error('[socket] presence broadcast failed:', err.message);
  }
}

const ack = (cb, payload) => (typeof cb === 'function' ? cb(payload) : undefined);

export function initSocket(httpServer) {
  const forceHttps = forceHttpsEnabled();
  io = new Server(httpServer, {
    // CORS only constrains browsers; the Android app is a native client and is
    // admitted by the same token check below.
    cors: { origin: env.clientUrls, credentials: true },
    // The socket bypasses Express, so HTTPS enforcement is repeated here: a
    // plain-HTTP handshake (its access token in cleartext) is refused.
    allowRequest: (req, cb) => cb(null, !forceHttps || isSecureRawRequest(req)),
  });
  attachSocketMonitor(io);

  // Every socket must present a valid access token bound to a live session.
  io.use(async (socket, next) => {
    try {
      const origin = { remoteAddress: socket.handshake.address, headers: socket.handshake.headers };
      const { user, sessionId, client } = await authenticateAccessToken(socket.handshake.auth?.token, clientAddress(origin), origin);
      // Maintenance / lockdown / recovery: only IT support recovery path stays connected.
      if (!(await platformAllows(user))) return next(new Error('maintenance'));
      // The Gate Scanner polls its own endpoints; its session never joins the realtime channels.
      if (client === 'gate_desktop') return next(new Error('unauthorized'));
      socket.data.userId = String(user._id);
      socket.data.role = user.role;
      socket.data.sessionId = sessionId;
      socket.data.client = client;
      // A policy-managed admin holds only some modules, so it never joins the
      // all-admin room whose broadcasts span every module (policies.js).
      socket.data.roleRoom = user.role === 'admin' && user.policyManaged ? 'role:admin_policy' : `role:${user.role}`;
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const { userId, sessionId, roleRoom } = socket.data;
    const { role } = socket.data;
    void socket.join([`user:${userId}`, `session:${sessionId}`, roleRoom]);

    const count = (online.get(userId) || 0) + 1;
    online.set(userId, count);
    if (count === 1) void broadcastPresence(userId, true);

    socket.on('disconnect', () => {
      const left = (online.get(userId) || 1) - 1;
      if (left > 0) {
        online.set(userId, left);
        return;
      }
      online.delete(userId);
      User.updateOne({ _id: userId }, { $set: { lastSeenAt: new Date() } }).catch(() => {});
      void broadcastPresence(userId, false);
    });

    // ── Discussions (public threads; hidden ones only for moderators) ──
    socket.on('discussion:join', async (id, cb) => {
      // IT support, COE, Office and Transport have no Discussions access (the REST API answers 403).
      if (isConfinedRole(role)) return ack(cb, { ok: false, error: 'forbidden' });
      if (!mongoose.isValidObjectId(id)) return ack(cb, { ok: false });
      const d = await Discussion.findById(id).select('isHidden').lean().catch(() => null);
      if (!d || (d.isHidden && !['admin', 'faculty', 'hod', 'principal'].includes(role))) return ack(cb, { ok: false });
      void socket.join(`discussion:${id}`);
      return ack(cb, { ok: true });
    });
    socket.on('discussion:leave', (id) => {
      if (mongoose.isValidObjectId(id)) void socket.leave(`discussion:${id}`);
    });

    // ── College buses: rooms are joined only after the viewer's access is
    // checked against the database (a deactivated account is refused).
    // Without a bus id: every bus this viewer may see. Clients re-subscribe
    // after a reconnect (rooms do not survive a new connection). ──
    socket.on('transport:subscribe', async (busId, cb) => {
      try {
        const scope = await viewerScope(userId);
        if (!scope) return ack(cb, { ok: false, error: 'forbidden' });
        if (busId && busId !== 'all') {
          if (!mongoose.isValidObjectId(busId)) return ack(cb, { ok: false, error: 'invalid' });
          const viewer = await User.findById(userId).select('role isActive').lean();
          if (!(await canViewBus(viewer, busId))) return ack(cb, { ok: false, error: 'forbidden' });
          void socket.join(`bus:${busId}`);
          return ack(cb, { ok: true, rooms: [busId] });
        }
        if (scope.all) {
          void socket.join('transport:all');
          return ack(cb, { ok: true, all: true });
        }
        const viewer = await User.findById(userId).select('role isActive').lean();
        const ids = (await Bus.find(busFilter(scope, viewer)).distinct('_id')).map(String);
        void socket.join(ids.map((id) => `bus:${id}`));
        return ack(cb, { ok: true, rooms: ids });
      } catch {
        return ack(cb, { ok: false, error: 'failed' });
      }
    });
    socket.on('transport:unsubscribe', (busId) => {
      if (!busId || busId === 'all') {
        void socket.leave('transport:all');
        [...socket.rooms].filter((r) => r.startsWith('bus:')).forEach((r) => socket.leave(r));
      } else if (mongoose.isValidObjectId(busId)) void socket.leave(`bus:${busId}`);
    });

    // ── Chat: a room is joined only after membership is checked in MongoDB ──
    socket.on('chat:join', async (conversationId, cb) => {
      if (!mongoose.isValidObjectId(conversationId)) return ack(cb, { ok: false, error: 'invalid' });
      if (!(await canUseConversation(userId, conversationId))) return ack(cb, { ok: false, error: 'forbidden' });
      void socket.join(`chat:${conversationId}`);
      return ack(cb, { ok: true });
    });
    socket.on('chat:leave', (conversationId) => {
      if (mongoose.isValidObjectId(conversationId)) void socket.leave(`chat:${conversationId}`);
    });
    socket.on('chat:typing', (data = {}) => {
      const { conversationId, isTyping } = data;
      // Only relayed inside a room this socket was authorised to join.
      if (!mongoose.isValidObjectId(conversationId) || !socket.rooms.has(`chat:${conversationId}`)) return;
      socket.to(`chat:${conversationId}`).emit('chat:typing', {
        conversationId,
        userId,
        isTyping: Boolean(isTyping),
      });
    });
    socket.on('chat:read', async (data = {}, cb) => {
      const { conversationId, throughMessageId } = data;
      if (!mongoose.isValidObjectId(conversationId)) return ack(cb, { ok: false });
      if (!(await canUseConversation(userId, conversationId))) return ack(cb, { ok: false });
      const ok = await markConversationRead(userId, conversationId, throughMessageId).catch(() => false);
      return ack(cb, { ok });
    });
  });

  console.log('[socket] Socket.io ready');
  return io;
}

export const getIO = () => io;

/**
 * Same rule as the REST API's loadMemberConversation: an active member, and
 * for a private chat, one still inside the chat scope (either direction).
 */
async function canUseConversation(userId, conversationId) {
  const conv = await Conversation.findOne({ _id: conversationId, participants: userId, isActive: true }).select('type participants').lean().catch(() => null);
  if (!conv) return false;
  if (conv.type !== 'private') return true;
  const other = conv.participants.find((p) => String(p) !== String(userId));
  if (!other) return true;
  const me = await User.findById(userId).select('role department year section semester inChargeYear inChargeSemester').lean().catch(() => null);
  return Boolean(me) && privateChatAllowed(me, other).catch(() => false);
}

/** Make every open socket of these users leave a room (e.g. removed from a group). */
export function removeUsersFromRoom(userIds, room) {
  if (!io) return;
  userIds.forEach((id) => io.in(`user:${id}`).socketsLeave(room));
}

/** Empty a room entirely (e.g. a deleted group). */
export function closeRoom(room) {
  if (io) io.in(room).socketsLeave(room);
}

export function emitTo(room, event, payload) {
  if (io) io.to(room).emit(event, payload);
}

/** One emit to several rooms; a socket in more than one of them receives it once. */
export function emitToRooms(rooms, event, payload) {
  if (io && rooms.length) io.to(rooms).emit(event, payload);
}

export function emitToUsers(userIds, event, payload) {
  if (!io) return;
  const rooms = [...new Set((userIds || []).map((id) => `user:${String(id?._id || id)}`))];
  if (rooms.length) io.to(rooms).emit(event, payload);
}

export function emitToRoles(roles, event, payload) {
  if (io) io.to(roles.map((r) => `role:${r}`)).emit(event, payload);
}

/** Broadcast to every signed-in client (all sockets are authenticated). Never send private data here. */
export function broadcast(event, payload) {
  if (io) io.emit(event, payload);
}

/** Force-disconnect every socket whose role is not in `keepRoles` (maintenance / lockdown). */
export async function disconnectAllExcept(keepRoles = []) {
  if (!io) return 0;
  const sockets = await io.fetchSockets();
  let n = 0;
  for (const s of sockets) {
    if (keepRoles.includes(s.data?.role)) continue;
    s.disconnect(true);
    n += 1;
  }
  return n;
}

/** Force-disconnect every socket belonging to the given sessions (logout / revoke). */
export function disconnectSessions(sessionIds = []) {
  if (!io || !sessionIds.length) return;
  io.in(sessionIds.map((id) => `session:${String(id)}`)).disconnectSockets(true);
}
