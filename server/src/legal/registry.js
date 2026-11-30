/**
 * Published legal documents (Terms and Conditions, Privacy Policy).
 *
 * This file is the only way a policy version is published. On start-up
 * services/legal.js copies every entry here into the PolicyVersion collection,
 * where it becomes immutable: the text a user accepted is never overwritten.
 *
 * To publish a change:
 *   1. Add a NEW content file (never edit one that has been deployed).
 *   2. Add a NEW entry below with the next version number.
 *   3. Terms only: set `requiresAcceptance: true` when the change is material
 *      and every user must accept again; `false` for corrections (typos,
 *      contact details) that keep earlier acceptances valid.
 *   4. Deploy. The new version becomes current on its `effectiveAt` date.
 *
 * `status: 'draft'` keeps a version stored but never current or public.
 * A deployed version whose file has changed refuses to start in production
 * (see syncPolicyVersions), so published text cannot change silently.
 */
// Every stored policy id. `terms_staff` and `terms_management` are role-specific
// editions of the Terms: they are never addressed directly by a URL.
export const POLICY_IDS = ['terms', 'privacy', 'terms_staff', 'terms_management'];

// The ids a URL may name (/legal/policies/:policyId).
export const PUBLIC_POLICY_IDS = ['terms', 'privacy'];

export const POLICY_TITLES = {
  terms: 'Terms and Conditions',
  privacy: 'Privacy Policy',
  terms_staff: 'Terms and Conditions',
  terms_management: 'Terms and Conditions',
};

/**
 * Which edition of the Terms a signed-in role reads at /legal/policies/terms.
 *  - terms_management: chairman and AO (the only edition that names the developers).
 *  - terms_staff: dean, principal, faculty, HOD, office and COE.
 *  - terms: students and every other role, and anyone not signed in.
 * An edition with no published version falls back to `terms`.
 * Acceptance (Gate Scanner, security role) always uses `terms`.
 */
export const TERMS_EDITIONS = {
  terms_management: ['chairman', 'ao'],
  terms_staff: ['dean', 'principal', 'faculty', 'hod', 'office', 'coe'],
};

/**
 * New accounts in these roles must accept the Terms (their edition) once, at
 * their first sign-in, before anything else (even choosing their password).
 * Only accounts created in these roles are asked, and only once: a later
 * Terms version or a role change never asks again. See User.termsAcceptancePending.
 */
export const FIRST_SIGN_IN_TERMS_ROLES = ['chairman', 'ao', 'faculty', 'principal', 'dean', 'hod'];

export function termsEditionFor(role) {
  for (const [id, roles] of Object.entries(TERMS_EDITIONS)) if (roles.includes(role)) return id;
  return 'terms';
}

// Only the Terms are accepted. The Privacy Policy is shown and linked during
// acceptance but agreeing to the Terms is not consent to every kind of
// processing (see docs/05-technical-reference/LEGAL_POLICIES.md).
export const ACCEPTABLE_POLICY_IDS = ['terms'];

// The affirmative statement recorded with each acceptance. Changing it is a
// code change, so the wording a user ticked is always known.
export const TERMS_CONSENT_TEXT = 'I have read and agree to the Terms and Conditions.';

export const POLICY_REGISTRY = [
  {
    policyId: 'terms',
    version: 1,
    status: 'published',
    effectiveAt: '2026-10-22T00:00:00.000Z',
    requiresAcceptance: true,
    file: 'terms-v1.md',
    changeSummary: 'First published version.',
  },
  {
    policyId: 'privacy',
    version: 1,
    status: 'published',
    effectiveAt: '2026-10-22T00:00:00.000Z',
    requiresAcceptance: false,
    file: 'privacy-v1.md',
    changeSummary: 'First published version.',
  },
  // Version 2 (3 November 2026): the Technical Provider's role, no institutional fee,
  // data control, retention, breach handling and the other sections the College asked for.
  // Terms stay at "no re-acceptance": only Gate Scanner sessions accept Terms, and
  // those guards have already accepted version 1.
  {
    policyId: 'terms',
    version: 2,
    status: 'published',
    effectiveAt: '2026-11-03T00:00:00.000Z',
    requiresAcceptance: false,
    file: 'terms-v2.md',
    changeSummary: 'Rewritten: the role of the Technical Provider, the responsibilities of the College, no institutional fee, data control, liability and governing law.',
  },
  {
    policyId: 'privacy',
    version: 2,
    status: 'published',
    effectiveAt: '2026-11-03T00:00:00.000Z',
    requiresAcceptance: false,
    file: 'privacy-v2.md',
    changeSummary: 'Rewritten: who is responsible for personal data, information processed, retention, security incidents, user rights and information about children.',
  },
  // Role-specific Terms (drafts). Three editions, chosen by the reader's role
  // (see TERMS_EDITIONS). Only the management edition names the developers.
  // To publish: fill the [TO BE SUPPLIED] items, set status 'published' and the
  // effectiveAt date on all three, then deploy. While a staff or management
  // edition is unpublished, those roles keep reading the general `terms`.
  {
    policyId: 'terms',
    version: 3,
    status: 'draft',
    effectiveAt: '2026-12-01T00:00:00.000Z',
    requiresAcceptance: true,
    file: 'terms-v3.md',
    changeSummary: 'Terms for students and all roles other than management and academic staff; the App is provided free and as-is by its student developers; the College operates it.',
  },
  {
    policyId: 'terms_staff',
    version: 1,
    status: 'draft',
    effectiveAt: '2026-12-01T00:00:00.000Z',
    file: 'terms-staff-v1.md',
    changeSummary: 'Terms for the dean, principal, faculty, HODs, office and the COE.',
  },
  {
    policyId: 'terms_management',
    version: 1,
    status: 'draft',
    effectiveAt: '2026-12-01T00:00:00.000Z',
    file: 'terms-management-v1.md',
    changeSummary: 'Terms for the chairman and the AO: developers, free handover, College responsibility for operation, data, compliance and modifications.',
  },
];
