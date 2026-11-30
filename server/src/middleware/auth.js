import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import User from '../models/User.js';
import Session from '../models/Session.js';
import { ApiError, asyncHandler } from '../utils/http.js';
import { IDLE_MESSAGE, expireIdleSession, idleTimeoutFor, isIdleExpired } from '../utils/sessionIdle.js';
import { SUPER_ADMIN_ROLE } from '../constants.js';
import { consoleNetworkAllowed } from '../utils/consoleNetwork.js';
import { logSecurity } from '../utils/securityLog.js';

/**
 * Verify an access token and load its user + session. Shared by the REST
 * `protect` middleware and the Socket.io handshake so both enforce the same rules:
 * valid signature, live (not revoked / expired) session, active account.
 */
export async function authenticateAccessToken(token, ip, origin) {
  if (!token || typeof token !== 'string') throw new ApiError(401, 'Please sign in to continue');

  let payload;
  try {
    // Pin the algorithm: only HS256 tokens signed with our secret are accepted.
    payload = jwt.verify(token, env.accessSecret, { algorithms: ['HS256'] });
  } catch {
    throw new ApiError(401, 'Your session has expired');
  }
  if (!payload.sid) throw new ApiError(401, 'Your session has expired');

  const IDLE_TIMEOUT_MS = 7 * 24 * 60 * 60 * 1000; // 7-day idle session timeout
  const [user, session] = await Promise.all([
    User.findById(payload.sub),
    Session.findById(payload.sid).select('user revokedAt expiresAt lastUsedAt client').lean(),
  ]);
  if (!session || session.revokedAt || session.expiresAt <= new Date() || String(session.user) !== String(payload.sub)) {
    throw new ApiError(401, 'Your session has ended. Please sign in again.');
  }

  // Enforce 7-day idle session inactivity timeout
  if (session.lastUsedAt && Date.now() - new Date(session.lastUsedAt).getTime() > IDLE_TIMEOUT_MS) {
    await Session.updateOne({ _id: session._id }, { $set: { revokedAt: new Date(), revokedReason: 'idle_timeout' } });
    throw new ApiError(401, 'Session expired due to inactivity. Please sign in again.');
  }

  if (!user || !user.isActive) throw new ApiError(401, 'Account is unavailable');

  // IT support only from CONSOLE_ALLOWED_NETWORKS (utils/consoleNetwork.js):
  // a session used anywhere else is ended, whoever holds the token.
  if (user.role === SUPER_ADMIN_ROLE && !consoleNetworkAllowed(origin)) {
    await Session.updateOne({ _id: session._id, revokedAt: null }, { $set: { revokedAt: new Date(), revokedReason: 'outside_allowed_network' } });
    const headers = origin?.headers || {};
    logSecurity({ headers, ip, get: (h) => headers[String(h).toLowerCase()] }, 'SESSION_REVOKED', { actor: null, target: user, success: false, reason: 'outside_allowed_network', entityType: 'session', entityId: session._id });
    throw new ApiError(401, 'Your session has ended. Please sign in again.');
  }

  // A Gate Scanner session belongs to a Security account; if the role changes
  // the session ends for good (it cannot be refreshed back either).
  if (session.client === 'gate_desktop' && user.role !== 'security') {
    await Session.updateOne({ _id: session._id, revokedAt: null }, { $set: { revokedAt: new Date(), revokedReason: 'gate_scanner_role' } });
    throw new ApiError(401, 'This account is no longer authorized for the Gate Scanner.', undefined, { code: 'GATE_SCANNER_ROLE_REQUIRED' });
  }

  // Web portal, non-exempt role: 2 minutes without reported user activity ends
  // the session. Client type comes from the session row, role from the
  // database — nothing the request carries can switch the rule off. Requests
  // never move lastUsedAt here, so background polling cannot keep it alive.
  const idleMs = idleTimeoutFor(session.client, user.role);
  if (idleMs) {
    if (isIdleExpired(session, idleMs)) {
      await expireIdleSession(session._id, user._id, ip);
      throw new ApiError(401, IDLE_MESSAGE, undefined, { reason: 'idle' });
    }
  } else if (!session.lastUsedAt || Date.now() - new Date(session.lastUsedAt).getTime() > 5 * 60 * 1000) {
    // Touch lastUsedAt periodically (debounced to at most once every 5 minutes)
    Session.updateOne({ _id: session._id }, { $set: { lastUsedAt: new Date() } }).catch(() => null);
  }

  return { user, sessionId: String(payload.sid), idleTimeoutMs: idleMs, client: session.client };
}

/** Require a valid Bearer access token; attaches req.user and req.sessionId. */
export const protect = asyncHandler(async (req, _res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  const { user, sessionId, idleTimeoutMs, client } = await authenticateAccessToken(token, req.ip, { remoteAddress: req.socket?.remoteAddress, headers: req.headers });
  req.user = user;
  req.sessionClient = client;
  req.sessionId = sessionId;
  req.sessionIdleTimeoutMs = idleTimeoutMs;
  next();
});

/**
 * For public routes that adapt to the reader: when a valid Bearer token is sent,
 * attach req.user; otherwise (no token, or any failure) continue anonymously.
 */
export const optionalUser = async (req, _res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (token) {
    try {
      const { user } = await authenticateAccessToken(token, req.ip, { remoteAddress: req.socket?.remoteAddress, headers: req.headers });
      req.user = user;
    } catch {
      // Anonymous reader.
    }
  }
  next();
};

/** Role-based access control. */
export const authorize =
  (...roles) =>
  (req, _res, next) =>
    // req.policyGrant: a staff account's additional policy covers this admin
    // route (middleware/adminPolicy.js → staffGrantGuard); only admin routes.
    roles.includes(req.user?.role) || (req.policyGrant === true && roles.includes('admin'))
      ? next()
      : next(new ApiError(403, 'You do not have permission to perform this action'));
