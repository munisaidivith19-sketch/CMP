import { withPasswordRules } from '../utils/passwordPolicy.js';
import * as promotions from '../controllers/promotionController.js';
import { Router } from 'express';
import { chatReceiptLimiter } from '../middleware/rateLimit.js';
import { body, query, param } from 'express-validator';
import { protect, authorize, optionalUser } from '../middleware/auth.js';
import { confinedRoleGuard } from '../middleware/coeGuard.js';
import { adminPolicyGuard, staffGrantGuard } from '../middleware/adminPolicy.js';
import { firstSignInTermsGate, passwordChangeGate, platformGate, publicPlatformGate, requireRecentReauth, termsGate } from '../middleware/platform.js';
import { publicStatus } from '../services/platformState.js';
import { logAudit } from '../utils/auditLog.js';
import superAdminRouter from './superAdminRoutes.js';
import gateScannerRouter from './gateScannerRoutes.js';
import { gateDesktopScope } from '../middleware/gateScanner.js';
import { POLICY_MODES, applyPolicies, listPolicyTargets, policyView } from '../services/adminPolicies.js';
import { adminModulesFor, effectiveDelegation, grantFor, isPolicyManaged, isStaffGrantee, POLICY_CATALOGUE, STAFF_GRANT_ROLES, staffCatalogue, staffHolds } from '../policies.js';
import { ADMIN_MODULES, ADMIN_MODULE_SECTIONS } from '../constants/adminModules.js';
import { idParam, singleValue, validate } from '../middleware/validate.js';
import { clientErrorLimiter, aiHourLimiter, aiMinuteLimiter, authLimiter, loginLimiter, refreshLimiter, otpLimiter, returnLocationLimiter, passwordResetLimiter, passwordResetSubmitLimiter, uploadLimiter, verifyLimiter, writeLimiter } from '../middleware/rateLimit.js';
import { ApiError } from '../utils/http.js';
import { realtimeChanges } from '../middleware/realtime.js';
import { upload } from '../utils/storage.js';
import { checkPrivateDocumentRefs, signPrivateDocumentLinks } from '../services/privateDocuments.js';
import {
  ANNOUNCEMENT_PRIORITIES,
  AUDIENCE_SCOPES,
  CLUB_CATEGORIES,
  DISCUSSION_CATEGORIES,
  EVENT_CATEGORIES,
  REPORT_ACTIONS,
  REPORT_REASONS,
  REPORT_TARGETS,
  ROLES,
  GATE_PASS_REGARDING,
  EMERGENCY_AUTHORITIES,
  LOST_FOUND_TYPES,
  LOST_FOUND_CATEGORIES,
  LOST_FOUND_STATUSES,
  WEEKDAYS,
  ATTENDANCE_STATUSES,
  CONVERSATION_TYPES,
  GROUP_CATEGORIES,
  STAY_TYPES,
  normalizePhoneDigits,
  toMobile10,
  TITLES,
  GENDERS,
  STAFF_ROLES,
  ADMIN_ASSIGNABLE_ROLES,
  SUPER_ADMIN_ROLE,
  NO_DEPARTMENT_ROLES,
  COMPLAINT_CATEGORIES,
  COMPLAINT_SUBCATEGORIES,
  COMPLAINT_ESCALATE_TO,
  TIMETABLE_VIEW_ROLES,
  TIMETABLE_WRITE_ROLES,
  ATTENDANCE_VIEW_ROLES,
  ATTENDANCE_SUMMARY_ROLES,
  PEOPLE_DIRECTORY_ROLES,
  STUDY_MATERIAL_VIEW_ROLES,
  STUDY_MATERIAL_STATUS_ROLES,
  STUDY_MATERIAL_WRITE_ROLES,
  STUDY_MATERIAL_CATEGORIES,
  ACADEMIC_YEARS,
  DEPARTMENTS,
  SEMESTERS,
  SECTIONS,
  HOLIDAY_MANAGE_ROLES,
  HOLIDAY_TYPES,
  yearOfSemester,
  SOS_TYPES,
  SOS_STATUSES,
  SOS_RESPONDER_ROLES,
  HOSTEL_VIEW_ROLES,
  EXAM_MANAGE_ROLES,
  EXAM_STATUSES,
  EXAM_VIEW_ROLES,
  REMINDER_MINUTES,
  STAFF_REPORT_ROLES,
  TRANSPORT_MANAGE_ROLES,
  TRANSPORT_HISTORY_ROLES,
  BUS_TRIP_DIRECTIONS,
  TRANSPORT_VIEW_ROLES,
  TRIP_SHARER_ROLES,
} from '../constants.js';

import * as auth from '../controllers/authController.js';
import { decryptLoginPassword, loginPublicKey } from '../services/loginCrypto.js';
import * as legal from '../controllers/legalController.js';
import { PUBLIC_POLICY_IDS } from '../legal/registry.js';
import * as soc from '../controllers/socController.js';
import * as sos from '../controllers/sosController.js';
import * as hostel from '../controllers/hostelController.js';

import * as users from '../controllers/userController.js';
import * as clubs from '../controllers/clubController.js';
import * as events from '../controllers/eventController.js';
import * as ann from '../controllers/announcementController.js';
import * as disc from '../controllers/discussionController.js';
import * as reports from '../controllers/reportController.js';
import * as notes from '../controllers/notificationController.js';
import * as admin from '../controllers/adminController.js';
import * as roleAssignment from '../controllers/adminRoleAssignmentController.js';
import * as account from '../controllers/accountController.js';
import * as security from '../controllers/securityController.js';
import { SECURITY_EVENTS } from '../models/SecurityLog.js';
import { OTP_STATUSES } from '../models/OutpassOtp.js';
import * as chat from '../controllers/chatController.js';
import * as attendance from '../controllers/attendanceController.js';
import * as odLeave from '../controllers/odLeaveController.js';
import { REPORT_SCOPES, REPORT_TYPES } from '../services/attendanceReport.js';
import * as staffAttendance from '../controllers/staffAttendanceController.js';
import * as timetable from '../controllers/timetableController.js';
import * as holidays from '../controllers/holidayController.js';
import * as exams from '../controllers/examController.js';
import * as staff from '../controllers/staffController.js';
import * as monitor from '../controllers/attendanceMonitorController.js';
import * as transport from '../controllers/transportController.js';
import * as transportHistory from '../controllers/transportHistoryController.js';
import { locationLimiter, routingLimiter, trackerLimiter } from '../middleware/rateLimit.js';
import * as gatePass from '../controllers/gatePassController.js';
import * as gateBind from '../controllers/gatePassBindController.js';
import * as lostFound from '../controllers/lostFoundController.js';
import * as complaints from '../controllers/complaintController.js';
import { COMPLAINT_AUTHORITY_ROLES } from '../controllers/complaintController.js';
import * as materials from '../controllers/studyMaterialController.js';
import * as achievements from '../controllers/achievementController.js';
import {
  ACHIEVEMENT_CATEGORIES,
  ACHIEVEMENT_LEVELS,
  ACHIEVEMENT_MODERATE_ROLES,
  ACHIEVEMENT_POSITIONS,
  ACHIEVEMENT_POST_ROLES,
  ACHIEVEMENT_STATS_ROLES,
  ACHIEVEMENT_VIEW_ROLES,
} from '../constants.js';
import * as ai from '../controllers/aiController.js';
import { env } from '../config/env.js';
import * as analytics from '../controllers/analyticsController.js';
import { globalSearch } from '../controllers/searchController.js';
import { getDashboard } from '../controllers/dashboardController.js';
import { uploadFile } from '../controllers/uploadController.js';
import alumniRouter, {
  alumniPublicRouter,
  mentorshipRequestsRouter,
  mentorshipRouter,
} from './alumniRoutes.js';
import skillWalletRouter, { skillWalletPublicRouter } from './skillWalletRoutes.js';

const router = Router();

// Only students (and club admins, who are students who also run a club) join
// clubs or register for events — faculty/HOD/principal/admin/security don't.
const STUDENT_ROLES = ['student', 'club_admin'];

// ── Reusable validators ────────────────────────────────────────────
const password = (field) => withPasswordRules(body(field));

const tagArray = (field) =>
  body(field)
    .optional()
    .isArray({ max: 25 })
    .withMessage(`${field} must be a list (max 25)`)
    .bail() // a string, number or null is a 422, never a crash in the sanitizer
    .customSanitizer((arr) => arr.map((s) => String(s).trim().toLowerCase().slice(0, 40)).filter(Boolean));

/**
 * A mobile number (every role): exactly 10 digits. Spacing,
 * dashes, brackets and a +91 / 91 / 0 prefix are dropped first, so the stored
 * value is always the bare 10 digits.
 */
const mobile10 = (chain, label) =>
  chain.isString().withMessage(`${label} is required`).bail().customSanitizer(toMobile10).matches(/^\d{10}$/).withMessage(`${label} must be exactly 10 digits`);
// Students: Mr / Ms only (Dr is for staff), and a gender that matches it (checked in the User model too).
const STUDENT_TITLES = ['Mr', 'Ms'];

const isStudentRole = (_v, { req }) => STUDENT_ROLES.includes(req.body.role);
const isFacultyRole = (_v, { req }) => req.body.role === 'faculty';

/** Faculty years/sections handled: distinct multi-select lists, required on create. */
const teachingScopeRules = (required) => {
  const list = (field, allowed, normalise, message) => {
    const chain = body(field);
    return (required ? chain.if(isFacultyRole) : chain.optional())
      .isArray({ min: 1, max: allowed.length })
      .withMessage(message)
      .bail()
      .custom((arr) => arr.every((x) => allowed.includes(normalise(x))) && new Set(arr.map(normalise)).size === arr.length)
      .withMessage(`${message} — distinct values from ${allowed.join(', ')}`)
      .customSanitizer((arr) => arr.map(normalise).sort());
  };
  return [
    list('teachingYears', ACADEMIC_YEARS, Number, 'Select the year(s) handled'),
    list('teachingSections', SECTIONS, (s) => String(s).trim().toUpperCase(), 'Select the section(s) handled'),
  ];
};

/**
 * Faculty Class In-Charge year + semester ("Our Class"). Optional on the API so
 * existing clients keep working, but when sent they must name a real year, a
 * real semester of that year, and belong to a faculty account. The model
 * re-checks the pair and the section on every save.
 */
const inChargeRules = ({ create }) => [
  body('inChargeYear')
    .optional({ values: 'falsy' })
    .custom((_v, { req }) => !create || req.body.role === 'faculty')
    .withMessage('In-charge year and semester apply to faculty accounts only')
    .bail()
    .isIn(ACADEMIC_YEARS)
    .withMessage('In-charge year must be 1–4')
    .toInt(),
  body('inChargeSemester')
    .optional({ values: 'falsy' })
    .custom((_v, { req }) => !create || req.body.role === 'faculty')
    .withMessage('In-charge year and semester apply to faculty accounts only')
    .bail()
    .isIn(SEMESTERS)
    .withMessage('In-charge semester must be 1–8')
    .bail()
    .custom((sem, { req }) => !req.body.inChargeYear || yearOfSemester(sem) === Number(req.body.inChargeYear))
    .withMessage('That in-charge semester does not belong to the in-charge year')
    .toInt(),
];

/** Optional `year` that must be 1–4 and, when a semester is sent too, the year that semester belongs to. */
const yearMatchesSemester = () =>
  body('year')
    .optional({ values: 'falsy' })
    .isIn(ACADEMIC_YEARS)
    .withMessage('Year must be 1–4')
    .bail()
    .custom((y, { req }) => !req.body.semester || yearOfSemester(req.body.semester) === Number(y))
    .withMessage('That semester does not belong to this year')
    .toInt();

/** An /uploads/ path must stay inside /uploads/: no "..", backslash or encoded form of either. */
const insideUploads = (v) => {
  let decoded = v;
  try {
    decoded = decodeURIComponent(v);
  } catch {
    return false;
  }
  return ![v, decoded].some((s) => s.includes('..') || s.includes('\\'));
};
const safeUrl = (field) =>
  body(field)
    .optional({ values: 'falsy' })
    .isString()
    .custom((v) => (v.startsWith('/uploads/') && insideUploads(v)) || /^https:\/\//.test(v))
    .withMessage(`${field} must be an uploaded file or https URL`);

// ── Platform (emergency) mode ──────────────────────────────────────
// Public, non-sensitive: lets every client show the maintenance page.
router.get('/platform/status', async (_req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json(await publicStatus());
  } catch (err) {
    next(err);
  }
});
// ── Legal documents (Terms and Conditions, Privacy Policy) ─────────
// Public and open in every platform mode: users and app-store reviewers can
// always read them, signed in or not. Drafts are never served.
// A signed-in reader gets the Terms edition for their role (legal/registry.js).
router.get('/legal/policies', optionalUser, legal.listPolicies);
router.get('/legal/policies/:policyId', param('policyId').isIn(PUBLIC_POLICY_IDS).withMessage('Unknown document'), validate, optionalUser, legal.getPolicy);
router.get(
  '/legal/policies/:policyId/versions/:version',
  param('policyId').isIn(PUBLIC_POLICY_IDS).withMessage('Unknown document'),
  param('version').isInt({ min: 1, max: 100000 }).withMessage('Invalid version').toInt(),
  validate,
  optionalUser,
  legal.getPolicyVersion
);

// Outside normal mode the public endpoints close (login / refresh decide per
// account: only IT support gets in). Authenticated requests are decided by
// platformGate after protect.
router.use(publicPlatformGate);

// ── Auth ───────────────────────────────────────────────────────────
router.post(
  '/auth/register',
  authLimiter,
  body('name').trim().isLength({ min: 2, max: 80 }).withMessage('Name must be 2–80 characters'),
  body('email').trim().isEmail().withMessage('Enter a valid email').normalizeEmail({ gmail_remove_dots: false }),
  password('password'),
  body('department').optional().trim().isLength({ max: 80 }),
  body('year').optional({ values: 'falsy' }).isInt({ min: 1, max: 6 }).toInt(),
  body('rollNo').optional().trim().isLength({ max: 30 }),
  validate,
  auth.register
);
// Public key the web app encrypts the sign-in password with (see services/loginCrypto.js).
router.get('/auth/login-key', refreshLimiter, (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(loginPublicKey());
});
router.post(
  '/auth/login',
  loginLimiter,
  decryptLoginPassword,
  body('email').trim().isEmail().withMessage('Enter a valid email').normalizeEmail({ gmail_remove_dots: false }),
  body('password').isString().notEmpty().withMessage('Password is required'),
  // Cloudflare Turnstile token, when the server asked for the CAPTCHA (services/turnstile.js).
  body('captchaToken').optional({ values: 'undefined' }).isString().isLength({ max: 2048 }),
  validate,
  auth.login
);
router.post('/auth/refresh', refreshLimiter, auth.refresh);
router.post('/auth/logout', auth.logout);
// Email password reset is retired: both answer 410 with "contact your Class
// In-Charge or Admin" and never touch an account (see authController).
router.post('/auth/forgot-password', passwordResetLimiter, auth.forgotPassword);
router.post('/auth/reset-password', passwordResetSubmitLimiter, auth.resetPassword);

// Alumni public claim
router.use('/auth/alumni-claim', alumniPublicRouter);

// Vehicle GPS tracker webhook: machine-to-machine, authenticated by an HMAC
// signature (no user session); disabled until TRACKER_WEBHOOK_SECRET is set.
router.post('/transport/tracker/locations', trackerLimiter, transport.trackerWebhook);

// Skill Wallet: the PUBLISHED public gallery and signed, viewer-bound file
// downloads (an <img> cannot send a Bearer token). GET only; each re-authorizes.
router.use('/skill-wallet', skillWalletPublicRouter);

// Everything below requires a signed-in user.
router.use(protect);
// Private documents: responses carry links signed for this user; request
// bodies may only refer to the caller's own uploads or links issued to them.
router.use(signPrivateDocumentLinks, checkPrivateDocumentRefs);
// A Windows Gate Scanner session reaches the gate-scanner endpoints only.
router.use(gateDesktopScope);
// Maintenance / lockdown / recovery: only IT support continues.
router.use(platformGate);
// New chairman / AO / faculty / principal / dean / HOD accounts accept the Terms first, once.
router.use(firstSignInTermsGate);
// A temporary password must be replaced before anything else.
router.use(passwordChangeGate);
// Gate Scanner sessions must accept the current Terms and Conditions before anything else.
router.use(termsGate);
// Staff accounts with additional policies: mark admin routes they were granted.
router.use(staffGrantGuard);
// COE (Timetable / Exam Timetable / Attendance) and Office (attendance, read)
// are confined to their own dashboards — deny-by-default. So is IT support.
router.use(confinedRoleGuard);
// Policy-managed admins: only the modules and actions granted (policies.js).
router.use(adminPolicyGuard);
// IT support platform administration and emergency control.
router.use('/console', superAdminRouter);
// Windows Gate Scanner (Security role only): scans, dashboard, history.
router.use('/gate-scanner', gateScannerRouter);
// Web / mobile client error reports for IT support SOC (redacted, deduplicated, rate-limited).
router.post(
  '/client-errors',
  clientErrorLimiter,
  body('kind').isIn(soc.CLIENT_KINDS).withMessage('Unknown error kind'),
  body('message').isString().isLength({ min: 1, max: 1000 }),
  body('name').optional().isString().isLength({ max: 80 }),
  body('route').optional().isString().isLength({ max: 200 }),
  body('stack').optional().isString().isLength({ max: 4000 }),
  body('componentStack').optional().isString().isLength({ max: 2000 }),
  body('endpoint').optional().isString().isLength({ max: 200 }),
  body('status').optional().isInt({ min: 0, max: 599 }).toInt(),
  body('correlationId').optional().isString().matches(/^[A-Za-z0-9._-]{8,64}$/),
  body('appVersion').optional().isString().isLength({ max: 40 }),
  validate,
  soc.reportClientError
);
// Live "something changed" signals for announcements / events / clubs / discussions.
router.use(realtimeChanges);

router.get('/auth/me', auth.me);
// Web idle rule: reported user activity (throttled client- and server-side).
router.post('/auth/activity', auth.recordActivity);
router.get('/auth/sessions', auth.listSessions);
router.post('/auth/sessions/revoke-others', auth.revokeOtherSessions);
router.delete('/auth/sessions/:id', idParam('id'), auth.revokeSession);
router.post(
  '/auth/push-token',
  body('token').isString().matches(/^Expo(nent)?PushToken\[[\w-]+\]$/).withMessage('Invalid push token'),
  validate,
  auth.registerPushToken
);
router.delete('/auth/push-token', body('token').isString().isLength({ max: 200 }), validate, auth.removePushToken);
router.post(
  '/auth/change-password',
  authLimiter,
  body('currentPassword').isString().notEmpty(),
  password('newPassword'),
  validate,
  auth.changePassword
);
router.get('/auth/login-history', auth.getLoginHistory);

// Terms acceptance (open through termsGate). The account is always req.user.
router.get('/legal/status', legal.getStatus);
router.post(
  '/legal/accept',
  writeLimiter,
  body('policyId').equals('terms').withMessage('Only the Terms and Conditions are accepted here'),
  body('version').isInt({ min: 1, max: 100000 }).withMessage('Invalid version').toInt(),
  body('agreed').custom((v) => v === true).withMessage('Tick the box to confirm you agree'),
  validate,
  legal.accept
);

// ── Dashboard + search ─────────────────────────────────────────────
router.get('/dashboard', getDashboard);
router.get('/search', query('q').optional().isString().isLength({ max: 64 }), validate, globalSearch);

// ── Uploads ────────────────────────────────────────────────────────
router.post('/uploads', uploadLimiter, upload.single('file'), uploadFile);

// ── Users / profiles ───────────────────────────────────────────────
router.get('/users', query('context').optional().isIn(['picker']), validate, users.listUsers);
// The People filter dropdowns this account may use, derived from its own role
// and department — so the UI can never offer an out-of-scope option.
router.get('/users/people-filters', authorize(...PEOPLE_DIRECTORY_ROLES), users.peopleFilters);
// Profiles directory PDF: one group, department and (students) year / section.
// Every download — and every refused attempt — is written to the security log.
router.get(
  '/users/export-pdf',
  users.logDeniedDirectoryExport,
  authorize(...users.DIRECTORY_EXPORT_ROLES),
  query('role').optional({ values: 'falsy' }).isIn(['student', 'faculty', 'hod', 'staff', 'alumni', 'all']).withMessage('Choose a valid role group'),
  query('department').optional({ values: 'falsy' }).isIn(DEPARTMENTS).withMessage('Choose a valid department'),
  query('year').optional({ values: 'falsy' }).isIn(ACADEMIC_YEARS).withMessage('Year must be 1–4'),
  query('section').optional({ values: 'falsy' }).isIn(SECTIONS).withMessage('Choose a valid section'),
  validate,
  users.exportProfilesPdf
);
router.put(
  '/users/me',
  writeLimiter,
  body('name').optional().trim().isLength({ min: 2, max: 80 }),
  body('department').optional().trim().isLength({ max: 80 }),
  body('year').optional({ values: 'null' }).isInt({ min: 1, max: 6 }).toInt(),
  body('bio').optional().trim().isLength({ max: 500 }),
  // Every role: a mobile number is exactly 10 digits (empty clears it).
  mobile10(body('phone').optional({ values: 'falsy' }), 'Mobile number'),
  tagArray('interests'),
  tagArray('skills'),
  tagArray('extracurriculars'),
  body('achievements').optional().isArray({ max: 20 }),
  body('achievements.*.title').optional().trim().isLength({ min: 1, max: 120 }),
  validate,
  users.updateMe
);
router.put('/users/me/avatar', uploadLimiter, upload.single('file'), users.uploadAvatar);
router.get('/users/:id', idParam('id'), users.getUser);

// ── Clubs ──────────────────────────────────────────────────────────
const clubRules = (optional = false) => {
  const o = (chain) => (optional ? chain.optional() : chain);
  return [
    o(body('name')).trim().isLength({ min: 3, max: 80 }).withMessage('Club name must be 3–80 characters'),
    o(body('description')).trim().isLength({ min: 20, max: 3000 }).withMessage('Description must be at least 20 characters'),
    body('tagline').optional().trim().isLength({ max: 140 }),
    body('category').optional().isIn(CLUB_CATEGORIES),
    body('contactEmail').optional({ values: 'falsy' }).isEmail(),
    body('facultyAdvisor').optional({ values: 'falsy' }).custom(singleValue).bail().isMongoId(),
    tagArray('tags'),
    safeUrl('logo'),
    safeUrl('coverImage'),
    // Social links are shown as clickable links: https web addresses only.
    body('socialLinks').optional({ values: 'null' }).isObject().withMessage('Social links must be an object'),
    ...['website', 'instagram', 'linkedin'].map((k) =>
      body(`socialLinks.${k}`)
        .optional({ values: 'falsy' })
        .isString()
        .bail()
        .trim()
        .isURL({ protocols: ['https'], require_protocol: true })
        .withMessage(`The ${k} link must be an https:// URL`)
    ),
    validate,
  ];
};
router.get('/clubs', clubs.listClubs);
router.post('/clubs', writeLimiter, ...clubRules(), clubs.createClub);
router.get('/clubs/:id', clubs.getClub);
router.put('/clubs/:id', idParam('id'), ...clubRules(true), clubs.updateClub);
router.delete('/clubs/:id', idParam('id'), authorize('admin'), clubs.deleteClub);
router.patch(
  '/clubs/:id/review',
  idParam('id'),
  authorize('admin'),
  body('status').isIn(['approved', 'rejected']),
  body('note').optional().trim().isLength({ max: 300 }),
  validate,
  clubs.reviewClub
);
router.post('/clubs/:id/join', idParam('id'), authorize(...STUDENT_ROLES), body('message').optional().trim().isLength({ max: 300 }), validate, clubs.requestJoin);
router.delete('/clubs/:id/join', idParam('id'), clubs.cancelRequest);
router.post('/clubs/:id/leave', idParam('id'), clubs.leaveClub);
router.get('/clubs/:id/requests', idParam('id'), clubs.listRequests);
router.post(
  '/clubs/:id/requests/:userId/:action',
  idParam('id', 'userId'),
  (req, res, next) => (['approve', 'reject'].includes(req.params.action) ? next() : res.status(404).end()),
  clubs.handleRequest
);
router.delete('/clubs/:id/members/:userId', idParam('id', 'userId'), clubs.removeMember);
router.patch(
  '/clubs/:id/members/:userId/role',
  idParam('id', 'userId'),
  body('makeAdmin').isBoolean(),
  validate,
  clubs.setMemberRole
);

// ── Events ─────────────────────────────────────────────────────────
const eventRules = (optional = false) => {
  const o = (chain) => (optional ? chain.optional() : chain);
  return [
    o(body('title')).trim().isLength({ min: 3, max: 120 }).withMessage('Title must be 3–120 characters'),
    o(body('description')).trim().isLength({ min: 10, max: 5000 }).withMessage('Description must be at least 10 characters'),
    o(body('venue')).trim().isLength({ min: 2, max: 160 }).withMessage('Venue is required'),
    o(body('startDate')).isISO8601().withMessage('Valid start date required').toDate(),
    o(body('endDate')).isISO8601().withMessage('Valid end date required').toDate(),
    body('registrationDeadline').optional({ values: 'falsy' }).isISO8601().toDate(),
    body('category').optional().isIn(EVENT_CATEGORIES),
    body('capacity').optional().isInt({ min: 0, max: 100000 }).toInt(),
    body('club').optional({ values: 'falsy' }).custom(singleValue).bail().isMongoId(),
    body('isFeatured').optional().isBoolean().toBoolean(),
    body('requireApproval').optional().isBoolean().toBoolean(),
    body('facultyCoordinators').optional().isArray(),
    body('facultyCoordinators.*').optional().isMongoId().withMessage('Invalid faculty coordinator ID'),
    tagArray('tags'),
    safeUrl('poster'),
    validate,
  ];
};
router.get(
  '/events',
  query('from').optional({ values: 'falsy' }).isISO8601(),
  query('to').optional({ values: 'falsy' }).isISO8601(),
  query('club').optional({ values: 'falsy' }).isMongoId(),
  validate,
  events.listEvents
);
router.get('/events/faculty-coordinators', authorize('admin', 'principal', 'hod'), events.getFacultyCoordinatorsList);
router.post('/events', authorize('admin', 'principal', 'hod'), writeLimiter, ...eventRules(), events.createEvent);
router.get('/events/:id', idParam('id'), events.getEvent);
router.put('/events/:id', authorize('admin', 'principal', 'hod'), idParam('id'), ...eventRules(true), events.updateEvent);
router.delete('/events/:id', authorize('admin', 'principal', 'hod'), idParam('id'), events.deleteEvent);
router.post('/events/:id/register', idParam('id'), authorize(...STUDENT_ROLES), events.registerForEvent);
router.delete('/events/:id/register', idParam('id'), events.cancelRegistration);
router.get('/events/:id/participants', idParam('id'), events.getParticipants);
router.get('/events/:id/participants-pdf', idParam('id'), events.getEventParticipantsPdf);
router.patch(
  '/events/:id/participants/:userId/decision',
  authorize('admin', 'principal', 'hod'),
  idParam('id', 'userId'),
  body('decision').isIn(['approve', 'reject']).withMessage('Decision must be approve or reject'),
  validate,
  events.reviewRegistration
);
router.patch(
  '/events/:id/attendance/:userId',
  idParam('id', 'userId'),
  body('attended').isBoolean(),
  body('date').optional({ values: 'falsy' }).isString().matches(/^\d{4}-\d{2}-\d{2}/).withMessage('Invalid date'),
  // Required (true) to replace attendance already recorded for that day's classes.
  body('confirmOverwrite').optional().isBoolean({ strict: true }).toBoolean(),
  validate,
  events.markAttendance
);

// ── Announcements ──────────────────────────────────────────────────
const announcementRules = (optional = false) => {
  const o = (chain) => (optional ? chain.optional() : chain);
  return [
    o(body('title')).trim().isLength({ min: 3, max: 160 }).withMessage('Title must be 3–160 characters'),
    o(body('content')).trim().isLength({ min: 5, max: 5000 }).withMessage('Content is required'),
    body('priority').optional().isIn(ANNOUNCEMENT_PRIORITIES),
    body('audience.scope').optional().isIn(AUDIENCE_SCOPES),
    body('audience.club').optional({ values: 'falsy' }).custom(singleValue).bail().isMongoId(),
    body('audience.department').optional({ values: 'falsy' }).isString().isIn(DEPARTMENTS).withMessage('Choose a valid department'),
    body('audience.year').optional({ values: 'falsy' }).isInt({ min: 1, max: 4 }),
    body('audience.section').optional({ values: 'falsy' }).isString().bail().trim().toUpperCase().isIn(SECTIONS).withMessage('Choose a valid section'),
    body('deadline').optional({ values: 'falsy' }).isISO8601().toDate(),
    safeUrl('image'),
    body('attachments').optional().isArray({ max: 5 }),
    body('attachments.*.url')
      .optional()
      .isString()
      .custom((v) => (v.startsWith('/uploads/') && insideUploads(v)) || /^https:\/\//.test(v)),
    validate,
  ];
};
router.get('/announcements', ann.listAnnouncements);
router.post('/announcements', writeLimiter, ...announcementRules(), ann.createAnnouncement);
router.put('/announcements/:id', idParam('id'), ...announcementRules(true), ann.updateAnnouncement);
router.delete('/announcements/:id', idParam('id'), ann.deleteAnnouncement);
router.patch('/announcements/:id/pin', idParam('id'), authorize('admin', 'principal', 'faculty', 'hod'), ann.togglePin);

// ── Student achievements ───────────────────────────────────────────
// Only the Principal and HODs post (HOD: own department, enforced in the
// controller). Everyone but wardens/security can read; Admin moderates.
const achievementRules = (optional = false) => {
  const o = (chain) => (optional ? chain.optional() : chain);
  return [
    o(body('title')).trim().isLength({ min: 3, max: 160 }).withMessage('Title must be 3–160 characters'),
    o(body('description')).trim().isLength({ min: 10, max: 3000 }).withMessage('Description must be 10–3000 characters'),
    o(body('category')).isIn(ACHIEVEMENT_CATEGORIES).withMessage('Choose a valid category'),
    o(body('level')).isIn(ACHIEVEMENT_LEVELS).withMessage('Choose a valid level'),
    body('position').optional({ values: 'falsy' }).isIn(ACHIEVEMENT_POSITIONS),
    body('eventName').optional({ values: 'falsy' }).trim().isLength({ max: 160 }),
    body('organizer').optional({ values: 'falsy' }).trim().isLength({ max: 160 }),
    o(body('achievedOn')).isISO8601().withMessage('Enter a valid achievement date'),
    body('externalLink')
      .optional({ values: 'falsy' })
      .trim()
      .isURL({ protocols: ['http', 'https'], require_protocol: true })
      .withMessage('The link must start with http:// or https://'),
    o(body('students')).isArray({ min: 1, max: 20 }).withMessage('Select 1–20 students'),
    body('students.*').isMongoId().withMessage('Invalid student'),
    body('images').optional().isArray({ max: 5 }).withMessage('You can add at most 5 images'),
    body('images.*.url')
      .optional()
      .isString()
      .custom((v) => (v.startsWith('/uploads/') && insideUploads(v)) || /^https:\/\//.test(v))
      .withMessage('Invalid image'),
    body('images.*.mimeType')
      .optional()
      .isIn(['image/jpeg', 'image/png', 'image/webp'])
      .withMessage('Images must be JPG, PNG or WebP'),
    validate,
  ];
};
const achievementViewers = authorize(...ACHIEVEMENT_VIEW_ROLES);
router.get('/achievements', achievementViewers, achievements.listAchievements);
router.get('/achievements/dashboard', achievementViewers, achievements.dashboardAchievements);
router.get('/achievements/students', authorize(...ACHIEVEMENT_POST_ROLES), achievements.searchStudents);
router.get('/achievements/stats', authorize(...ACHIEVEMENT_STATS_ROLES), achievements.achievementStats);
router.get(
  '/achievements/export',
  authorize(...ACHIEVEMENT_STATS_ROLES),
  query('format').optional({ values: 'falsy' }).isIn(['csv', 'pdf']),
  validate,
  achievements.exportAchievements
);
router.get('/achievements/student/:id', achievementViewers, idParam('id'), achievements.studentAchievements);
router.post('/achievements', authorize(...ACHIEVEMENT_POST_ROLES), writeLimiter, ...achievementRules(), achievements.createAchievement);
router.get('/achievements/:id', achievementViewers, idParam('id'), achievements.getAchievement);
router.put('/achievements/:id', authorize(...ACHIEVEMENT_POST_ROLES), writeLimiter, idParam('id'), ...achievementRules(true), achievements.updateAchievement);
router.delete('/achievements/:id', authorize(...ACHIEVEMENT_POST_ROLES, ...ACHIEVEMENT_MODERATE_ROLES), writeLimiter, idParam('id'), achievements.deleteAchievement);
router.post('/achievements/:id/restore', authorize(...ACHIEVEMENT_MODERATE_ROLES), idParam('id'), achievements.restoreAchievement);
router.patch('/achievements/:id/feature', authorize(...ACHIEVEMENT_POST_ROLES), idParam('id'), achievements.toggleFeatured);
router.post('/achievements/:id/congratulate', achievementViewers, writeLimiter, idParam('id'), achievements.congratulate);
router.post(
  '/achievements/:id/hide-request',
  authorize(...STUDENT_ROLES),
  writeLimiter,
  idParam('id'),
  body('reason').optional({ values: 'falsy' }).trim().isLength({ max: 300 }),
  validate,
  achievements.requestHide
);
router.patch(
  '/achievements/:id/hide-request/:reqId',
  authorize(...ACHIEVEMENT_POST_ROLES),
  idParam('id', 'reqId'),
  body('action').isIn(['approve', 'reject']),
  validate,
  achievements.resolveHideRequest
);

// ── Discussions ────────────────────────────────────────────────────
router.get('/discussions', disc.listDiscussions);
router.post(
  '/discussions',
  writeLimiter,
  body('title').trim().isLength({ min: 5, max: 160 }).withMessage('Title must be 5–160 characters'),
  body('body').trim().isLength({ min: 10, max: 5000 }).withMessage('Please add a bit more detail (10+ characters)'),
  body('category').optional().isIn(DISCUSSION_CATEGORIES),
  body('club').optional({ values: 'falsy' }).custom(singleValue).bail().isMongoId(),
  tagArray('tags'),
  validate,
  disc.createDiscussion
);
router.get('/discussions/:id', idParam('id'), disc.getDiscussion);
router.put(
  '/discussions/:id',
  idParam('id'),
  body('title').optional().trim().isLength({ min: 5, max: 160 }),
  body('body').optional().trim().isLength({ min: 10, max: 5000 }),
  body('category').optional().isIn(DISCUSSION_CATEGORIES),
  tagArray('tags'),
  validate,
  disc.updateDiscussion
);
router.delete('/discussions/:id', idParam('id'), disc.deleteDiscussion);
router.post(
  '/discussions/:id/replies',
  writeLimiter,
  idParam('id'),
  body('body').trim().isLength({ min: 1, max: 3000 }).withMessage('Reply cannot be empty'),
  validate,
  disc.addReply
);
router.delete('/discussions/:id/replies/:replyId', idParam('id', 'replyId'), disc.deleteReply);
router.post('/discussions/:id/upvote', idParam('id'), disc.toggleUpvote);
router.post('/discussions/:id/replies/:replyId/upvote', idParam('id', 'replyId'), disc.toggleReplyUpvote);
router.patch(
  '/discussions/:id/moderate/:action',
  idParam('id'),
  authorize('admin', 'faculty', 'hod'),
  (req, res, next) => (['lock', 'pin', 'hide'].includes(req.params.action) ? next() : res.status(404).end()),
  disc.moderateDiscussion
);

// ── Reports / moderation ───────────────────────────────────────────
router.post(
  '/reports',
  writeLimiter,
  body('targetType').isIn(REPORT_TARGETS),
  body('targetId').custom(singleValue).bail().isMongoId(),
  body('replyId').optional({ values: 'falsy' }).custom(singleValue).bail().isMongoId(),
  body('reason').isIn(REPORT_REASONS),
  body('details').optional().trim().isLength({ max: 500 }),
  validate,
  reports.createReport
);
router.get('/reports', authorize('admin', 'faculty', 'hod', 'principal'), reports.listReports);
router.patch(
  '/reports/:id',
  idParam('id'),
  authorize('admin', 'faculty', 'hod'),
  body('action').isIn(REPORT_ACTIONS),
  body('note').optional().trim().isLength({ max: 500 }),
  validate,
  reports.resolveReport
);

// ── Notifications ──────────────────────────────────────────────────
router.get('/notifications/preferences', notes.getPreferences);
router.put(
  '/notifications/preferences',
  writeLimiter,
  body('disabled').optional().isArray({ max: 20 }),
  body('disabled.*').optional().isString().isLength({ max: 40 }),
  body('reminderMinutes').optional().isIn(REMINDER_MINUTES.map(String).concat(REMINDER_MINUTES)).withMessage('Choose 5, 10, 15, 20 or 30 minutes'),
  validate,
  notes.updatePreferences
);
// Native Android app: FCM device tokens, bound to the caller's own account and session.
router.post(
  '/devices',
  writeLimiter,
  body('token').isString().trim().isLength({ min: 20, max: 4096 }).matches(/^[\w:\-.]+$/).withMessage('Invalid device token'),
  body('deviceName').optional().isString().trim().isLength({ max: 80 }),
  body('appVersion').optional().isString().trim().isLength({ max: 40 }),
  validate,
  notes.registerDevice
);
router.delete('/devices', body('token').isString().isLength({ max: 4096 }), validate, notes.unregisterDevice);
router.get('/notifications', notes.listNotifications);
router.patch('/notifications/read-all', notes.markAllRead);
router.patch('/notifications/:id/read', idParam('id'), notes.markRead);
router.delete('/notifications/:id', idParam('id'), notes.deleteNotification);

// ── Admin ──────────────────────────────────────────────────────────
router.get('/admin/analytics', authorize('admin', 'faculty', 'hod', 'principal'), admin.analytics);
router.get('/admin/users', authorize('admin', SUPER_ADMIN_ROLE), admin.listUsers);
// An Admin or IT support role can never be given from the Users page (the
// validators below refuse it). Record the attempt so it is alerted on.
function flagAdminRoleAttempt(req, _res, next) {
  const role = req.body?.role;
  if (role === 'admin' || role === SUPER_ADMIN_ROLE) {
    logAudit(req, 'PRIVILEGE_ESCALATION_BLOCKED', { outcome: 'denied', reason: 'admin_role_via_user_form', details: { role, via: req.method === 'POST' ? 'user_create' : 'user_update' } });
  }
  next();
}
router.post(
  '/admin/users',
  writeLimiter,
  authorize('admin', SUPER_ADMIN_ROLE),
  body('name').trim().isLength({ min: 2, max: 80 }).withMessage('Name must be 2–80 characters'),
  body('title').optional({ values: 'falsy' }).isIn(TITLES).withMessage('Choose Ms, Mr or Dr'),
  body('gender').optional({ values: 'falsy' }).isIn(GENDERS).withMessage('Choose a gender'),
  body('email').trim().isEmail().withMessage('Enter a valid college email').normalizeEmail({ gmail_remove_dots: false }),
  password('password'),
  // Admin and IT support accounts are created by IT support only.
  flagAdminRoleAttempt,
  body('role').isIn(ADMIN_ASSIGNABLE_ROLES).withMessage('Choose a role'),
  // Student / club admin.
  body('rollNo')
    .if(isStudentRole)
    .trim()
    .isLength({ min: 1, max: 30 })
    .withMessage('Roll number is required'),
  // A student belongs to exactly one class: department + year + section + semester.
  body('department').if(isStudentRole).isIn(DEPARTMENTS).withMessage('Choose a valid department'),
  body('year').if(isStudentRole).isIn(ACADEMIC_YEARS).withMessage('Year is required (1–4)').toInt(),
  body('section').if(isStudentRole).trim().toUpperCase().isIn(SECTIONS).withMessage('Section is required'),
  body('semester')
    .if(isStudentRole)
    .optional({ values: 'falsy' })
    .isIn(SEMESTERS)
    .withMessage('Semester must be 1–8')
    .bail()
    .custom((s, { req }) => yearOfSemester(s) === Number(req.body.year))
    .withMessage('That semester does not belong to the selected year')
    .toInt(),
  // Faculty: the year(s) and section(s) they handle — both multi-select.
  body('department').if(isFacultyRole).isIn(DEPARTMENTS).withMessage('Choose a valid department'),
  ...teachingScopeRules(true),
  ...inChargeRules({ create: true }),
  body('stayType')
    .if((_v, { req }) => ['student', 'club_admin'].includes(req.body.role))
    .isIn(STAY_TYPES)
    .withMessage('Select hosteler or day scholar'),
  mobile10(body('parentPhone').if(isStudentRole), "Parent's mobile number")
    .bail()
    .custom((parent, { req }) => {
      if (!parent || !req.body.phone) return true;
      const p1 = normalizePhoneDigits(req.body.phone);
      const p2 = normalizePhoneDigits(parent);
      if (p1 && p2 && p1 === p2) {
        throw new Error('Student mobile number and parent mobile number cannot be the same');
      }
      return true;
    })
    .withMessage('Student mobile number and parent mobile number cannot be the same'),
  // Faculty / HOD / Principal / Admin.
  body('employeeId')
    .if((_v, { req }) => STAFF_ROLES.includes(req.body.role))
    .trim()
    .isLength({ min: 1, max: 30 })
    .withMessage('Employee ID is required'),
  // Everyone except Principal and Security needs a department on file.
  body('department')
    .if((_v, { req }) => !NO_DEPARTMENT_ROLES.includes(req.body.role))
    .trim()
    .isLength({ min: 1, max: 80 })
    .withMessage('Department is required'),
  // Staff "class in charge" section, optional.
  body('section').if((_v, { req }) => !isStudentRole(_v, { req })).optional({ values: 'falsy' }).trim().toUpperCase().isIn(SECTIONS).withMessage('Choose a valid section'),
  // Every role: exactly 10 digits (optional).
  mobile10(body('phone').if(isStudentRole).optional({ values: 'falsy' }), 'Student mobile number'),
  mobile10(body('phone').if((_v, { req }) => !isStudentRole(_v, { req })).optional({ values: 'falsy' }), 'Mobile number'),
  // Policy Assignment: "none" (role access only, the default) or "custom"
  // (additional policies, checked against the caller's authority in the controller).
  body('policyMode').optional().isIn(POLICY_MODES).withMessage('Choose a policy option'),
  body('policies').optional().isArray({ max: 40 }).withMessage('Policies must be a list'),
  validate,
  // IT support adding policies re-enters its password, as in the Policies dialog.
  (req, res, next) => (req.user.role === SUPER_ADMIN_ROLE && req.body.policyMode === 'custom' ? requireRecentReauth(req, res, next) : next()),
  admin.createUser
);
router.patch(
  '/admin/users/:id',
  idParam('id'),
  authorize('admin', SUPER_ADMIN_ROLE),
  body('name').optional().isString().trim().isLength({ min: 2, max: 80 }).withMessage('Name must be 2–80 characters'),
  body('email').optional().isString().trim().isEmail().withMessage('Enter a valid college email').normalizeEmail({ gmail_remove_dots: false }),
  body('title').optional().isIn(TITLES).withMessage('Choose Ms, Mr or Dr'),
  body('gender').optional().isIn(GENDERS).withMessage('Choose a gender'),
  flagAdminRoleAttempt,
  body('role').optional().isIn(ADMIN_ASSIGNABLE_ROLES).withMessage('That role cannot be assigned here'),
  body('isActive').optional().isBoolean(),
  body('department').optional({ values: 'null' }).trim().isLength({ max: 80 }),
  body('year').optional({ values: 'falsy' }).isIn(ACADEMIC_YEARS).withMessage('Year must be 1–4').toInt(),
  body('section').optional({ values: 'falsy' }).trim().toUpperCase().isIn(SECTIONS).withMessage('Choose a valid section'),
  body('semester').optional({ values: 'falsy' }).isIn(SEMESTERS).withMessage('Semester must be 1–8').toInt(),
  ...teachingScopeRules(false),
  ...inChargeRules({ create: false }),
  body('rollNo').optional({ values: 'null' }).trim().isLength({ max: 30 }),
  body('employeeId').optional({ values: 'null' }).trim().isLength({ max: 30 }),
  body('stayType').optional({ values: 'null' }).isIn(STAY_TYPES),
  // Every role: 10 digits; an empty value clears the number.
  mobile10(body('phone').optional({ values: 'falsy' }), 'Mobile number'),
  mobile10(body('parentPhone').optional({ values: 'falsy' }), "Parent's mobile number"),
  validate,
  admin.updateUser
);
router.delete('/admin/users/:id', idParam('id'), authorize('admin', SUPER_ADMIN_ROLE), admin.deleteUser);
router.get('/admin/activity', authorize('admin', SUPER_ADMIN_ROLE), admin.listActivity);

// ── Admin → module policies ────────────────────────────────────────
// Own effective permissions (drives which admin pages the UI shows).
router.get('/admin/my-policies', authorize('admin', SUPER_ADMIN_ROLE, ...STAFF_GRANT_ROLES), (req, res) => {
  res.set('Cache-Control', 'no-store');
  // Staff accounts: their additional policies only (what was added to their role).
  if (isStaffGrantee(req.user)) {
    return res.json({
      policyManaged: false,
      staffGrants: true,
      policies: (req.user.policies || []).filter((p) => p.actions.some((a) => staffHolds(req.user, p.module, a))),
      delegation: effectiveDelegation(req.user),
      catalogue: staffCatalogue(),
    });
  }
  const managed = isPolicyManaged(req.user);
  res.json({
    policyManaged: managed,
    policies: managed ? Object.keys(POLICY_CATALOGUE).map((m) => grantFor(req.user, m)).filter(Boolean) : null,
    // Roles it may create / assign and what it may delegate (null for legacy admins).
    delegation: managed || req.user.role === SUPER_ADMIN_ROLE ? effectiveDelegation(req.user) : null,
    catalogue: POLICY_CATALOGUE,
    // Dashboard modules this account may see and use (one checkbox each).
    modules: adminModulesFor(req.user),
    // What staff accounts may receive as additional policies (User Creation → Add Policies).
    staffCatalogue: staffCatalogue(),
  });
});
// The signed-in account's dashboard modules, read live from its policies on
// every request (protect loads the user fresh; no-store). `modules` is the
// list of module keys a policy-managed Admin may see and use, every module for
// a legacy Admin, and null for every other role (their role decides).
router.get('/account/modules', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({
    role: req.user.role,
    policyManaged: isPolicyManaged(req.user),
    modules: adminModulesFor(req.user),
    sections: ADMIN_MODULE_SECTIONS,
    catalogue: ADMIN_MODULES.map(({ key, label, section, nav }) => ({ key, label, section, nav })),
  });
});
// One account's policies, as far as the caller may see and change them:
// Admin targets (module policies) and staff targets (additional policies).
router.get('/admin/users/:id/policies', idParam('id'), authorize('admin', SUPER_ADMIN_ROLE), validate, async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json(await policyView(req.user, req.params.id));
  } catch (err) {
    next(err);
  }
});
// IT support changing a staff account's policies re-enters its password
// (as for Admin policies); Admins are limited by their own authority instead.
const reauthIfSuperAdmin = (req, res, next) => (req.user?.role === SUPER_ADMIN_ROLE ? requireRecentReauth(req, res, next) : next());
// Admins this admin may assign policies to, showing only what it may delegate.
router.get('/admin/policy-targets', authorize('admin'), async (req, res, next) => {
  try {
    if (!isPolicyManaged(req.user)) throw new ApiError(403, 'Admin policies are managed by IT support');
    res.set('Cache-Control', 'no-store');
    res.json({ items: await listPolicyTargets(req.user) });
  } catch (err) {
    next(err);
  }
});
// Delegated policy assignment: a policy-managed admin holding
// user_management.policies, only within its own authority (services/adminPolicies.js).
router.put(
  '/admin/users/:id/policies',
  idParam('id'),
  authorize('admin', SUPER_ADMIN_ROLE),
  reauthIfSuperAdmin,
  writeLimiter,
  body('policies').isArray({ max: 40 }).withMessage('Policies must be a list'),
  body('merge').optional().isBoolean().withMessage('merge must be true or false').toBoolean(),
  validate,
  async (req, res, next) => {
    try {
      const updated = await applyPolicies(req, req.params.id, req.body.policies, { merge: req.body.merge === true });
      res.json({ _id: updated._id, policyManaged: updated.policyManaged, policies: updated.policies });
    } catch (err) {
      next(err);
    }
  }
);

// ── Admin → Role Assignments & Class In-Charge (Admin only) ───────
router.get('/admin/role-assignments/overview', authorize('admin', SUPER_ADMIN_ROLE), roleAssignment.getRoleAssignmentsOverview);
router.post(
  '/admin/role-assignments/assign-class-in-charge',
  authorize('admin', SUPER_ADMIN_ROLE),
  body('facultyId').custom(singleValue).bail().isMongoId().withMessage('Valid faculty ID required'),
  body('department').isIn(DEPARTMENTS).withMessage('Valid department required'),
  body('year').isIn(ACADEMIC_YEARS).withMessage('Valid year (1–4) required').toInt(),
  body('section').trim().toUpperCase().isIn(SECTIONS).withMessage('Valid section required'),
  body('semester').isIn(SEMESTERS).withMessage('Valid semester (1–8) required').toInt(),
  validate,
  roleAssignment.assignClassInCharge
);
router.post(
  '/admin/role-assignments/swap-class-in-charge',
  authorize('admin', SUPER_ADMIN_ROLE),
  body('faculty1Id').custom(singleValue).bail().isMongoId().withMessage('Valid faculty 1 ID required'),
  body('faculty2Id').custom(singleValue).bail().isMongoId().withMessage('Valid faculty 2 ID required'),
  validate,
  roleAssignment.swapClassInCharge
);
router.post(
  '/admin/role-assignments/unassign-class-in-charge',
  authorize('admin', SUPER_ADMIN_ROLE),
  body('facultyId').custom(singleValue).bail().isMongoId().withMessage('Valid faculty ID required'),
  validate,
  roleAssignment.unassignClassInCharge
);
router.post(
  '/admin/role-assignments/set-hod',
  authorize('admin', SUPER_ADMIN_ROLE),
  body('department').isIn(DEPARTMENTS).withMessage('Valid department required'),
  body('facultyId').custom(singleValue).bail().isMongoId().withMessage('Valid faculty ID required'),
  validate,
  roleAssignment.setDepartmentHod
);
router.post(
  '/admin/role-assignments/demote-hod',
  authorize('admin', SUPER_ADMIN_ROLE),
  body('hodId').custom(singleValue).bail().isMongoId().withMessage('Valid HOD ID required'),
  validate,
  roleAssignment.demoteDepartmentHod
);

// ── Admin → Security & Logs (Admin only, read-only) ────────────────
const securityRangeRules = [
  query('range').optional().isIn(['today', 'yesterday', '7d', '30d', 'custom', 'all']).withMessage('Unknown date range'),
  query('from').optional().isISO8601({ strict: true }).withMessage('Invalid "from" date'),
  query('to').optional().isISO8601({ strict: true }).withMessage('Invalid "to" date'),
];
const securitySearch = query('q').optional().isString().trim().isLength({ max: 64 });
router.get('/admin/security/summary', authorize('admin'), security.securitySummary);
router.get(
  '/admin/security/logs',
  authorize('admin'),
  securitySearch,
  query('event').optional().isIn(SECURITY_EVENTS).withMessage('Unknown event'),
  query('role').optional().isIn(ROLES).withMessage('Unknown role'),
  query('success').optional().isIn(['true', 'false']),
  query('client').optional().isIn(['web', 'mobile', 'system']),
  ...securityRangeRules,
  validate,
  security.listSecurityLogs
);
// Parent-OTP cards moved to the console: GET /console/security/otps
// (routes/superAdminRoutes.js). Admins no longer see OTP status.

// ── Class In-Charge: students of their own class ───────────────────
// Faculty only; the class always comes from the faculty's own account and
// the controller refuses any other department / year / section / semester.
router.get('/class-students', authorize('faculty'), account.listClassStudents);
router.post(
  '/class-students',
  authorize('faculty'),
  writeLimiter,
  body('name').isString().trim().isLength({ min: 2, max: 80 }).withMessage('Name must be 2–80 characters'),
  body('email').isString().trim().isEmail().withMessage('Enter a valid college email').normalizeEmail({ gmail_remove_dots: false }),
  password('password'),
  body('rollNo').isString().trim().isLength({ min: 1, max: 30 }).withMessage('Roll number is required').toUpperCase(),
  body('stayType').isIn(STAY_TYPES).withMessage('Select hosteler or day scholar'),
  body('title').isIn(STUDENT_TITLES).withMessage('Choose Mr or Ms'),
  body('gender').isIn(GENDERS).withMessage('Choose Male or Female'),
  mobile10(body('parentPhone'), "Parent's mobile number")
    .bail()
    .custom((parent, { req }) => {
      if (!parent || !req.body.phone) return true;
      const p1 = normalizePhoneDigits(req.body.phone);
      const p2 = normalizePhoneDigits(parent);
      if (p1 && p2 && p1 === p2) {
        throw new Error('Student mobile number and parent mobile number cannot be the same');
      }
      return true;
    })
    .withMessage('Student mobile number and parent mobile number cannot be the same'),
  mobile10(body('phone').optional({ values: 'falsy' }), 'Student mobile number'),
  validate,
  account.createClassStudent
);
// Class In-Charge: read and edit one student of their own class. Department is
// never changed here; any other class, role or field is refused or ignored.
router.get('/class-students/:id', idParam('id'), authorize('faculty'), account.getClassStudent);
router.patch(
  '/class-students/:id',
  idParam('id'),
  authorize('faculty'),
  writeLimiter,
  body('name').optional().isString().trim().isLength({ min: 2, max: 80 }).withMessage('Name must be 2–80 characters'),
  body('email').optional().isString().trim().isEmail().withMessage('Enter a valid college email').normalizeEmail({ gmail_remove_dots: false }),
  body('rollNo').optional().isString().trim().isLength({ min: 1, max: 30 }).withMessage('Roll number is required').toUpperCase(),
  body('stayType').optional().isIn(STAY_TYPES).withMessage('Select hosteler or day scholar'),
  body('title').optional().isIn(STUDENT_TITLES).withMessage('Choose Mr or Ms'),
  body('gender').optional().isIn(GENDERS).withMessage('Choose Male or Female'),
  mobile10(body('parentPhone').optional(), "Parent's mobile number"),
  // Empty clears the student's own mobile; anything else must be 10 digits.
  mobile10(body('phone').optional({ values: 'falsy' }), 'Student mobile number'),
  body('year').optional().isIn(ACADEMIC_YEARS).withMessage('Year must be 1–4').toInt(),
  body('section').optional().isString().trim().toUpperCase().isIn(SECTIONS).withMessage('Choose a valid section'),
  body('semester').optional().isIn(SEMESTERS).withMessage('Semester must be 1–8').toInt(),
  body('department').optional().isString().isLength({ max: 80 }),
  validate,
  account.updateClassStudent
);

// ── Authorized password reset (no current password) ────────────────
// Admin: any non-admin account. Faculty: students of their own Class
// In-Charge class only. Enforced in the controller; other roles get 403.
router.post(
  '/users/:id/reset-password',
  idParam('id'),
  account.passwordResetRoles,
  writeLimiter,
  password('newPassword'),
  body('confirmPassword').custom((v, { req }) => v === req.body.newPassword).withMessage('Passwords do not match'),
  body('reason').optional({ values: 'falsy' }).isString().trim().isLength({ max: 200 }),
  validate,
  account.resetUserPassword
);

// ════════════════════════════════════════════════════════════════════
//  NEW FEATURE ROUTES
// ════════════════════════════════════════════════════════════════════

// ── Chat ───────────────────────────────────────────────────────────
// Can act: mark attendance, review corrections/gate passes, verify at the gate.
// HOD acts across their whole department (enforced inside each controller).
const STAFF = ['admin', 'faculty', 'hod'];
// Read-only staff views. Principal sees every dashboard but cannot mark/review/verify.
const STAFF_VIEW = [...STAFF, 'principal'];

router.get('/chat/conversations', query('search').optional().isString().isLength({ max: 64 }), validate, chat.listConversations);
router.get('/chat/unread', chat.getUnreadTotal);
router.get('/chat/search', query('q').optional().isString().isLength({ max: 64 }), validate, chat.searchMessages);
router.get('/chat/users/online', chat.getOnlineUsers);
router.get('/chat/requests', query('status').optional().isIn(['pending', 'all']), validate, chat.listGroupRequests);
// HOD group requests are approved by the principal; an admin reviews any
// request (faculty requests included). The controller enforces which.
router.patch(
  '/chat/requests/:id',
  idParam('id'),
  authorize('admin', 'principal'),
  body('action').isIn(['approve', 'reject']).withMessage('Choose approve or reject'),
  body('reason').optional().trim().isLength({ max: 300 }),
  validate,
  chat.reviewGroupRequest
);
router.post(
  '/chat/conversations',
  writeLimiter,
  body('type').optional().isIn(CONVERSATION_TYPES),
  body('participantIds').isArray({ min: 1, max: 100 }).withMessage('Choose who to chat with'),
  body('participantIds.*').isMongoId(),
  body('name').optional().trim().isLength({ max: 100 }),
  body('description').optional().trim().isLength({ max: 300 }),
  // HOD groups: Custom / Academics / Faculty, and why it is needed (for the principal).
  body('category').optional({ values: 'falsy' }).isIn(GROUP_CATEGORIES).withMessage('Choose Custom, Academics or Faculty'),
  body('reason').optional().trim().isLength({ max: 500 }),
  validate,
  chat.createConversation
);
// HOD group builder: every student of one class in the HOD's own department.
router.get(
  '/chat/group-class',
  authorize('hod', 'admin'),
  query('year').isIn(ACADEMIC_YEARS).withMessage('Choose a year'),
  query('section').trim().toUpperCase().isIn(SECTIONS).withMessage('Choose a section'),
  query('department').optional().trim().isLength({ max: 80 }),
  validate,
  chat.groupClassStudents
);
router.get('/chat/conversations/:id', idParam('id'), chat.getConversation);
// End-to-end encrypted chat: this device's public key, and a conversation's keys (docs/05-technical-reference/chat-e2e.md).
router.post(
  '/chat/e2e/devices',
  writeLimiter,
  body('publicKey').isString().isLength({ min: 40, max: 200 }),
  body('platform').isIn(['web', 'android', 'ios']),
  validate,
  chat.registerChatDevice
);
router.get('/chat/e2e/devices', chat.listChatDevices);
router.delete('/chat/e2e/devices/:deviceId', param('deviceId').isUUID(), validate, chat.revokeChatDevice);
router.get('/chat/conversations/:id/e2e-keys', idParam('id'), chat.getConversationKeys);
// Rename / delete a group — its group admin (the creator) only.
router.patch(
  '/chat/conversations/:id',
  idParam('id'),
  body('name').optional().trim().isLength({ min: 2, max: 100 }),
  body('description').optional().trim().isLength({ max: 300 }),
  validate,
  chat.updateGroup
);
router.delete('/chat/conversations/:id', idParam('id'), chat.deleteGroup);
router.get(
  '/chat/conversations/:id/messages',
  idParam('id'),
  query('q').optional().isString().isLength({ max: 64 }),
  query('before').optional().isISO8601(),
  query('beforeId').optional().isMongoId(),
  validate,
  chat.getMessages
);
router.post(
  '/chat/conversations/:id/messages',
  writeLimiter,
  idParam('id'),
  // Either end-to-end encrypted (`e2e`, checked in services/chatE2e.js) or plain `body`.
  body('e2e').optional().isObject(),
  body('body').if(body('e2e').not().exists()).trim().isLength({ min: 1, max: 5000 }).withMessage('Message cannot be empty'),
  body('replyTo').optional({ values: 'falsy' }).custom(singleValue).bail().isMongoId(),
  body('attachment.url')
    .optional({ values: 'falsy' })
    .custom((v) => (String(v).startsWith('/uploads/') && insideUploads(String(v))) || /^https:\/\//.test(v))
    .withMessage('Attachments must be uploaded files'),
  body('attachment.name').optional().trim().isLength({ max: 200 }),
  body('attachment.mimeType').optional().trim().isLength({ max: 50 }),
  body('attachment.size').optional().isInt({ min: 0 }).toInt(),
  validate,
  chat.sendMessage
);
router.delete('/chat/conversations/:id/messages/:msgId', idParam('id', 'msgId'), chat.deleteMessage);
router.get('/chat/conversations/:id/messages/:msgId', idParam('id', 'msgId'), chat.getMessage);
router.post('/chat/conversations/:id/delivered',
  chatReceiptLimiter, idParam('id'),
  body('messageIds').isArray({ min: 1, max: 100 }),
  body('messageIds.*').isString().bail().isMongoId(), validate, chat.deliverMessages);
router.patch(
  '/chat/conversations/:id/messages/:msgId',
  writeLimiter,
  idParam('id', 'msgId'),
  body('e2e').optional().isObject(),
  body('body').if(body('e2e').not().exists()).trim().isLength({ min: 1, max: 5000 }).withMessage('Message cannot be empty'),
  validate,
  chat.editMessage
);
router.patch('/chat/conversations/:id/messages/:msgId/pin', idParam('id', 'msgId'), chat.togglePinMessage);
router.patch('/chat/conversations/:id/read', chatReceiptLimiter, idParam('id'), body('throughMessageId').optional().isString().bail().isMongoId(), validate, chat.markRead);
router.post(
  '/chat/conversations/:id/members',
  idParam('id'),
  body('userIds').isArray({ min: 1, max: 50 }),
  body('userIds.*').isMongoId(),
  validate,
  chat.addMembers
);
router.delete('/chat/conversations/:id/members/:userId', idParam('id', 'userId'), chat.removeMember);
router.patch('/chat/conversations/:id/admins/:userId', idParam('id', 'userId'), chat.toggleGroupAdmin);
router.patch('/chat/conversations/:id/admins', idParam('id'), body('userId').custom(singleValue).bail().isMongoId(), validate, chat.toggleGroupAdmin);

// ── Attendance ─────────────────────────────────────────────────────
const dateField = (field, where = body) =>
  where(field).matches(/^\d{4}-\d{2}-\d{2}/).withMessage('Valid date required (YYYY-MM-DD)');
const rangeQuery = [
  query('range').optional().isIn(['day', 'week', 'month', 'semester', 'all', 'custom']),
  query('from').optional({ values: 'falsy' }).isISO8601(),
  query('to').optional({ values: 'falsy' }).isISO8601(),
  query('groupBy').optional().isIn(['day', 'week', 'month']),
];

// A class is identified either by its timetable period (`slotId` — required
// for faculty, whose date/time then come from the server) or, for HOD/admin
// edits, by subject + date + period + section.
const bySlot = (src) => (_v, { req }) => Boolean(req[src].slotId);
router.get('/attendance/my-periods', authorize('faculty', 'hod', 'admin'), attendance.getMyPeriods);
// College-wide attendance flow (period-wise / day-wise): every signed-in user
// can read it (screens adapt); only the Principal changes it.
router.get('/attendance/flow', attendance.getAttendanceFlow);
router.put(
  '/attendance/flow',
  writeLimiter,
  authorize('principal'),
  body('flow').isIn(['period', 'day']).withMessage('Choose period-wise or day-wise attendance'),
  validate,
  attendance.setAttendanceFlow
);
router.get(
  '/attendance/roster',
  authorize(...STAFF),
  query('slotId').optional().isMongoId(),
  query('subjectId').if((v, meta) => !bySlot('query')(v, meta)).isMongoId().withMessage('Subject is required'),
  dateField('date', query).optional(),
  query('period').if((v, meta) => !bySlot('query')(v, meta)).isInt({ min: 1, max: 12 }).withMessage('Period is required'),
  query('section').optional().trim().isLength({ max: 10 }),
  validate,
  attendance.getRoster
);
router.post(
  '/attendance/mark',
  writeLimiter,
  authorize(...STAFF),
  body('slotId').optional().custom(singleValue).bail().isMongoId(),
  body('subjectId').if((v, meta) => !bySlot('body')(v, meta)).custom(singleValue).bail().isMongoId().withMessage('Subject is required'),
  dateField('date').optional(),
  body('period').if((v, meta) => !bySlot('body')(v, meta)).isInt({ min: 1, max: 12 }).toInt(),
  body('section').optional().trim().isLength({ max: 10 }),
  body('records').isArray({ min: 1, max: 300 }).withMessage('Records are required'),
  body('records.*.student').custom(singleValue).bail().isMongoId(),
  // "od" is what the roster shows for a student on approved OD / at an event,
  // so the apps send it back; the controller accepts it only for such students.
  body('records.*.status').isIn([...ATTENDANCE_STATUSES, 'od']),
  validate,
  attendance.markAttendance
);
router.get('/attendance/my', ...rangeQuery, query('semester').optional().isInt({ min: 1, max: 12 }), validate, attendance.getMyAttendance);
router.get('/attendance/records', ...rangeQuery, query('semester').optional().isInt({ min: 1, max: 12 }), validate, attendance.getAttendanceRecords);
router.get('/attendance/trends', ...rangeQuery, validate, attendance.getAttendanceTrends);
router.get('/attendance/sessions', authorize(...ATTENDANCE_VIEW_ROLES), ...rangeQuery, validate, attendance.listSessions);
router.get(
  '/attendance/low',
  authorize(...ATTENDANCE_VIEW_ROLES),
  ...rangeQuery,
  query('year').optional({ values: 'falsy' }).isInt({ min: 1, max: 4 }).withMessage('Unknown year'),
  query('q').optional({ values: 'falsy' }).isString().isLength({ max: 60 }),
  validate,
  attendance.getLowAttendance
);
router.post(
  '/attendance/notify/:id',
  idParam('id'),
  authorize('admin', 'hod', 'faculty'),
  body('message').optional({ values: 'falsy' }).isString().trim().isLength({ max: 500 }).withMessage('Message must be at most 500 characters'),
  validate,
  attendance.notifyStudentLowAttendance
);
router.get('/attendance/student/:id', idParam('id'), authorize(...ATTENDANCE_VIEW_ROLES), ...rangeQuery, validate, attendance.getStudentAttendance);
router.get('/attendance/subject/:subjectId', idParam('subjectId'), authorize(...ATTENDANCE_VIEW_ROLES), ...rangeQuery, validate, attendance.getSubjectAttendance);
router.get('/attendance/section', authorize(...ATTENDANCE_VIEW_ROLES), ...rangeQuery, validate, attendance.getSectionAttendance);

// "My Classes": attendance for a class the signed-in faculty member actually
// handles. The subject/section lists come from their teaching assignments and
// the backend re-checks the pair on every read.
router.get('/attendance/my-classes/options', authorize('faculty'), attendance.getMyClassOptions);
// "Our Class": the complete attendance of the faculty member's Class In-Charge
// class — no subject chosen; the class comes from the account.
router.get('/attendance/our-class', authorize('faculty'), ...rangeQuery, validate, attendance.getOurClassAttendance);
// Faculty dashboard cards: their Class In-Charge class today (students, hostelers, below 75%).
router.get('/attendance/our-class/today', authorize('faculty'), attendance.getClassToday);

router.get(
  '/attendance/my-classes',
  authorize('faculty'),
  query('subjectId').isMongoId().withMessage('Subject is required'),
  query('section').optional({ values: 'falsy' }).trim().isLength({ max: 10 }),
  ...rangeQuery,
  validate,
  attendance.getMyClassAttendance
);

// Attendance reports. Faculty are limited to their teaching assignments and an
// HOD to their own department; a period report is refused until the period has
// finished on the server clock. Everything is enforced in the report service.
router.get('/attendance/reports/options', authorize(...ATTENDANCE_VIEW_ROLES), attendance.getReportOptions);
// Registered before /reports/:type so "periods" is never read as a report type.
router.get(
  '/attendance/reports/periods',
  authorize(...ATTENDANCE_VIEW_ROLES),
  query('scope').optional({ values: 'falsy' }).isIn(REPORT_SCOPES),
  query('department').optional({ values: 'falsy' }).trim().isLength({ max: 80 }),
  query('subjectId').optional({ values: 'falsy' }).isMongoId(),
  query('section').optional({ values: 'falsy' }).trim().isLength({ max: 10 }),
  query('year').optional({ values: 'falsy' }).isIn(ACADEMIC_YEARS),
  query('semester').optional({ values: 'falsy' }).isInt({ min: 1, max: 12 }),
  dateField('date', query).optional({ values: 'falsy' }),
  validate,
  attendance.getReportPeriods
);
router.get(
  '/attendance/reports/:type',
  authorize(...ATTENDANCE_VIEW_ROLES),
  param('type').isIn(REPORT_TYPES).withMessage('Unknown report type'),
  query('format').optional({ values: 'falsy' }).isIn(['json', 'pdf']),
  query('department').optional({ values: 'falsy' }).trim().isLength({ max: 80 }),
  query('subjectId').optional({ values: 'falsy' }).isMongoId(),
  query('section').optional({ values: 'falsy' }).trim().isLength({ max: 10 }),
  query('year').optional({ values: 'falsy' }).isIn(ACADEMIC_YEARS),
  query('semester').optional({ values: 'falsy' }).isInt({ min: 1, max: 12 }),
  // A period number, or "all" for every finished period of the date.
  query('period')
    .optional({ values: 'falsy' })
    .custom((v) => v === 'all' || (Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 12))
    .withMessage('Period must be 1–12 or all'),
  // Faculty: "class" = Our Class (Class In-Charge), "handling" = Handling Class.
  query('scope').optional({ values: 'falsy' }).isIn(REPORT_SCOPES).withMessage('Scope must be class or handling'),
  dateField('date', query).optional({ values: 'falsy' }),
  query('from').optional({ values: 'falsy' }).isISO8601(),
  query('to').optional({ values: 'falsy' }).isISO8601(),
  validate,
  attendance.getAttendanceReport
);

// Staff (faculty) attendance report: daily presence and period-wise teaching,
// kept apart. HOD: own department; Principal / Office / college roles: college.
const reportFormat = query('format').optional({ values: 'falsy' }).isIn(['json', 'csv']);
router.get(
  '/attendance/staff-report',
  authorize(...STAFF_REPORT_ROLES),
  ...rangeQuery,
  query('department').optional({ values: 'falsy' }).isString().trim().isLength({ max: 80 }),
  query('faculty').optional({ values: 'falsy' }).isMongoId(),
  query('status').optional({ values: 'falsy' }).isIn(['present', 'absent', 'leave', 'unmarked']),
  reportFormat,
  validate,
  monitor.staffReport
);
// Low-attendance students, subject-wise and overall. HOD: own scope; Office / Principal / college roles: college.
router.get(
  '/attendance/low-monitor',
  authorize(...ATTENDANCE_SUMMARY_ROLES),
  ...rangeQuery,
  query('department').optional({ values: 'falsy' }).isString().trim().isLength({ max: 80 }),
  query('year').optional({ values: 'falsy' }).isIn(ACADEMIC_YEARS.map(String)),
  query('section').optional({ values: 'falsy' }).isString().trim().isLength({ max: 10 }),
  query('semester').optional({ values: 'falsy' }).isInt({ min: 1, max: 12 }),
  query('subjectId').optional({ values: 'falsy' }).isMongoId(),
  query('threshold').optional({ values: 'falsy' }).isInt({ min: 1, max: 100 }),
  query('all').optional({ values: 'falsy' }).isIn(['true', 'false']),
  reportFormat,
  validate,
  monitor.lowAttendanceMonitor
);

// ── Early exits and period cover (substitutes) ──────────────────────
const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;
router.post(
  '/staff/early-exits',
  writeLimiter,
  authorize('faculty', 'hod', 'principal', 'admin'),
  body('reason').isString().trim().isLength({ min: 5, max: 300 }).withMessage('Give the reason (5–300 characters)'),
  body('departureTime').optional({ values: 'falsy' }).matches(HH_MM).withMessage('Departure time must be HH:mm'),
  body('faculty').optional({ values: 'falsy' }).custom(singleValue).bail().isMongoId(),
  validate,
  staff.requestEarlyExit
);
router.get('/staff/early-exits', authorize('faculty', ...STAFF_REPORT_ROLES), dateField('date', query).optional({ values: 'falsy' }), dateField('from', query).optional({ values: 'falsy' }), dateField('to', query).optional({ values: 'falsy' }), validate, staff.listEarlyExits);
router.patch(
  '/staff/early-exits/:id/decision',
  writeLimiter,
  idParam('id'),
  authorize('hod', 'principal', 'admin'),
  body('action').isIn(['approve', 'reject']),
  body('note').optional({ values: 'falsy' }).isString().trim().isLength({ max: 300 }),
  validate,
  staff.decideEarlyExit
);
router.patch('/staff/early-exits/:id/departure', writeLimiter, idParam('id'), authorize('faculty', 'hod', 'principal', 'admin'), staff.recordDeparture);
router.patch('/staff/early-exits/:id/cancel', writeLimiter, idParam('id'), authorize('faculty', 'hod', 'principal', 'admin'), staff.cancelEarlyExit);
router.get('/staff/cover', authorize('hod', 'principal', 'admin'), dateField('date', query).optional({ values: 'falsy' }), query('faculty').optional({ values: 'falsy' }).isMongoId(), validate, staff.listCover);
router.get('/staff/cover/available', authorize('hod', 'principal', 'admin'), query('slotId').isMongoId(), dateField('date', query), validate, staff.availableSubstitutes);
router.post(
  '/staff/cover',
  writeLimiter,
  authorize('hod', 'principal', 'admin'),
  body('slotId').custom(singleValue).bail().isMongoId(),
  dateField('date'),
  body('kind').isIn(['substitute', 'not_conducted', 'pending_verification']),
  body('substitute').if(body('kind').equals('substitute')).custom(singleValue).bail().isMongoId().withMessage('Choose the substitute'),
  body('reason').optional({ values: 'falsy' }).isString().trim().isLength({ max: 300 }),
  validate,
  staff.assignCover
);
router.delete('/staff/cover/:id', writeLimiter, idParam('id'), authorize('hod', 'principal', 'admin'), staff.cancelCover);

// Daily headcount for the college-wide roles / HOD (own department) dashboard.
const SUMMARY_VIEW = ATTENDANCE_SUMMARY_ROLES;
const summaryQuery = [
  query('date').optional({ values: 'falsy' }).matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Date must be YYYY-MM-DD'),
  query('department').optional({ values: 'falsy' }).trim().isLength({ max: 80 }),
  query('section').optional({ values: 'falsy' }).trim().isLength({ max: 10 }),
  query('year').optional({ values: 'falsy' }).isIn(ACADEMIC_YEARS),
  query('semester').optional({ values: 'falsy' }).isInt({ min: 1, max: 12 }),
  query('status').optional({ values: 'falsy' }).isIn(['present', 'absent', 'leave', 'unmarked']),
  query('stayType').optional({ values: 'falsy' }).isIn(STAY_TYPES),
  validate,
];
router.get('/attendance/summary', authorize(...SUMMARY_VIEW), ...summaryQuery, staffAttendance.attendanceSummary);
// Per-year (1st-year HOD: per-department) present / hostellers / low-attendance overview.
router.get('/attendance/summary/breakdown', authorize(...SUMMARY_VIEW), ...summaryQuery, staffAttendance.departmentBreakdown);
router.get('/attendance/summary/students', authorize(...SUMMARY_VIEW), ...summaryQuery, staffAttendance.summaryStudents);
router.get('/attendance/summary/faculty', authorize(...SUMMARY_VIEW), ...summaryQuery, staffAttendance.summaryFaculty);

// Faculty attendance: HOD marks their department, admin marks anyone.
router.get('/attendance/faculty/roster', authorize(...SUMMARY_VIEW), ...summaryQuery, staffAttendance.facultyRoster);
router.post(
  '/attendance/faculty/mark',
  writeLimiter,
  authorize('admin', 'hod'),
  dateField('date'),
  body('records').isArray({ min: 1, max: 500 }).withMessage('Records are required'),
  body('records.*.faculty').custom(singleValue).bail().isMongoId(),
  body('records.*.status').isIn(['present', 'absent', 'leave']),
  body('records.*.note').optional({ values: 'falsy' }).trim().isLength({ max: 200 }),
  validate,
  staffAttendance.markFaculty
);
router.post(
  '/attendance/corrections',
  writeLimiter,
  authorize(...STUDENT_ROLES),
  body('subjectId').custom(singleValue).bail().isMongoId(),
  dateField('date'),
  body('period').isInt({ min: 1, max: 12 }).toInt(),
  body('requestedStatus').isIn(ATTENDANCE_STATUSES),
  body('reason').trim().isLength({ min: 5, max: 500 }).withMessage('Please explain the correction (5+ characters)'),
  validate,
  attendance.requestCorrection
);
// Students (their own) and the attendance staff only — never warden, security or alumni.
router.get('/attendance/corrections', authorize(...STUDENT_ROLES, ...ATTENDANCE_VIEW_ROLES), attendance.listCorrections);
router.patch(
  '/attendance/corrections/:id',
  idParam('id'),
  authorize(...STAFF),
  body('action').isIn(['approved', 'rejected']),
  body('note').optional().trim().isLength({ max: 300 }),
  validate,
  attendance.reviewCorrection
);

// ── On Duty (OD) & Leave Requests ──────────────────────────────
router.post(
  '/attendance/od-leave',
  authorize(...STUDENT_ROLES),
  writeLimiter,
  body('requestType').isIn(['od', 'leave']).withMessage('Choose On Duty (OD) or Leave'),
  body('category').isString().withMessage('Category is required').bail().trim().isLength({ min: 2, max: 120 }).withMessage('Category is required'),
  body('description').isString().withMessage('Description is required').bail().trim().isLength({ min: 5, max: 1000 }).withMessage('Description must be 5–1000 characters'),
  dateField('fromDate').bail().isISO8601().withMessage('Valid from date required'),
  dateField('toDate').bail().isISO8601().withMessage('Valid to date required'),
  body('document').optional({ values: 'null' }).isObject().withMessage('Invalid document'),
  safeUrl('document.url'),
  body('document.name').optional().isString().trim().isLength({ max: 200 }),
  body('document.mimeType').optional().isString().trim().isLength({ max: 100 }),
  body('document.size').optional().isInt({ min: 0, max: 25 * 1024 * 1024 }),
  validate,
  odLeave.createRequest
);

router.get(
  '/attendance/od-leave/my',
  authorize(...STUDENT_ROLES),
  odLeave.listMyRequests
);

router.get(
  '/attendance/od-leave/reviews',
  authorize('faculty', 'hod', 'principal', 'admin'),
  odLeave.listPendingReviews
);

router.get(
  '/attendance/od-leave/pending',
  authorize('faculty', 'hod', 'principal', 'admin'),
  odLeave.listPendingReviews
);

router.patch(
  '/attendance/od-leave/:id/review',
  idParam('id'),
  authorize('faculty', 'hod', 'principal', 'admin'),
  writeLimiter,
  body('action').isIn(['forward', 'approve', 'reject']).withMessage('Choose forward, approve or reject'),
  body('reason').optional({ values: 'null' }).isString().withMessage('Reason must be text').bail().trim().isLength({ max: 500 }),
  validate,
  odLeave.reviewStage
);

router.patch(
  '/attendance/od-leave/:id/cancel',
  idParam('id'),
  authorize(...STUDENT_ROLES),
  writeLimiter,
  odLeave.cancelRequest
);

// ── Timetable ──────────────────────────────────────────────────────
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const notBreak = (_v, { req }) => !req.body.isBreak;
const slotRules = (optional = false) => {
  const o = (chain) => (optional ? chain.optional() : chain);
  return [
    body('isBreak').optional().isBoolean().toBoolean(),
    o(body('subject').if(notBreak)).custom(singleValue).bail().isMongoId().withMessage('Subject is required'),
    o(body('faculty').if(notBreak)).custom(singleValue).bail().isMongoId().withMessage('Faculty is required'),
    o(body('section')).trim().toUpperCase().isIn(SECTIONS).withMessage('Choose a valid section'),
    o(body('department')).trim().isLength({ min: 1, max: 80 }).withMessage('Department is required'),
    o(body('dayOfWeek')).isIn(WEEKDAYS).withMessage('Choose a day'),
    // Optional: a break never has a period number, and a class sent without
    // one gets the next free number after the classes before it.
    body('period').optional({ values: 'null' }).isInt({ min: 1, max: 12 }).withMessage('Period must be 1–12').toInt(),
    o(body('startTime')).matches(HHMM).withMessage('Start time must be HH:mm'),
    o(body('endTime')).matches(HHMM).withMessage('End time must be HH:mm'),
    o(body('semester')).isIn(SEMESTERS).withMessage('Choose a semester (1–8)').toInt(),
    body('room').optional().trim().isLength({ max: 60 }),
    yearMatchesSemester(),
    body('academicYear').optional().trim().isLength({ max: 20 }),
    body('breakLabel').optional().trim().isLength({ max: 40 }),
    validate,
  ];
};
const subjectRules = (optional = false) => {
  const o = (chain) => (optional ? chain.optional() : chain);
  return [
    o(body('name')).trim().isLength({ min: 2, max: 120 }).withMessage('Subject name required'),
    o(body('code')).trim().isLength({ min: 2, max: 20 }).withMessage('Subject code required'),
    o(body('department')).trim().isLength({ min: 1, max: 80 }).withMessage('Department required'),
    o(body('semester')).isInt({ min: 1, max: 12 }).toInt(),
    body('year').optional({ values: 'falsy' }).isInt({ min: 1, max: 6 }).toInt(),
    body('credits').optional().isInt({ min: 0, max: 10 }).toInt(),
    body('type').optional().isIn(['theory', 'lab', 'elective']),
    body('faculty').optional().isArray({ max: 20 }),
    body('faculty.*').isMongoId(),
    body('sections').optional().isArray({ max: 20 }),
    body('sections.*').trim().isLength({ min: 1, max: 10 }),
    validate,
  ];
};
// Warden/Security get zero access to any timetable-related endpoint, including
// the read-only ones — enforced here, not just by hiding the sidebar item.
router.get(
  '/timetable',
  authorize(...TIMETABLE_VIEW_ROLES),
  query('year').optional().isIn(ACADEMIC_YEARS).withMessage('Year must be 1–4'),
  query('semester').optional().isIn(SEMESTERS).withMessage('Semester must be 1–8'),
  // Faculty: `class` = their Class In-Charge class, `handling` = their own periods.
  query('scope').optional({ values: 'falsy' }).isIn(['class', 'handling']).withMessage('Scope must be class or handling'),
  validate,
  timetable.getMyTimetable
);
// Weekly class timetable download (PDF or Word): the same scope as GET /timetable.
router.get(
  '/timetable/export',
  authorize(...TIMETABLE_VIEW_ROLES),
  query('format').optional({ values: 'falsy' }).isIn(['pdf', 'docx']).withMessage('Format must be pdf or docx'),
  query('year').optional({ values: 'falsy' }).isIn(ACADEMIC_YEARS).withMessage('Year must be 1–4'),
  query('semester').optional({ values: 'falsy' }).isIn(SEMESTERS).withMessage('Semester must be 1–8'),
  query('section').optional({ values: 'falsy' }).trim().isLength({ max: 10 }),
  query('department').optional({ values: 'falsy' }).trim().isLength({ max: 80 }),
  query('scope').optional({ values: 'falsy' }).isIn(['class', 'handling']).withMessage('Scope must be class or handling'),
  validate,
  timetable.exportTimetable
);
// Master Timetable: accessible exclusively to HODs.
router.get(
  '/timetable/master',
  authorize('hod'),
  query('year').optional({ values: 'falsy' }).isIn(ACADEMIC_YEARS).withMessage('Year must be 1–4'),
  query('semester').optional({ values: 'falsy' }).isIn(SEMESTERS).withMessage('Semester must be 1–8'),
  query('department').optional({ values: 'falsy' }).trim(),
  query('dayOfWeek').optional({ values: 'falsy' }).isIn(WEEKDAYS).withMessage('Invalid day of week'),
  validate,
  timetable.getMasterTimetable
);
router.get(
  '/timetable/master/pdf',
  authorize('hod'),
  query('year').optional({ values: 'falsy' }).isIn(ACADEMIC_YEARS).withMessage('Year must be 1–4'),
  query('semester').optional({ values: 'falsy' }).isIn(SEMESTERS).withMessage('Semester must be 1–8'),
  query('department').optional({ values: 'falsy' }).trim(),
  query('dayOfWeek').optional({ values: 'falsy' }).isIn(WEEKDAYS).withMessage('Invalid day of week'),
  validate,
  timetable.exportMasterTimetablePdf
);
// Faculty Availability Schedule: accessible exclusively to HODs.
router.get(
  '/timetable/faculty-availability',
  authorize('hod'),
  query('dayOfWeek').optional({ values: 'falsy' }).isIn(WEEKDAYS).withMessage('Invalid day of week'),
  query('department').optional({ values: 'falsy' }).trim(),
  query('period').optional({ values: 'falsy' }).isInt({ min: 1, max: 12 }),
  validate,
  timetable.getFacultyAvailability
);
router.get(
  '/timetable/faculty-availability/pdf',
  authorize('hod'),
  query('dayOfWeek').optional({ values: 'falsy' }).isIn(WEEKDAYS).withMessage('Invalid day of week'),
  query('department').optional({ values: 'falsy' }).trim(),
  query('period').optional({ values: 'falsy' }).isInt({ min: 1, max: 12 }),
  validate,
  timetable.exportFacultyAvailabilityPdf
);
router.get('/timetable/current', authorize(...TIMETABLE_VIEW_ROLES), timetable.getCurrentClass);
// "My Schedule": the authenticated user's own weekly teaching periods. There
// is no faculty parameter — it is always the caller's own assignments.
router.get(
  '/timetable/my-schedule',
  authorize(...TIMETABLE_VIEW_ROLES),
  query('semester').optional({ values: 'falsy' }).isInt({ min: 1, max: 12 }),
  validate,
  timetable.getMySchedule
);
router.get('/timetable/faculty-options', authorize(...TIMETABLE_WRITE_ROLES), timetable.listFacultyOptions);
// Faculty already teaching at an overlapping time — the "Add period" form greys them out.
router.get(
  '/timetable/faculty-busy',
  authorize(...TIMETABLE_WRITE_ROLES),
  query('dayOfWeek').isIn(WEEKDAYS).withMessage('Choose a day'),
  query('startTime').matches(HHMM).withMessage('Start time must be HH:mm'),
  query('endTime').matches(HHMM).withMessage('End time must be HH:mm'),
  query('excludeId').optional({ values: 'falsy' }).isMongoId(),
  validate,
  timetable.listFacultyBusy
);
router.get('/timetable/section/:section', authorize(...TIMETABLE_VIEW_ROLES), param('section').trim().isLength({ min: 1, max: 10 }), validate, timetable.getSectionTimetable);
router.get('/timetable/faculty/:id', authorize(...TIMETABLE_VIEW_ROLES), idParam('id'), timetable.getFacultyTimetable);
router.get('/subjects', authorize(...TIMETABLE_VIEW_ROLES), timetable.listSubjects);
router.post('/subjects', writeLimiter, authorize(...TIMETABLE_WRITE_ROLES), ...subjectRules(), timetable.createSubject);
router.put('/subjects/:id', idParam('id'), authorize(...TIMETABLE_WRITE_ROLES), ...subjectRules(true), timetable.updateSubject);
router.delete('/subjects/:id', idParam('id'), authorize(...TIMETABLE_WRITE_ROLES), timetable.deleteSubject);
router.post('/timetable', writeLimiter, authorize(...TIMETABLE_WRITE_ROLES), ...slotRules(), timetable.createSlot);
router.put('/timetable/:id', idParam('id'), authorize(...TIMETABLE_WRITE_ROLES), ...slotRules(true), timetable.updateSlot);
router.delete('/timetable/:id', idParam('id'), authorize(...TIMETABLE_WRITE_ROLES), timetable.deleteSlot);

// ── Exam timetable ─────────────────────────────────────────────────
// Read: every timetable role (the controller scopes what each one sees).
// Write: HOD (own department scope) and COE (campus-wide) — and the
// controller re-checks every write against the exam's own scope.
const yearOrAll = (chain) => chain.custom((v) => String(v).toUpperCase() === 'ALL' || ACADEMIC_YEARS.includes(Number(v))).withMessage('Year must be 1st–4th or All Years');
const sectionOrAll = (chain) => chain.trim().custom((v) => v.toUpperCase() === 'ALL' || SECTIONS.includes(v.toUpperCase())).withMessage('Choose a valid section or All Sections');
const examScopeRules = [
  body('department').optional({ values: 'null' }).isString().trim().isLength({ min: 1, max: 80 }).withMessage('Choose a department or All Departments'),
  yearOrAll(body('year').optional({ values: 'null' })),
  sectionOrAll(body('section').optional({ values: 'null' }).isString()),
];
const examFieldRules = (prefix, optional = false) => {
  const o = (chain) => (optional ? chain.optional() : chain);
  return [
    o(body(`${prefix}subjectCode`)).isString().trim().isLength({ min: 2, max: 20 }).withMessage('Subject code must be 2–20 characters')
      .matches(/^[A-Za-z0-9][A-Za-z0-9 ./-]*$/).withMessage('Subject code may contain letters, digits, spaces, . / -'),
    o(body(`${prefix}subjectName`)).isString().trim().isLength({ min: 2, max: 120 }).withMessage('Subject name must be 2–120 characters'),
    o(body(`${prefix}date`)).matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Exam date must be YYYY-MM-DD'),
    o(body(`${prefix}startTime`)).matches(HHMM).withMessage('Start time must be HH:mm'),
    o(body(`${prefix}endTime`)).matches(HHMM).withMessage('End time must be HH:mm'),
    body(`${prefix}notes`).optional({ values: 'null' }).isString().trim().isLength({ max: 300 }),
  ];
};
const examFilterQuery = [
  dateField('from', query).optional({ values: 'falsy' }),
  dateField('to', query).optional({ values: 'falsy' }),
  query('department').optional({ values: 'falsy' }).isString().trim().isLength({ max: 80 }),
  query('year').optional({ values: 'falsy' }).isIn(ACADEMIC_YEARS.map(String)),
  query('section').optional({ values: 'falsy' }).isString().trim().isLength({ max: 10 }),
  query('subject').optional({ values: 'falsy' }).isString().trim().isLength({ max: 60 }),
  query('status').optional({ values: 'falsy' }).isIn(EXAM_STATUSES),
];
router.get('/exams/options', authorize(...EXAM_VIEW_ROLES), query('department').optional().isString().isLength({ max: 80 }), query('year').optional().isString().isLength({ max: 3 }), validate, exams.examOptions);
router.get('/exams', authorize(...EXAM_VIEW_ROLES), ...examFilterQuery, validate, exams.listExams);
router.post(
  '/exams',
  writeLimiter,
  authorize(...EXAM_MANAGE_ROLES),
  ...examScopeRules,
  body('status').optional().isIn(['draft', 'published']).withMessage('Status must be draft or published'),
  body('entries').isArray({ min: 1, max: 30 }).withMessage('Add between 1 and 30 exams'),
  ...examFieldRules('entries.*.'),
  validate,
  exams.createExams
);
router.put('/exams/:id', writeLimiter, idParam('id'), authorize(...EXAM_MANAGE_ROLES), ...examScopeRules, ...examFieldRules('', true), validate, exams.updateExam);
router.patch('/exams/:id/publish', writeLimiter, idParam('id'), authorize(...EXAM_MANAGE_ROLES), exams.publishExam);
router.patch(
  '/exams/:id/cancel',
  writeLimiter,
  idParam('id'),
  authorize(...EXAM_MANAGE_ROLES),
  body('reason').optional({ values: 'null' }).isString().trim().isLength({ max: 300 }).withMessage('Reason must be at most 300 characters'),
  validate,
  exams.cancelExam
);

// ── College buses ──────────────────────────────────────────────────
// Viewing is scoped per viewer in the controller (services/transport/access.js);
// management is for transport managers only; locations only from the phone
// sharing an active trip (or the signed tracker webhook above).
const latLng = (prefix) => [
  body(`${prefix}lat`).isFloat({ min: -90, max: 90 }).withMessage('Latitude must be -90…90'),
  body(`${prefix}lng`).isFloat({ min: -180, max: 180 }).withMessage('Longitude must be -180…180'),
];
const busRules = (optional = false) => {
  const o = (chain) => (optional ? chain.optional() : chain);
  return [
    o(body('number')).isString().trim().isLength({ min: 1, max: 20 }),
    body('registrationNumber').optional({ values: 'null' }).isString().trim().isLength({ max: 20 }),
    body('route').optional({ values: 'null' }).custom(singleValue).bail().isMongoId(),
    body('gpsSource').optional().isIn(['tracker', 'phone']),
    body('trackerDeviceId').optional({ values: 'null' }).isString().trim().isLength({ max: 80 }),
    body('autoTrips').optional().isBoolean(),
    body('trackingStaff').optional().isArray({ max: 20 }),
    body('trackingStaff.*').optional().isMongoId(),
    body('isActive').optional().isBoolean(),
    validate,
  ];
};
const routeRules = (optional = false) => {
  const o = (chain) => (optional ? chain.optional() : chain);
  return [
    o(body('name')).isString().trim().isLength({ min: 2, max: 80 }).withMessage('Route name: 2–80 characters'),
    body('code').optional({ values: 'null' }).isString().trim().isLength({ max: 20 }),
    o(body('stops')).isArray({ min: 2, max: 200 }).withMessage('A route needs 2–200 stops'),
    body('stops.*.name').optional().isString().trim().isLength({ min: 2, max: 80 }),
    ...latLng('stops.*.').map((r) => r.optional()),
    body('stops.*.sequence').optional().isInt({ min: 1, max: 200 }),
    body('stops.*.scheduledTime').optional({ values: 'falsy' }).matches(HHMM).withMessage('Scheduled time must be HH:mm'),
    body('stops.*.isCollege').optional().isBoolean(),
    body('stops.*.arrivalRadiusM').optional({ values: 'null' }).isInt({ min: 10, max: 500 }).withMessage('Arrival radius must be 10–500 m'),
    body('returnRoute').optional({ values: 'null' }).custom(singleValue).bail().isMongoId(),
    body('geometry').optional({ values: 'null' }).isArray({ min: 2, max: 20000 }),
    body('geometrySource').optional().isIn(['manual', 'generated']),
    body('geometryProvider').optional().isIn(['osrm']),
    body('isActive').optional().isBoolean(),
    validate,
  ];
};
router.get('/transport/config', authorize(...TRANSPORT_VIEW_ROLES), transport.getConfig);
router.get('/transport/buses', authorize(...TRANSPORT_VIEW_ROLES), transport.listBuses);
router.get('/transport/buses/:id', authorize(...TRANSPORT_VIEW_ROLES), idParam('id'), query('stopId').optional({ values: 'falsy' }).isMongoId(), validate, transport.getBus);
router.get('/transport/buses/:id/eta', authorize(...TRANSPORT_VIEW_ROLES), idParam('id'), query('stopId').optional({ values: 'falsy' }).isMongoId(), validate, transport.getEta);
router.get('/transport/routes', authorize(...TRANSPORT_VIEW_ROLES), transport.listRoutes);
router.get('/transport/routes/:id', authorize(...TRANSPORT_VIEW_ROLES), idParam('id'), transport.getRoute);
router.get('/transport/search', authorize(...TRANSPORT_VIEW_ROLES), query('q').optional().isString().isLength({ max: 60 }), validate, transport.search);
router.get('/transport/me', authorize(...TRANSPORT_VIEW_ROLES), transport.getMine);
router.post(
  '/transport/trips',
  writeLimiter,
  authorize(...TRIP_SHARER_ROLES),
  body('busId').custom(singleValue).bail().isMongoId(),
  body('bindDevice').optional().isBoolean({ strict: true }),
  body('direction').optional({ values: 'null' }).isIn(BUS_TRIP_DIRECTIONS).withMessage('Direction must be towards_college or towards_home'),
  validate,
  transport.startTripCtrl
);
// Journey: live (any viewer of the bus), direction (sharer / starter / manager),
// manual stop records (managers), history and reports (history roles; sharers: own trips).
router.get('/transport/trips/:id/journey', idParam('id'), authorize(...TRANSPORT_VIEW_ROLES), transportHistory.getJourney);
router.patch(
  '/transport/trips/:id/direction',
  writeLimiter,
  idParam('id'),
  authorize(...new Set([...TRIP_SHARER_ROLES, ...TRANSPORT_MANAGE_ROLES])),
  body('direction').isIn(BUS_TRIP_DIRECTIONS).withMessage('Direction must be towards_college or towards_home'),
  validate,
  transportHistory.setDirection
);
router.post(
  '/transport/trips/:id/stop-events',
  writeLimiter,
  idParam('id'),
  authorize(...TRANSPORT_MANAGE_ROLES),
  body('order').isInt({ min: 0, max: 199 }).toInt(),
  body('type').isIn(['arrival', 'departure']),
  body('at').isISO8601().withMessage('A valid time is required'),
  body('reason').isString().trim().isLength({ min: 3, max: 300 }).withMessage('A reason of 3–300 characters is required'),
  validate,
  transportHistory.recordStopEvent
);
const historyQuery = [
  query('bus').optional({ values: 'falsy' }).isMongoId(),
  query('route').optional({ values: 'falsy' }).isMongoId(),
  query('direction').optional({ values: 'falsy' }).isIn(BUS_TRIP_DIRECTIONS),
  query('status').optional({ values: 'falsy' }).isIn(['active', 'completed', 'stopped', 'timeout', 'interrupted']),
  query('range').optional({ values: 'falsy' }).isIn(['day', 'week', 'month', 'semester', 'all', 'custom']),
  query('from').optional({ values: 'falsy' }).matches(/^\d{4}-\d{2}-\d{2}$/),
  query('to').optional({ values: 'falsy' }).matches(/^\d{4}-\d{2}-\d{2}$/),
];
const HISTORY_VIEWERS = [...new Set([...TRANSPORT_HISTORY_ROLES, ...TRIP_SHARER_ROLES])];
router.get('/transport/history/trips', authorize(...HISTORY_VIEWERS), ...historyQuery, query('page').optional().isInt({ min: 1, max: 10000 }), query('limit').optional().isInt({ min: 1, max: 100 }), validate, transportHistory.listHistory);
router.get('/transport/history/trips/:id', idParam('id'), authorize(...HISTORY_VIEWERS), transportHistory.getHistoryTrip);
router.get('/transport/history/report', authorize(...TRANSPORT_HISTORY_ROLES), ...historyQuery, validate, transportHistory.historyReport);
router.post('/transport/trips/:id/stop', writeLimiter, idParam('id'), authorize(...TRIP_SHARER_ROLES), body('reason').optional().isIn(['completed', 'stopped']), validate, transport.stopTripCtrl);
router.get('/transport/trips/:id', idParam('id'), authorize(...TRANSPORT_VIEW_ROLES), transport.getTrip);
router.post(
  '/transport/trips/:id/locations',
  locationLimiter,
  idParam('id'),
  authorize(...TRIP_SHARER_ROLES),
  body('fixes').isArray({ min: 1, max: 20 }).withMessage('Send 1–20 location fixes'),
  ...latLng('fixes.*.'),
  body('fixes.*.timestamp').exists().withMessage('Each fix needs a timestamp'),
  body('fixes.*.accuracy').optional({ values: 'null' }).isFloat({ min: 0, max: 100000 }),
  body('fixes.*.speed').optional({ values: 'null' }).isFloat({ min: 0, max: 1000 }),
  body('fixes.*.heading').optional({ values: 'null' }).isFloat({ min: 0, max: 360 }),
  validate,
  transport.postTripLocations
);
// Road geometry PREVIEW through the given stops (server-side OSRM call; saves nothing).
router.post(
  '/transport/routes/preview-geometry',
  authorize(...TRANSPORT_MANAGE_ROLES),
  routingLimiter,
  body('stops').isArray({ min: 2, max: 200 }).withMessage('A route needs 2–200 stops'),
  ...latLng('stops.*.'),
  body('stops.*.sequence').optional().isInt({ min: 1, max: 200 }),
  body('stops.*.name').optional().isString().isLength({ max: 80 }),
  validate,
  transport.previewRouteGeometry
);
router.post('/transport/routes', writeLimiter, authorize(...TRANSPORT_MANAGE_ROLES), ...routeRules(), transport.createRoute);
router.put('/transport/routes/:id', writeLimiter, idParam('id'), authorize(...TRANSPORT_MANAGE_ROLES), ...routeRules(true), transport.updateRoute);
router.post('/transport/buses', writeLimiter, authorize(...TRANSPORT_MANAGE_ROLES), ...busRules(), transport.createBus);
router.put('/transport/buses/:id', writeLimiter, idParam('id'), authorize(...TRANSPORT_MANAGE_ROLES), ...busRules(true), transport.updateBus);
// "Test tracker" on the bus form: is this GPS device sending, linked and live?
router.get(
  '/transport/tracker-status',
  authorize(...TRANSPORT_MANAGE_ROLES),
  query('deviceId').isString().trim().isLength({ min: 1, max: 80 }).withMessage('Enter the tracker device ID'),
  query('busId').optional({ values: 'falsy' }).isMongoId(),
  validate,
  transport.trackerStatus
);
router.get('/transport/assignments', authorize(...TRANSPORT_MANAGE_ROLES), transport.listAssignments);
router.get('/transport/people', authorize(...TRANSPORT_MANAGE_ROLES), query('q').optional().isString().isLength({ max: 60 }), query('kind').optional().isIn(['riders', 'sharers']), validate, transport.pickPeople);
router.put(
  '/transport/assignments',
  writeLimiter,
  authorize(...TRANSPORT_MANAGE_ROLES),
  body('user').custom(singleValue).bail().isMongoId(),
  body('route').custom(singleValue).bail().isMongoId(),
  body('bus').optional({ values: 'null' }).custom(singleValue).bail().isMongoId(),
  body('stop').optional({ values: 'null' }).custom(singleValue).bail().isMongoId(),
  validate,
  transport.upsertAssignment
);
router.delete('/transport/assignments/:id', writeLimiter, idParam('id'), authorize(...TRANSPORT_MANAGE_ROLES), transport.deleteAssignment);

// ── Holidays ───────────────────────────────────────────────────────
// Reading: anyone with timetable access, filtered to what applies to them.
// Create / edit / delete: the Principal ONLY — enforced here and re-checked in
// the controller; Admin, HOD and Faculty keep no holiday-management rights.
const holidayRules = [
  body('reason').isString().trim().isLength({ min: 3, max: 200 }).withMessage('Reason must be 3–200 characters'),
  body('type').isIn(HOLIDAY_TYPES).withMessage('Choose Single Day or Custom'),
  dateField('startDate'),
  body('endDate')
    .if((_v, { req }) => req.body.type === 'CUSTOM')
    .matches(/^\d{4}-\d{2}-\d{2}$/)
    .withMessage('Choose a "To" date'),
  body('department').optional({ values: 'null' }).isString().isLength({ max: 80 }),
  body('year').optional({ values: 'null' }).custom((v) => v === 'ALL' || ACADEMIC_YEARS.includes(Number(v))).withMessage('Year must be 1–4 or ALL'),
  body('section').optional({ values: 'null' }).isString().isLength({ max: 10 }),
  validate,
];
router.get('/holidays', authorize(...TIMETABLE_VIEW_ROLES), dateField('from', query).optional({ values: 'falsy' }), dateField('to', query).optional({ values: 'falsy' }), validate, holidays.listHolidays);
router.get('/holidays/options', authorize(...HOLIDAY_MANAGE_ROLES), holidays.holidayOptions);
router.post('/holidays', writeLimiter, authorize(...HOLIDAY_MANAGE_ROLES), ...holidayRules, holidays.createHoliday);
router.put('/holidays/:id', writeLimiter, idParam('id'), authorize(...HOLIDAY_MANAGE_ROLES), ...holidayRules, holidays.updateHoliday);
router.delete('/holidays/:id', idParam('id'), authorize(...HOLIDAY_MANAGE_ROLES), holidays.cancelHoliday);

// ── Study Materials ────────────────────────────────────────────────
// Upload/edit/delete authorization is never role-only — the controller
// re-verifies the *current* timetable assignment (faculty) or department
// (HOD) for every write, never trusting department/section/semester/subject
// sent by the client.
const materialWriteRules = (optional = false) => {
  const o = (chain) => (optional ? chain.optional() : chain);
  return [
    o(body('title')).trim().isLength({ min: 2, max: 150 }).withMessage('Title is required'),
    body('description').optional().trim().isLength({ max: 1000 }),
    body('category').optional().isIn(STUDY_MATERIAL_CATEGORIES),
    o(body('subjectId')).custom(singleValue).bail().isMongoId().withMessage('Choose a subject'),
    body('department').optional().trim().isLength({ max: 80 }),
    body('section').optional().trim().isLength({ max: 10 }),
    body('semester').optional().isInt({ min: 1, max: 12 }).toInt(),
    body('year').optional({ values: 'falsy' }).isInt({ min: 1, max: 6 }).toInt(),
    safeUrl('file.url'), // missing/invalid file.url is caught by the controller (422 "A file is required")
    body('file.name').optional().trim().isLength({ max: 150 }),
    body('file.mimeType').optional().trim().isLength({ max: 100 }),
    body('file.size').optional().isInt({ min: 0 }),
    validate,
  ];
};

router.get('/study-materials', authorize(...STUDY_MATERIAL_VIEW_ROLES), materials.listMaterials);
router.get('/study-materials/filters', authorize(...STUDY_MATERIAL_VIEW_ROLES), materials.getMaterialFilters);
router.get('/study-materials/my-assignments', authorize('faculty'), materials.getMyAssignments);
// Upload status per subject of one class — HOD (own scope); Principal, Dean and Chairman (any department).
router.get(
  '/study-materials/status',
  authorize(...STUDY_MATERIAL_STATUS_ROLES),
  query('department').optional({ values: 'falsy' }).trim().isIn(DEPARTMENTS),
  query('year').optional({ values: 'falsy' }).isIn(ACADEMIC_YEARS),
  query('semester').isInt({ min: 1, max: 8 }).withMessage('Select a semester').toInt(),
  validate,
  materials.getUploadStatus
);
router.get('/study-materials/:id', authorize(...STUDY_MATERIAL_VIEW_ROLES), idParam('id'), materials.getMaterial);
router.post('/study-materials', writeLimiter, authorize(...STUDY_MATERIAL_WRITE_ROLES), ...materialWriteRules(), materials.createMaterial);
router.put('/study-materials/:id', idParam('id'), authorize(...STUDY_MATERIAL_WRITE_ROLES), ...materialWriteRules(true), materials.updateMaterial);
router.delete('/study-materials/:id', idParam('id'), authorize(...STUDY_MATERIAL_WRITE_ROLES), materials.deleteMaterial);

// ── JNN Study Assistant (lives inside Study Materials) ─────────────
// Same audience as Study Materials. Retrieval scope is always derived from
// req.user in the service — useStudyMaterials/useWebSearch can only turn a
// source OFF, never widen access. The Groq key never leaves the backend.
router.post(
  '/ai/study-assistant/chat',
  authorize(...STUDY_MATERIAL_VIEW_ROLES),
  aiMinuteLimiter,
  aiHourLimiter,
  body('message')
    .isString()
    .withMessage('Please type a question')
    .bail()
    .trim()
    .isLength({ min: 1, max: env.ai.maxMessageLength })
    .withMessage(`Questions must be 1–${env.ai.maxMessageLength} characters`),
  body('conversationId').optional({ values: 'null' }).custom(singleValue).bail().isMongoId().withMessage('Invalid conversation id'),
  body('useStudyMaterials').optional().isBoolean({ strict: true }),
  body('useWebSearch').optional().isBoolean({ strict: true }),
  body('stream').optional().isBoolean({ strict: true }),
  validate,
  ai.chat
);
router.get('/ai/study-assistant/conversations', authorize(...STUDY_MATERIAL_VIEW_ROLES), ai.listConversations);
router.get('/ai/study-assistant/conversations/:id', authorize(...STUDY_MATERIAL_VIEW_ROLES), idParam('id'), ai.getConversation);
router.delete('/ai/study-assistant/conversations/:id', authorize(...STUDY_MATERIAL_VIEW_ROLES), idParam('id'), ai.deleteConversation);

// ── Gate Pass ──────────────────────────────────────────────────────
// Approval climbs faculty (class in-charge) → HOD → principal; security
// only ever sees approved/active/completed passes to record OUT / IN.
const GATE_FACULTY = ['faculty', 'admin'];
const GATE_HOD = ['hod', 'admin'];
const GATE_PRINCIPAL = ['principal', 'admin'];
const GATE_SECURITY = ['security', 'admin'];
const GATE_VIEW = [...STAFF_VIEW, 'security'];

const gateDestinationRules = [
  body('regarding').custom(singleValue).bail().isIn(GATE_PASS_REGARDING).withMessage('Select a valid reason'),
  body('description').isString().withMessage('Please describe the reason (5+ characters)').bail().trim().isLength({ min: 5, max: 500 }).withMessage('Please describe the reason (5+ characters)'),
  body('fromDate').custom(singleValue).bail().isISO8601().withMessage('Departure date required'),
  body('toDate').custom(singleValue).bail().isISO8601().withMessage('Return date required'),
  // Ignored if sent: the registered parent number is always used (createGatePass).
  body('parentPhone').optional().isString().isLength({ max: 20 }),
  body('destination.state').isString().withMessage('State is required').bail().trim().isLength({ min: 1, max: 80 }).withMessage('State is required'),
  body('destination.district').isString().withMessage('District is required').bail().trim().isLength({ min: 1, max: 80 }).withMessage('District is required'),
  body('destination.area').isString().withMessage('Village / area is required').bail().trim().isLength({ min: 1, max: 120 }).withMessage('Village / area is required'),
];
const gateReviewRules = (actions) => [
  idParam('id'),
  body('action').isIn(actions),
  body('reason').optional().trim().isLength({ max: 300 }),
  validate,
];

router.post('/gate-pass', writeLimiter, authorize(...STUDENT_ROLES), ...gateDestinationRules, validate, gatePass.createGatePass);
// Day scholar Outing: today only, no destination. The parent OTP goes to the
// registered parent number on the account; a number sent here is ignored.
// Only an account whose stay type is day scholar may use it.
router.post(
  '/gate-pass/outing',
  writeLimiter,
  authorize(...STUDENT_ROLES),
  body('subject').isString().trim().isLength({ min: 2, max: 120 }).withMessage('Subject is required (2–120 characters)'),
  body('description').isString().trim().isLength({ min: 5, max: 500 }).withMessage('Please describe the reason (5+ characters)'),
  // Ignored if sent (older clients still send it): the registered number is always used.
  body('parentPhone').optional().isString().isLength({ max: 20 }),
  safeUrl('supportingDocument.url'),
  body('supportingDocument.name').optional().isString().trim().isLength({ max: 200 }),
  body('supportingDocument.mimeType').optional().isString().trim().isLength({ max: 100 }),
  validate,
  gatePass.createDayScholarOuting
);
// Emergency: goes straight to the chosen authority. Student identity comes from the session.
router.post(
  '/gate-pass/emergency',
  writeLimiter,
  authorize(...STUDENT_ROLES),
  body('authority').isIn(EMERGENCY_AUTHORITIES).withMessage('Choose who to send it to: Principal, AO, Dean or Chairman'),
  body('reason').isString().trim().isLength({ min: 5, max: 500 }).withMessage('Please describe the emergency (5+ characters)'),
  body('destination').isString().trim().isLength({ min: 2, max: 120 }).withMessage('Destination is required'),
  body('leaveAt').isISO8601().withMessage('Date and leaving time are required'),
  body('expectedReturnAt').isISO8601().withMessage('Expected return time is required'),
  safeUrl('supportingDocument.url'),
  body('supportingDocument.name').optional().isString().trim().isLength({ max: 200 }),
  body('supportingDocument.mimeType').optional().isString().trim().isLength({ max: 100 }),
  validate,
  gatePass.createEmergencyGatePass
);
router.get('/gate-pass', ...rangeQuery, validate, gatePass.listGatePasses);
// AO / Dean / Chairman see the same campus overview as the principal (read-only);
// `date` (college-wide roles) looks back at one past day.
router.get(
  '/gate-pass/dashboard',
  authorize(...GATE_VIEW, ...EMERGENCY_AUTHORITIES.filter((r) => !GATE_VIEW.includes(r)), SUPER_ADMIN_ROLE),
  query('date').optional({ values: 'falsy' }).matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Date must be YYYY-MM-DD'),
  validate,
  gatePass.gateDashboard
);
router.get('/gate-pass/dashboard/security', authorize(...GATE_SECURITY), gatePass.securityDashboard);
// Students left out of a recent mass outpass, with the reason (each role sees its own scope).
router.get('/gate-pass/mass-outpass/not-issued', authorize(...STUDENT_ROLES, 'faculty', 'hod', 'principal', 'admin', SUPER_ADMIN_ROLE), gatePass.listMassOutpassNotIssued);
// Who each Security home card counts (Students in / out / Left today), with the leave period.
router.get(
  '/gate-pass/dashboard/security/students',
  authorize(...GATE_SECURITY),
  query('view').isIn(['in', 'out', 'left']).withMessage('View must be in, out or left'),
  query('search').optional().isString().isLength({ max: 64 }),
  query('page').optional().isInt({ min: 1, max: 10000 }),
  query('limit').optional().isInt({ min: 1, max: 100 }),
  validate,
  gatePass.securityStudentList
);
router.post(
  '/gate-pass/verify',
  verifyLimiter,
  authorize(...GATE_SECURITY),
  body('code').isString().trim().isLength({ min: 4, max: 20 }).withMessage('Verification code is required'),
  validate,
  gatePass.verifyGatePass
);
// Return to campus: Security scans the return QR / types the return code (read-only).
const returnCodeRule = body('code').isString().trim().isLength({ min: 4, max: 80 }).withMessage('Return code is required');
router.post('/gate-pass/return/verify', verifyLimiter, authorize(...GATE_SECURITY), returnCodeRule, validate, gatePass.verifyReturnCredential);
// Bulk approval ("Bind"): class in-charge groups parent-verified requests → HOD → principal.
// Role + scope + stage are all re-checked in the controller against the database.
const BIND_ROLES = ['faculty', 'hod', 'principal', 'admin'];
const bindGroupStatus = query('status')
  .optional()
  .isString()
  .custom((v) => v.split(',').every((s) => ['open', 'pending_hod', 'pending_principal', 'approved', 'rejected'].includes(s)))
  .withMessage('Invalid status');
const bindReason = body('reason').optional({ values: 'null' }).isString().withMessage('Reason must be text').bail().trim().isLength({ max: 300 }).withMessage('Reason must be at most 300 characters');
router.get('/gate-pass/bind-groups', authorize(...BIND_ROLES), bindGroupStatus, validate, gateBind.listBindGroups);
router.post(
  '/gate-pass/bind-groups',
  writeLimiter,
  authorize(...GATE_FACULTY),
  body('name').isString().withMessage('Group name is required').bail().trim().isLength({ min: 2, max: 80 }).withMessage('Group name must be 2–80 characters'),
  body('title').isString().withMessage('Title is required').bail().trim().isLength({ min: 2, max: 120 }).withMessage('Title must be 2–120 characters'),
  body('reason').isString().withMessage('Reason is required').bail().trim().isLength({ min: 5, max: 500 }).withMessage('Reason must be 5–500 characters'),
  validate,
  gateBind.createBindGroup
);
router.get('/gate-pass/bind-groups/:id', idParam('id'), authorize(...BIND_ROLES), gateBind.getBindGroup);
router.delete('/gate-pass/bind-groups/:id', writeLimiter, idParam('id'), authorize(...GATE_FACULTY), gateBind.deleteBindGroup);
router.post('/gate-pass/bind-groups/:id/submit', writeLimiter, idParam('id'), authorize(...GATE_FACULTY), gateBind.submitBindGroup);
router.patch(
  '/gate-pass/bind-groups/:id/hod-review',
  writeLimiter,
  idParam('id'),
  authorize(...GATE_HOD),
  body('action').isIn(['forward', 'reject']).withMessage('Choose forward or reject'),
  bindReason,
  validate,
  gateBind.hodReviewBindGroup
);
router.patch(
  '/gate-pass/bind-groups/:id/principal-review',
  writeLimiter,
  idParam('id'),
  authorize(...GATE_PRINCIPAL),
  body('action').isIn(['approve', 'reject']).withMessage('Choose approve or reject'),
  bindReason,
  validate,
  gateBind.principalReviewBindGroup
);
router.patch(
  '/gate-pass/bind-groups/:id/members/:passId/reject',
  writeLimiter,
  idParam('id', 'passId'),
  authorize('hod', 'principal', 'admin'),
  bindReason,
  validate,
  gateBind.rejectBindMember
);
router.post(
  '/gate-pass/:id/bind',
  writeLimiter,
  idParam('id'),
  authorize(...GATE_FACULTY),
  body('groupId').custom(singleValue).bail().isMongoId().withMessage('Choose a bind group'),
  validate,
  gateBind.bindGatePass
);
router.delete('/gate-pass/:id/bind', writeLimiter, idParam('id'), authorize(...GATE_FACULTY), gateBind.unbindGatePass);
router.get('/gate-pass/:id', idParam('id'), gatePass.getGatePass);
router.get('/gate-pass/:id/qr', idParam('id'), gatePass.getGatePassQr);
router.get('/gate-pass/:id/parent-otp', idParam('id'), authorize(...GATE_FACULTY), gatePass.getParentOtp);
// Optional `mobile` + `reason`: the class faculty sends the OTP to another number
// when the registered parent mobile is not reachable (validated + audited in the controller).
router.post(
  '/gate-pass/:id/parent-otp',
  otpLimiter,
  idParam('id'),
  authorize(...GATE_FACULTY),
  body('mobile').optional({ values: 'null' }).isString().withMessage('Enter a valid 10-digit mobile number').isLength({ max: 20 }),
  body('reason').optional({ values: 'null' }).isString().isLength({ max: 200 }).withMessage('Reason is too long (200 characters max)'),
  validate,
  gatePass.requestParentOtp
);
router.post(
  '/gate-pass/:id/parent-otp/verify',
  otpLimiter,
  idParam('id'),
  authorize(...GATE_FACULTY),
  body('otp')
    .isString()
    .trim()
    .custom((v) => new RegExp(`^\\d{${env.otp.length}}$`).test(v))
    .withMessage(`Enter the ${env.otp.length}-digit OTP`),
  validate,
  gatePass.verifyParentOtp
);
router.patch('/gate-pass/:id/faculty-review', authorize(...GATE_FACULTY), ...gateReviewRules(['forward', 'reject']), gatePass.facultyReview);
router.patch('/gate-pass/:id/hod-review', authorize(...GATE_HOD), ...gateReviewRules(['forward', 'reject']), gatePass.hodReview);
router.patch('/gate-pass/:id/principal-review', authorize(...GATE_PRINCIPAL), ...gateReviewRules(['approve', 'reject']), gatePass.principalReview);
// Principal: Institutional Mass Outpass Authorization
router.post(
  '/gate-pass/mass-approve',
  writeLimiter,
  authorize('principal'),
  body('fromDate').isISO8601().withMessage('Valid departure date is required'),
  body('toDate').isISO8601().withMessage('Valid return date is required'),
  body('description').isString().trim().isLength({ min: 3, max: 500 }).withMessage('Description must be 3–500 characters'),
  body('regarding').optional().isIn(GATE_PASS_REGARDING).withMessage('Select a valid regarding category'),
  body('destination').optional({ values: 'null' }).isObject().withMessage('Invalid destination'),
  body(['destination.state', 'destination.district', 'destination.area']).optional({ values: 'null' }).isString().withMessage('Destination fields must be text').bail().trim().isLength({ max: 120 }),
  validate,
  gatePass.massApproveGatePass
);
router.patch('/gate-pass/:id/cancel', idParam('id'), gatePass.cancelGatePass);
// Only the authority the student chose may decide (checked in the controller).
router.patch('/gate-pass/:id/emergency-review', authorize(...EMERGENCY_AUTHORITIES), ...gateReviewRules(['approve', 'reject']), gatePass.emergencyReview);
router.patch(
  '/gate-pass/:id/out',
  verifyLimiter,
  idParam('id'),
  authorize(...GATE_SECURITY),
  body('code').isString().trim().isLength({ min: 4, max: 20 }).withMessage('Gate pass code is required'),
  validate,
  gatePass.recordOut
);
router.patch('/gate-pass/:id/in', verifyLimiter, idParam('id'), authorize(...GATE_SECURITY), returnCodeRule, validate, gatePass.recordIn);
// The student's one-shot location reading. Only raw readings are accepted; the server computes distance.
router.post(
  '/gate-pass/:id/return-location/verify',
  returnLocationLimiter,
  idParam('id'),
  authorize(...STUDENT_ROLES),
  body('latitude').isFloat({ min: -90, max: 90 }).withMessage('Invalid latitude').toFloat(),
  body('longitude').isFloat({ min: -180, max: 180 }).withMessage('Invalid longitude').toFloat(),
  body('accuracy').isFloat({ min: 0, max: 100000 }).withMessage('Location accuracy is required').toFloat(),
  body('timestamp')
    .custom((v) => (typeof v === 'number' || typeof v === 'string') && Number.isFinite(new Date(v).getTime()))
    .withMessage('Location timestamp is required'),
  // Optional: the device clock when the reading was sent, so a device whose clock is off is not judged stale.
  body('sentAt')
    .optional({ values: 'null' })
    .custom((v) => (typeof v === 'number' || typeof v === 'string') && Number.isFinite(new Date(v).getTime()))
    .withMessage('Invalid sent time'),
  validate,
  gatePass.verifyReturnLocation
);
router.get('/gate-pass/:id/return-credential', idParam('id'), authorize(...STUDENT_ROLES), gatePass.getReturnCredential);
// Admin marks a return when the student's device cannot pass the location check:
// issues the Return QR / code; Security still scans it and records IN.
router.patch(
  '/gate-pass/:id/return-override',
  writeLimiter,
  idParam('id'),
  authorize('admin'),
  body('reason').isString().withMessage('Give a reason').bail().trim().isLength({ min: 3, max: 300 }).withMessage('Reason must be 3–300 characters'),
  validate,
  gatePass.adminReturnOverride
);

// ── Development OTP portal — stand-in for the college SMS vendor ───
// Admins only, and never in production: it lists live parent OTPs and the SMS
// text sent, so it is 404 there regardless of DEV_OTP_PORTAL. Admins use
// Security & Logs → OTP (audited) instead.
const devOnly = (_req, _res, next) => (env.isProd ? next(new ApiError(404, 'Not found')) : next());
router.get('/dev/otp', devOnly, authorize('admin'), gatePass.listDevOtps);

// ── Lost & Found ───────────────────────────────────────────────────
router.post(
  '/lost-found',
  writeLimiter,
  body('type').isIn(LOST_FOUND_TYPES).withMessage('Type must be "lost" or "found"'),
  body('itemName').trim().isLength({ min: 2, max: 120 }).withMessage('Item name is required'),
  body('category').isIn(LOST_FOUND_CATEGORIES).withMessage('Choose a category'),
  body('description').optional().trim().isLength({ max: 1000 }),
  safeUrl('photo'),
  body('location').trim().isLength({ min: 2, max: 200 }).withMessage('Location is required'),
  body('dateTime').isISO8601().withMessage('Date/time is required'),
  body('additionalDetails').optional().trim().isLength({ max: 500 }),
  body('contactMethod').optional().isIn(['email', 'phone', 'in_person']),
  validate,
  lostFound.reportItem
);
router.get('/lost-found', query('search').optional().isString().isLength({ max: 64 }), validate, lostFound.listItems);
router.get('/lost-found/:id', idParam('id'), lostFound.getItem);
router.get('/lost-found/:id/matches', idParam('id'), lostFound.findMatches);
router.put(
  '/lost-found/:id',
  idParam('id'),
  body('itemName').optional().trim().isLength({ min: 2, max: 120 }),
  body('category').optional().isIn(LOST_FOUND_CATEGORIES),
  body('description').optional().trim().isLength({ max: 1000 }),
  safeUrl('photo'),
  body('location').optional().trim().isLength({ min: 2, max: 200 }),
  body('dateTime').optional().isISO8601(),
  body('additionalDetails').optional().trim().isLength({ max: 500 }),
  body('contactMethod').optional().isIn(['email', 'phone', 'in_person']),
  validate,
  lostFound.updateItem
);
router.delete('/lost-found/:id', idParam('id'), lostFound.deleteItem);
router.patch(
  '/lost-found/:id/status',
  idParam('id'),
  body('status').isIn(LOST_FOUND_STATUSES),
  body('matchedWith').optional({ values: 'falsy' }).custom(singleValue).bail().isMongoId(),
  body('resolutionNote').optional().trim().isLength({ max: 300 }),
  validate,
  lostFound.updateStatus
);

// ── Complaints ─────────────────────────────────────────────────────
// Only students register complaints; routing/escalation is resolved server-side
// from the database, never from a client-supplied recipient.
const complaintCreateRules = [
  body('anonymous').optional().isBoolean().toBoolean(),
  body('category').isIn(COMPLAINT_CATEGORIES).withMessage('Choose a valid grievance category'),
  body('subCategory')
    .custom((v, { req }) => {
      const allowed = COMPLAINT_SUBCATEGORIES[req.body.category] || [];
      if (!allowed.length) return true;
      return allowed.includes(v);
    })
    .withMessage('Choose a valid subcategory'),
  body('escalateTo')
    .custom((v, { req }) => (COMPLAINT_ESCALATE_TO[req.body.category] || []).includes(String(v || '').toLowerCase()))
    .withMessage('Choose a valid authority to escalate to'),
  body('description').trim().isLength({ min: 10, max: 2000 }).withMessage('Describe the grievance (10–2000 characters)'),
  body('attachments').optional().isArray({ max: 5 }).withMessage('At most 5 supporting files'),
  body('attachments.*.url')
    .optional()
    .isString()
    .custom((v) => (v.startsWith('/uploads/') && insideUploads(v)) || /^https:\/\//.test(v))
    .withMessage('Attachment must be an uploaded file or https URL'),
  body('attachments.*.name').optional().trim().isLength({ max: 150 }),
  body('attachments.*.mimeType').optional().trim().isLength({ max: 100 }),
];

router.post('/complaints', writeLimiter, authorize('student'), ...complaintCreateRules, validate, complaints.createComplaint);
router.get('/complaints', validate, complaints.listComplaints);
router.get('/complaints/dashboard', authorize('admin', 'chairman'), complaints.complaintDashboard);
router.get('/complaints/:id', idParam('id'), validate, complaints.getComplaint);
router.patch(
  '/complaints/:id/authority-update',
  idParam('id'),
  authorize(...COMPLAINT_AUTHORITY_ROLES, 'admin'),
  body('status').isIn(['IN_REVIEW', 'IN_PROGRESS', 'RESOLVED']),
  body('comment').optional().trim().isLength({ max: 500 }),
  validate,
  complaints.authorityUpdate
);
router.patch('/complaints/:id/not-resolved', idParam('id'), validate, complaints.markNotResolved);
router.patch('/complaints/:id/resolved', idParam('id'), validate, complaints.markResolved);
router.patch('/complaints/:id/cancel', idParam('id'), validate, complaints.cancelComplaint);

// ── Advanced Analytics ─────────────────────────────────────────────
router.get('/analytics/student', ...rangeQuery, validate, analytics.studentAnalytics);
router.get('/analytics/faculty', authorize(...STAFF_VIEW), ...rangeQuery, validate, analytics.facultyAnalytics);
router.get('/analytics/department', authorize(...STAFF_VIEW), ...rangeQuery, validate, analytics.departmentAnalytics);
// Semester promotion: the Principal only.
const promotionRules = [
  body('scope.kind').isIn(['student', 'section', 'year', 'department', 'college']).withMessage('Choose who to promote'),
  body('scope.department').optional({ values: 'falsy' }).isString().isLength({ max: 80 }),
  body('scope.year').optional({ values: 'falsy' }).isInt({ min: 1, max: 4 }),
  body('scope.section').optional({ values: 'falsy' }).isString().isLength({ max: 10 }),
  body('scope.semester').optional({ values: 'falsy' }).isInt({ min: 1, max: 8 }).withMessage('Semester must be 1 to 8'),
  body('scope.rollNos').optional().isArray({ max: 500 }),
  body('scope.rollNos.*').isString().isLength({ max: 30 }),
  body('holdBack').optional().isArray(),
  body('holdBack.*').isMongoId(),
  body('moves').optional().isArray(),
  body('moves.*.student').custom(singleValue).bail().isMongoId(),
  body('moves.*.semester').isInt({ min: 1, max: 8 }).withMessage('Semester must be 1 to 8'),
];
const promotionPassword = body('password').isString().notEmpty().withMessage('Enter your password');
router.post('/promotions/preview', authorize('principal'), ...promotionRules, validate, promotions.previewPromotion);
router.get('/promotions', authorize('principal'), promotions.listPromotions);
router.get('/promotions/:id', authorize('principal'), idParam('id'), promotions.getPromotion);
router.post('/promotions', authorize('principal'), writeLimiter, ...promotionRules, promotionPassword, validate, promotions.applyPromotion);
router.post('/promotions/:id/undo', authorize('principal'), writeLimiter, idParam('id'), promotionPassword, validate, promotions.undoPromotion);

router.get('/analytics/college', authorize('admin', 'principal'), ...rangeQuery, validate, analytics.collegeAnalytics);
router.get('/analytics/gate', authorize(...STAFF_VIEW), ...rangeQuery, validate, analytics.gateAnalytics);
router.get('/analytics/club/:id', param('id').isString().isLength({ min: 1, max: 80 }), ...rangeQuery, validate, analytics.clubAnalytics);

// ── Alumni Network ──────────────────────────────────────────────────
router.use('/skill-wallet', skillWalletRouter);
router.use('/alumni', alumniRouter);
router.use('/mentorship-requests', mentorshipRequestsRouter);
router.use('/mentorship', mentorshipRouter);

// ── Campus SOS ──────────────────────────────────────────────────────
router.post(
  '/sos',
  writeLimiter,
  body('type').isString().isIn(SOS_TYPES).withMessage('Valid SOS type is required'),
  body('note').optional().isString().trim().isLength({ max: 300 }),
  body('location').optional().isObject(),
  body('location.lat').optional().isFloat({ min: -90, max: 90 }).toFloat(),
  body('location.lng').optional().isFloat({ min: -180, max: 180 }).toFloat(),
  body('location.accuracy').optional().isFloat({ min: 0 }).toFloat(),
  validate,
  sos.createAlert
);
router.get(
  '/sos',
  authorize(...SOS_RESPONDER_ROLES),
  query('status').optional().isString().isIn(SOS_STATUSES),
  query('type').optional().isString().isIn(SOS_TYPES),
  validate,
  sos.listAlerts
);
router.patch('/sos/:id/ack', writeLimiter, idParam('id'), authorize(...SOS_RESPONDER_ROLES), sos.acknowledgeAlert);
router.patch(
  '/sos/:id/resolve',
  writeLimiter,
  idParam('id'),
  authorize(...SOS_RESPONDER_ROLES),
  body('status').optional().isIn(['resolved', 'false_alarm']),
  body('resolutionNote').optional().isString().trim().isLength({ max: 500 }),
  validate,
  sos.resolveAlert
);

// ── Hostel dashboard ────────────────────────────────────────────────
router.get('/hostel/summary', authorize(...HOSTEL_VIEW_ROLES), hostel.summary);
router.get(
  '/hostel/students',
  authorize(...HOSTEL_VIEW_ROLES),
  query('gender').optional({ values: 'falsy' }).isString().isIn(['male', 'female']),
  query('status').optional({ values: 'falsy' }).isString().isIn(['all', 'inside', 'outside']),
  query('q').optional().isString().trim().isLength({ max: 60 }),
  query('limit').optional().isInt({ min: 1, max: 500 }).toInt(),
  validate,
  hostel.listStudents
);

export default router;
