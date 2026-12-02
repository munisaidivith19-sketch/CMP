import { getPlatformState, maintenanceBody, platformAllows } from '../services/platformState.js';
import Session from '../models/Session.js';
import { ApiError, asyncHandler } from '../utils/http.js';
import { trimTrailingSlashes } from '../utils/strings.js';
import { SUPER_ADMIN_ROLE } from '../constants.js';
import { authenticateAccessToken } from './auth.js';
import { firstSignInTermsPending, termsAcceptanceRequired } from '../services/legal.js';

// Public endpoints that keep working in maintenance so IT support can
// still sign in (login / refresh refuse everyone else themselves) and every
// client can ask what is going on.
const PUBLIC_OPEN = new Set(['/auth/login', '/auth/login-key', '/auth/refresh', '/auth/logout', '/platform/status']);

/**
 * Before authentication: public endpoints are closed outside normal mode.
 * Merely sending an Authorization header never opens the gate: the bearer
 * token is verified exactly as protect does (signature, live session, active
 * account) and the account must be allowed in the current mode. An invalid,
 * expired or revoked token never passes: it gets the same 401 protect would
 * give (so an IT support account's client still refreshes its token during an
 * emergency), and nothing behind the gate runs.
 */
export const publicPlatformGate = asyncHandler(async (req, res, next) => {
  if (PUBLIC_OPEN.has(trimTrailingSlashes(req.path))) return next();
  const state = await getPlatformState();
  if (state.mode === 'normal') return next();
  const header = String(req.headers.authorization || '');
  if (header.startsWith('Bearer ')) {
    const { user } = await authenticateAccessToken(header.slice(7), req.ip, { remoteAddress: req.socket?.remoteAddress, headers: req.headers });
    if (await platformAllows(user)) return next();
  }
  res.set('Retry-After', '300');
  return res.status(503).json(maintenanceBody(state));
});

/** After authentication: only IT support gets through outside normal mode. */
export const platformGate = asyncHandler(async (req, res, next) => {
  if (await platformAllows(req.user)) return next();
  const state = await getPlatformState();
  res.set('Retry-After', '300');
  return res.status(503).json(maintenanceBody(state));
});

// What an account holding a temporary password may still do: read itself,
// change the password, sign out, keep its session alive.
const PASSWORD_CHANGE_OPEN = [/^\/auth\/me$/, /^\/auth\/change-password$/, /^\/auth\/activity$/, /^\/auth\/sessions(\/|$)/, /^\/auth\/push-token$/, /^\/notifications(\/|$)/];

/** A temporary password set by IT support must be replaced before anything else. */
export function passwordChangeGate(req, _res, next) {
  if (!req.user?.mustChangePassword) return next();
  const path = trimTrailingSlashes(req.path) || '/';
  if (PASSWORD_CHANGE_OPEN.some((re) => re.test(path))) return next();
  // A new account accepts the Terms before choosing its password (firstSignInTermsGate).
  if (req.user.termsAcceptancePending && /^\/legal(\/|$)/.test(path)) return next();
  return next(new ApiError(403, 'Change your temporary password before continuing', undefined, { code: 'PASSWORD_CHANGE_REQUIRED' }));
}

// What an account that has not accepted the current Terms may still do: read
// itself and its legal status, accept, manage its sessions / push token, and
// report client errors. Public policy pages and sign-out are public routes.
const TERMS_OPEN = [/^\/auth\/me$/, /^\/auth\/activity$/, /^\/auth\/sessions(\/|$)/, /^\/auth\/push-token$/, /^\/auth\/change-password$/, /^\/legal(\/|$)/, /^\/client-errors$/];

export const TERMS_REQUIRED_BODY = {
  message: 'Please read and accept the Terms and Conditions to continue.',
  code: 'TERMS_ACCEPTANCE_REQUIRED',
};

// What a new account must still be able to do before accepting at its first
// sign-in: read itself and its legal status, read and accept the Terms, manage
// its sessions / push token, report client errors. Not the password change:
// the Terms come first. Sign-out is a public route.
const FIRST_SIGN_IN_OPEN = [/^\/auth\/me$/, /^\/auth\/activity$/, /^\/auth\/sessions(\/|$)/, /^\/auth\/push-token$/, /^\/legal(\/|$)/, /^\/client-errors$/];

/**
 * New chairman, AO, faculty, principal, dean and HOD accounts accept the Terms once, at
 * their first sign-in, on every client (web, Android, iOS), before anything
 * else, even choosing their password. Runs before passwordChangeGate.
 */
export const firstSignInTermsGate = asyncHandler(async (req, res, next) => {
  if (!req.user?.termsAcceptancePending) return next();
  const path = trimTrailingSlashes(req.path) || '/';
  if (FIRST_SIGN_IN_OPEN.some((re) => re.test(path))) return next();
  if (!(await firstSignInTermsPending(req.user))) return next();
  return res.status(403).json(TERMS_REQUIRED_BODY);
});

/**
 * A Gate Scanner session must have accepted the current Terms version
 * (services/legal.js) before any other API is used. Answered directly rather
 * than as an ApiError so routine refusals are not recorded as SOC authorization errors.
 */
export const termsGate = asyncHandler(async (req, res, next) => {
  // The web, Android and iOS apps never ask: they show the Terms in the profile (the client comes from the server-side session row).
  if (req.sessionClient !== 'gate_desktop') return next();
  const path = trimTrailingSlashes(req.path) || '/';
  if (TERMS_OPEN.some((re) => re.test(path))) return next();
  if (!(await termsAcceptanceRequired(req.user?._id))) return next();
  return res.status(403).json(TERMS_REQUIRED_BODY);
});

export const REAUTH_WINDOW_MS = 5 * 60 * 1000;

/**
 * Sensitive IT support actions need the password re-entered on this session
 * within the last five minutes (POST /console/reauth). The proof lives on
 * the server-side session row, never in anything the client sends.
 */
export const requireRecentReauth = asyncHandler(async (req, _res, next) => {
  if (req.user?.role !== SUPER_ADMIN_ROLE) throw new ApiError(403, 'You do not have permission to perform this action');
  const session = req.sessionId ? await Session.findById(req.sessionId).select('reauthAt').lean() : null;
  const at = session?.reauthAt ? new Date(session.reauthAt).getTime() : 0;
  if (!at || Date.now() - at > REAUTH_WINDOW_MS) {
    // 403, not 401: the session itself is fine, so clients must not try a token refresh.
    throw new ApiError(403, 'Confirm your password to continue', undefined, { code: 'REAUTH_REQUIRED' });
  }
  next();
});
