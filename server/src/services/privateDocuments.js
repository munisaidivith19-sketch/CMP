import crypto from 'node:crypto';
import { env } from '../config/env.js';
import PrivateDocument from '../models/PrivateDocument.js';
import User from '../models/User.js';
import { getPrivate, putPrivate } from '../utils/privateStorage.js';
import { ApiError, asyncHandler } from '../utils/http.js';

/**
 * Private document uploads (POST /api/uploads?kind=document).
 *
 * Gate-pass supporting documents, OD / leave certificates (often medical) and
 * grievance attachments must not open for whoever holds a link. So:
 *
 *  1. STORAGE — the bytes go to private storage, never the public /uploads
 *     folder, StoredFile or Cloudinary. Records store the bare reference
 *     `/uploads/private/<uuid>.<ext>`, which opens nothing by itself.
 *
 *  2. READ — every authenticated API response is scanned for such references
 *     in link fields (url, …Url) and each gets `?t=<token>`: an HMAC over (file, viewer, expiry), valid
 *     for PRIVATE_DOCUMENT_URL_MINUTES. The response only exists because the
 *     route already authorized this viewer for the record, so the token
 *     carries that decision. GET /uploads/private/<name>?t=… checks the
 *     signature, the expiry and that the viewer's account is still active.
 *     No Bearer header is needed, so a plain link, a new tab and the mobile
 *     apps' "open in browser" all keep working.
 *
 *  3. WRITE — a request body may refer to a private document only if the
 *     caller uploaded it, or carries a token that was issued to the caller
 *     (they were shown it, e.g. when editing a record). Anything else is
 *     refused, so a leaked file name cannot be planted into one's own record
 *     to get a signed link back. Accepted references are stored bare.
 */

export const PRIVATE_PREFIX = '/uploads/private/';
const NAME = '[0-9a-f-]{36}\\.(?:pdf|doc|docx|cfb|txt|jpg|png|webp|gif)';
const NAME_RE = new RegExp(`^${NAME}$`);
// A reference as it can arrive in a request: bare, or with a token.
const REF_RE = new RegExp(`^/uploads/private/(${NAME})(?:\\?t=([0-9]{1,12})\\.([0-9a-f]{24})\\.([A-Za-z0-9_-]{43}))?$`);
// A bare reference in a link field (url, fileUrl, resumeUrl, …) of a serialized
// response. Nothing else is signed: a title, message, search text or AI answer
// that happens to be a document path was written by a user, not by a record.
// (Quotes inside a JSON string are escaped, so text cannot imitate a field.)
const JSON_REF_RE = new RegExp(`("(?:url|[A-Za-z]{1,40}Url)":)"/uploads/private/(${NAME})"`, 'g');

const ttlMinutes = () => {
  const n = Number(process.env.PRIVATE_DOCUMENT_URL_MINUTES);
  return Number.isFinite(n) && n >= 1 && n <= 240 ? n : 30;
};

let cachedKey = null;
function signingKey() {
  if (!cachedKey) {
    const explicit = (process.env.PRIVATE_DOCUMENT_URL_SECRET || '').trim();
    cachedKey = explicit || crypto.createHmac('sha256', env.accessSecret).update('private-document-url:v1').digest('hex');
  }
  return cachedKey;
}

const mac = (name, viewerId, exp) => crypto.createHmac('sha256', signingKey()).update(`${name}|${viewerId}|${exp}`).digest('base64url');

const safeEqual = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

export const isPrivateDocumentName = (name) => typeof name === 'string' && NAME_RE.test(name);
export const privateDocumentRef = (name) => `${PRIVATE_PREFIX}${name}`;

/** The `t` value for one viewer and file. */
export function signToken(name, viewerId, now = Date.now()) {
  const exp = Math.floor(now / 1000) + Math.round(ttlMinutes() * 60);
  const viewer = String(viewerId);
  return `${exp}.${viewer}.${mac(name, viewer, exp)}`;
}

/** { viewerId, exp, expired } for a genuine token for this file, otherwise null. */
export function verifyToken(name, token, now = Date.now()) {
  const m = /^([0-9]{1,12})\.([0-9a-f]{24})\.([A-Za-z0-9_-]{43})$/.exec(String(token || ''));
  if (!m || !isPrivateDocumentName(name)) return null;
  const [, expRaw, viewerId, sig] = m;
  if (!safeEqual(sig, mac(name, viewerId, expRaw))) return null;
  const exp = Number(expRaw);
  return { viewerId, exp, expired: exp * 1000 < now };
}

// ── Storage ─────────────────────────────────────────────────────────

/** Store an already type-checked upload privately. Returns persistFile's shape. */
export async function storePrivateDocument({ buffer, ext, mimeType, size, originalName, owner }) {
  if (!owner) throw new ApiError(401, 'Please sign in to continue');
  const id = crypto.randomUUID();
  const name = `${id}.${ext}`;
  const key = await putPrivate(buffer, ext, mimeType, { prefix: 'doc', id });
  await PrivateDocument.create({ name, key, mimeType, size, originalName, owner });
  return { name: originalName, mimeType, size, url: privateDocumentRef(name) };
}

/** The bytes of a private document (server-side use only, e.g. indexing study materials). */
export async function readPrivateDocument(name) {
  if (!isPrivateDocumentName(name)) return null;
  const doc = await PrivateDocument.findOne({ name }).select('key').lean();
  return doc ? getPrivate(doc.key) : null;
}

// ── Read side: sign references in authenticated JSON responses ──────

/**
 * Mounted after `protect`. Wraps res.json so each bare private reference in
 * the body leaves as a link signed for req.user. Bodies without one are sent
 * exactly as Express would send them.
 */
/**
 * Sign every bare private reference in already-serialized JSON for one
 * viewer. For responses that do not go through res.json (server-sent events).
 */
export function signLinksInJson(text, viewerId) {
  if (!viewerId || typeof text !== 'string' || !text.includes(PRIVATE_PREFIX)) return text;
  return text.replace(JSON_REF_RE, (_m, field, name) => `${field}"${PRIVATE_PREFIX}${name}?t=${signToken(name, viewerId)}"`);
}

export function signPrivateDocumentLinks(req, res, next) {
  const json = res.json.bind(res);
  res.json = (body) => {
    const viewer = req.user?._id;
    const text = viewer ? JSON.stringify(body) : undefined;
    if (text === undefined || !text.includes(PRIVATE_PREFIX)) return json(body);
    const signed = signLinksInJson(text, viewer);
    if (!res.get('Content-Type')) res.set('Content-Type', 'application/json; charset=utf-8');
    return res.send(signed);
  };
  next();
}

// ── Write side: only your own uploads, or links issued to you ────────

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Every string in the body that claims to be a private reference, with a setter
 * to rewrite it. The whole body is walked, however wide or deep: stopping early
 * would let padding carry a reference past the check. The JSON size limit
 * (app.js) bounds the work, and a list instead of recursion bounds the stack.
 */
function collectRefs(root) {
  const found = [];
  const pending = [root];
  while (pending.length) {
    const node = pending.pop();
    for (const key of Object.keys(node)) {
      const v = node[key];
      if (typeof v === 'string') {
        // Validation trims some fields after this check.
        if (v.trimStart().startsWith(PRIVATE_PREFIX)) found.push({ value: v.trim(), set: (s) => { node[key] = s; } });
      } else if (v && typeof v === 'object') pending.push(v);
    }
  }
  return found;
}

/**
 * Mounted after `protect`. Checks and normalizes every private reference in
 * a write request's body before validation and the controller see it.
 */
export const checkPrivateDocumentRefs = asyncHandler(async (req, _res, next) => {
  if (!WRITE_METHODS.has(req.method) || !req.body || typeof req.body !== 'object') return next();
  const refs = collectRefs(req.body);
  if (!refs.length) return next();

  const me = String(req.user._id);
  const needOwnership = [];
  for (const ref of refs) {
    const m = REF_RE.exec(ref.value);
    if (!m) throw new ApiError(422, 'Invalid document link');
    const [, name, exp, viewerId, sig] = m;
    ref.name = name;
    if (exp) {
      // A link issued to this user is accepted even after it expired: the
      // signature proves the server showed them this file. Downloads are what
      // the expiry protects.
      const t = verifyToken(name, `${exp}.${viewerId}.${sig}`);
      if (t && t.viewerId === me) {
        ref.set(privateDocumentRef(name));
        continue;
      }
    }
    needOwnership.push(ref);
  }

  if (needOwnership.length) {
    const names = [...new Set(needOwnership.map((r) => r.name))];
    const owned = new Set(await PrivateDocument.find({ name: { $in: names }, owner: req.user._id }).distinct('name'));
    if (needOwnership.some((r) => !owned.has(r.name))) {
      throw new ApiError(403, 'You can only attach documents you uploaded yourself');
    }
    needOwnership.forEach((r) => r.set(privateDocumentRef(r.name)));
  }
  next();
});

// ── Download: GET /uploads/private/:name?t=… ─────────────────────────

const INLINE_TYPES = new Set(['application/pdf', 'text/plain', 'image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const refuse = (res, status, message) => res.status(status).set({ 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' }).send(message);
const NOT_FOUND = 'Document not found. Open it again from the app.';

export async function downloadPrivateDocument(req, res, next) {
  try {
    const { name } = req.params;
    if (!isPrivateDocumentName(name) || typeof req.query.t !== 'string') return refuse(res, 404, NOT_FOUND);
    const t = verifyToken(name, req.query.t);
    // Same answer for a forged token and a missing file: never confirm a file exists.
    if (!t) return refuse(res, 404, NOT_FOUND);
    if (t.expired) return refuse(res, 410, 'This document link has expired. Go back, refresh the page and open the document again.');

    const viewer = await User.findById(t.viewerId).select('isActive').lean();
    if (!viewer?.isActive) return refuse(res, 404, NOT_FOUND);
    const doc = await PrivateDocument.findOne({ name }).lean();
    const bytes = doc ? await getPrivate(doc.key) : null;
    if (!bytes) return refuse(res, 404, NOT_FOUND);

    const ext = name.slice(name.indexOf('.') + 1);
    const base = String(doc.originalName || 'document').replace(/\.[^.]*$/, '').replace(/[^\w\- ]+/g, '_').slice(0, 80) || 'document';
    const disposition = INLINE_TYPES.has(doc.mimeType) ? 'inline' : 'attachment';
    res.set({
      'Content-Type': doc.mimeType,
      'Content-Length': String(bytes.length),
      // Never stored by the browser or a shared proxy.
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
      'Content-Disposition': `${disposition}; filename="${base}.${ext === 'cfb' ? 'doc' : ext}"`,
      'Cross-Origin-Resource-Policy': 'same-site',
      // The token is in the URL: never send it on to another site.
      'Referrer-Policy': 'no-referrer',
    });
    return res.end(bytes);
  } catch (err) {
    return next(err);
  }
}
