import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { env } from '../config/env.js';
import { turnstileEnabled } from '../services/turnstile.js';
import { isNativeClient } from '../utils/tokens.js';

const json = (message) => ({ message });

export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  // Per IP. Configurable (API_RATE_LIMIT) like the other limiters; 1000 by default.
  limit: Number(process.env.API_RATE_LIMIT) || 1000,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  // The signed vehicle-tracker webhook reports for every bus from one address
  // and has its own limiter (trackerLimiter) below.
  skip: (req) => req.path.startsWith('/transport/tracker/'),
  message: json('Too many requests, please slow down'),
});

// Bus location from a trip phone: per signed-in user (not per IP — many phones
// share a campus NAT). One fix every 2 s for an hour fits comfortably.
export const locationLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: Number(process.env.LOCATION_RATE_LIMIT) || 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => (req.user?._id ? `user:${req.user._id}` : ipKeyGenerator(req.ip)),
  message: json('Location updates are arriving too fast'),
});

// Road-route previews call an outside routing server (the public OSRM demo by
// default, fair use only): a few per manager per minute is plenty.
export const routingLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: Number(process.env.ROUTING_RATE_LIMIT) || 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `routing:${req.user?._id || ipKeyGenerator(req.ip)}`,
  message: json('Too many route generations. Wait a minute and try again.'),
});

// Vehicle-tracker webhook: one gateway reporting for the whole fleet.
export const trackerLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: Number(process.env.TRACKER_RATE_LIMIT) || 1200,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: json('Too many tracker requests'),
});

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: json('Too many failed sign-in attempts from this network. Try again later.'),
});

// Sign-in. Without the CAPTCHA: 20 failed sign-ins per address per 15 min,
// as before. With the CAPTCHA on (services/turnstile.js), a browser's failures
// from one address ask for the CAPTCHA instead, and a cap of 20 would let one
// person on the shared college Wi-Fi block everyone's sign-in — so browsers
// get a much higher ceiling there, and a "complete the CAPTCHA" answer (428,
// no password checked) is not counted. Native apps keep the 20.
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: (req) => (turnstileEnabled() && !isNativeClient(req) ? Number(process.env.LOGIN_CAPTCHA_RATE_LIMIT) || 300 : 20),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (_req, res) => res.statusCode < 400 || res.statusCode === 428,
  message: json('Too many failed sign-in attempts from this network. Try again later.'),
});

// Session-refresh (token rotation) endpoint. The refresh token's signature and
// one-time rotation already make guessing infeasible, so this is an edge cap
// against a flood of garbage/expired tokens (DoS + enumeration). Successful
// rotations are skipped, so a legitimate multi-device user — or a whole hostel
// behind one NAT IP — is never penalised; only *failed* refreshes count.
// Configurable via REFRESH_RATE_LIMIT for different deployment sizes.
export const refreshLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.REFRESH_RATE_LIMIT) || 100,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: json('Too many session-refresh attempts. Please sign in again.'),
});

export const writeLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 40,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: json('You are posting too fast. Please wait a moment.'),
});

// Receipts must not consume a campus-wide message-posting allowance.
export const chatReceiptLimiter = rateLimit({
  windowMs: 60 * 1000, limit: 240,
  standardHeaders: 'draft-7', legacyHeaders: false,
  keyGenerator: (req) => `chat-receipt:${req.user?._id || ipKeyGenerator(req.ip)}`,
  message: json('Too many receipt updates. Please wait a moment.'),
});

export const uploadLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: json('Upload limit reached. Try again later.'),
});

// Password-reset requests: generous enough for typos, tight enough to stop mail bombing.
// IT support password re-entry: per account, so a stolen session cannot be
// used to brute-force the password through /console/reauth.
export const reauthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => (req.user?._id ? `reauth:${req.user._id}` : ipKeyGenerator(req.ip)),
  message: json('Too many password confirmations. Try again in a few minutes.'),
});

// Sensitive IT support writes (admin accounts, policies, resets, emergency).
export const superAdminWriteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => (req.user?._id ? `sa:${req.user._id}` : ipKeyGenerator(req.ip)),
  message: json('Too many administrative changes. Please wait a few minutes.'),
});

// SOC: diagnostic runs, verification and forced health checks, per IT support.
// Troubleshooting → SMS / OTP test: each run sends two real (paid) SMS.
export const smsTestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.SMS_TEST_RATE_LIMIT) || 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `smstest:${req.user?._id || ipKeyGenerator(req.ip)}`,
  message: json('Too many SMS tests. Wait a few minutes and try again.'),
});

export const socRunLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.SOC_RUN_RATE_LIMIT) || 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `soc:${req.user?._id || ipKeyGenerator(req.ip)}`,
  message: json('Too many diagnostic runs. Wait a few minutes and try again.'),
});

// Client error reports, per signed-in user (the web app also deduplicates and caps them).
export const clientErrorLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `client-err:${req.user?._id || ipKeyGenerator(req.ip)}`,
  message: json('Too many error reports.'),
});

export const passwordResetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: json('Too many password reset requests. Try again in a few minutes.'),
});

// Gate-pass code checks: stops guessing codes at the gate console.
export const verifyLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: json('Too many verification attempts. Please wait a moment.'),
});

// Windows Gate Scanner scans, per signed-in guard (not per IP: every gate PC
// may share one campus address). Fast "supermarket" scanning can pass several
// students a second at a busy gate, so this is only a runaway-client guard;
// repeated reads of the same code are deduplicated before they get here.
export const gateScanLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: Number(process.env.GATE_SCAN_RATE_LIMIT) || 600,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `gate-scan:${req.user?._id || ipKeyGenerator(req.ip)}`,
  message: json('Scans are arriving too fast. Wait a few seconds and scan again.'),
});

// Parent OTP send/verify, per signed-in user. The per-OTP attempt limit and
// resend cooldown are enforced separately by the OTP service.
export const otpLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `otp:${req.user?._id || ipKeyGenerator(req.ip)}`,
  message: json('Too many OTP requests. Please wait a few minutes.'),
});

// Return-to-campus location checks, per student. Each check is one explicit tap.
export const returnLocationLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `return:${req.user?._id || ipKeyGenerator(req.ip)}`,
  message: json('Too many location checks. Please wait a few minutes and try again.'),
});

// Submitting a new password with a reset token.
export const passwordResetSubmitLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: json('Too many attempts. Request a new reset link and try again later.'),
});

// ── Skill Wallet ─────────────────────────────────────────────────────
// Per signed-in user (a hostel shares one IP), configurable from .env.
const perUser = (prefix, windowMs, limit, message) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => `${prefix}:${req.user?._id || ipKeyGenerator(req.ip)}`,
    message: json(message),
  });
export const skillWalletWriteLimiter = perUser('sw-write', 60 * 1000, Number(process.env.SKILL_WALLET_WRITE_LIMIT) || 60, 'You are making changes too fast. Please wait a moment.');
export const skillWalletUploadLimiter = perUser('sw-upload', 10 * 60 * 1000, Number(process.env.SKILL_WALLET_UPLOAD_LIMIT) || 20, 'Upload limit reached. Try again in a few minutes.');
export const skillWalletInviteLimiter = perUser('sw-invite', 10 * 60 * 1000, Number(process.env.SKILL_WALLET_INVITE_LIMIT) || 20, 'Too many invitations. Try again in a few minutes.');
export const skillWalletCommentLimiter = perUser('sw-comment', 5 * 60 * 1000, Number(process.env.SKILL_WALLET_COMMENT_LIMIT) || 20, 'You are commenting too fast. Please wait a moment.');
export const skillWalletContactLimiter = perUser('sw-contact', 60 * 60 * 1000, Number(process.env.SKILL_WALLET_CONTACT_LIMIT) || 10, 'Too many contact requests. Try again later.');
// Public gallery and signed file downloads (no session: per IP).
export const skillWalletPublicLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: Number(process.env.SKILL_WALLET_PUBLIC_LIMIT) || 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: json('Too many requests, please slow down'),
});

// ── JNN Study Assistant ──────────────────────────────────────────────
// Per authenticated user (not per IP — a whole hostel can share one IP), and
// configurable from the backend .env (AI_RATE_LIMIT_PER_MINUTE / _PER_HOUR).
const aiLimiter = (windowMs, limit, message) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => `ai:${req.user?._id || ipKeyGenerator(req.ip)}`,
    message: json(message),
  });

export const aiMinuteLimiter = aiLimiter(60 * 1000, env.ai.rateLimitPerMinute, 'You are asking questions too quickly. Please wait a moment and try again.');
export const aiHourLimiter = aiLimiter(60 * 60 * 1000, env.ai.rateLimitPerHour, 'You have reached the hourly limit for the Study Assistant. Please try again later.');
