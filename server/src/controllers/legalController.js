import { ApiError, asyncHandler } from '../utils/http.js';
import { PUBLIC_POLICY_IDS, termsEditionFor } from '../legal/registry.js';
import { acceptTerms, currentDocument, currentVersion, legalStatus, publicPolicy, publishedDocument } from '../services/legal.js';

/**
 * Policy documents change rarely; anonymous copies may be kept briefly by
 * browsers and proxies. A signed-in reader can get a role-specific edition of
 * the Terms, so their copy is never shared (and `Vary` keeps the anonymous copy
 * from being served to a signed-in request).
 */
const cacheFor = (req, res) => {
  res.set('Vary', 'Authorization');
  res.set('Cache-Control', req.user ? 'private, no-store' : 'public, max-age=300');
};

/** The stored policy id the reader sees for a public id ('terms' → their edition). */
const editionFor = (req, policyId) => (policyId === 'terms' && req.user ? termsEditionFor(req.user.role) : policyId);

/** Every edition is presented as the public id, so clients never see internal ids. */
const present = (doc, policyId, opts) => ({ ...publicPolicy(doc, opts), policyId });

/**
 * The Terms are readable only when signed in (every edition). The Privacy
 * Policy stays public: Google Play and the App Store require a public link.
 */
const SIGNED_IN_ONLY = ['terms'];
const requireReader = (req, policyId) => {
  if (SIGNED_IN_ONLY.includes(policyId) && !req.user) throw new ApiError(401, 'Please sign in to read the Terms and Conditions');
};

/** The reader's current edition of a public policy, falling back to the general one. */
async function currentFor(req, policyId, loader) {
  const edition = editionFor(req, policyId);
  return (edition !== policyId && (await loader(edition))) || loader(policyId);
}

/** GET /legal/policies: the current version of every policy (no text). Public; the Terms are listed only when signed in. */
export const listPolicies = asyncHandler(async (req, res) => {
  const ids = PUBLIC_POLICY_IDS.filter((id) => req.user || !SIGNED_IN_ONLY.includes(id));
  const docs = await Promise.all(ids.map(async (id) => [id, await currentFor(req, id, currentVersion)]));
  cacheFor(req, res);
  res.json({ policies: docs.filter(([, d]) => d).map(([id, d]) => present(d, id, { withContent: false })) });
});

/** GET /legal/policies/:policyId: the current published text. Privacy is public; the Terms need a signed-in reader. */
export const getPolicy = asyncHandler(async (req, res) => {
  const { policyId } = req.params;
  requireReader(req, policyId);
  const doc = await currentFor(req, policyId, currentDocument);
  if (!doc) throw new ApiError(404, 'This document has not been published yet');
  cacheFor(req, res);
  res.json(present(doc, policyId));
});

/** GET /legal/policies/:policyId/versions/:version: an earlier published version of the reader's edition. Public. */
export const getPolicyVersion = asyncHandler(async (req, res) => {
  const { policyId, version } = req.params;
  requireReader(req, policyId);
  const edition = editionFor(req, policyId);
  // An edition that is not published yet: the reader is still on the general document.
  const source = edition !== policyId && !(await currentVersion(edition)) ? policyId : edition;
  const doc = await publishedDocument(source, version);
  if (!doc) throw new ApiError(404, 'This version does not exist');
  cacheFor(req, res);
  res.json(present(doc, policyId));
});

/** GET /legal/status: the signed-in user's acceptance status (versions only). */
export const getStatus = asyncHandler(async (req, res) => {
  res.json(await legalStatus(req.user, { enforced: req.sessionClient === 'gate_desktop' }));
});

/**
 * POST /legal/accept { policyId: 'terms', version, agreed: true }
 * Always for the authenticated user; nothing in the body names an account.
 */
export const accept = asyncHandler(async (req, res) => {
  const status = await acceptTerms({ user: req.user, version: req.body.version, sessionId: req.sessionId });
  res.json(status);
});
