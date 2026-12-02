import User from '../models/User.js';
import { ApiError, asyncHandler, pick } from '../utils/http.js';
import { logActivity } from '../utils/activity.js';
import { logSecurity } from '../utils/securityLog.js';
import { notifyUsers } from '../utils/notify.js';
import { STUDENT_ROLES } from '../utils/academicScope.js';
import { normalizePhoneDigits, yearOfSemester } from '../constants.js';
import { revokeSessions } from './authController.js';
import { clearAccountLocks } from '../utils/loginSecurity.js';
import { adminAllows, isStaffGrantee, moduleForRole } from '../policies.js';
import { assertIdentifiersFree, createOrRestoreUser, findDeletedAccount, graceLabel } from '../services/userRestore.js';

/**
 * Student accounts managed by a faculty Class In-Charge, and authorized
 * password resets (Class In-Charge for their students, Admin college-wide).
 *
 * The Class In-Charge class is read only from the faculty's own account
 * (department + section + inChargeYear + inChargeSemester), never from the
 * request. Account management needs that exact, stored assignment: the
 * timetable-inferred fallback some read-only views accept is not enough to
 * create logins or reset passwords. General subject-handling assignments
 * (timetable, teachingYears/teachingSections) never grant either.
 */
export function exactClassInCharge(user) {
  if (user?.role !== 'faculty') return null;
  const section = String(user.section || '').trim().toUpperCase();
  const year = Number(user.inChargeYear);
  const semester = Number(user.inChargeSemester);
  if (!user.department || !section || !year || !semester || yearOfSemester(semester) !== year) return null;
  return { department: user.department, year, section, semester };
}

const inScope = (scope, student) =>
  Boolean(scope && student) &&
  STUDENT_ROLES.includes(student.role) &&
  student.department === scope.department &&
  Number(student.year) === scope.year &&
  String(student.section || '').toUpperCase() === scope.section &&
  Number(student.semester) === scope.semester;

// No phone numbers: the Class In-Charge screen does not need them.
const CLASS_STUDENT_FIELDS = 'name title gender email role rollNo department year section semester stayType isActive lastLogin createdAt';

/** The faculty's own Class In-Charge class and its students. */
export const listClassStudents = asyncHandler(async (req, res) => {
  const scope = exactClassInCharge(req.user);
  res.set('Cache-Control', 'no-store');
  if (!scope) return res.json({ scope: null, items: [] });
  const items = await User.find({ role: { $in: STUDENT_ROLES }, ...scope })
    .select(CLASS_STUDENT_FIELDS)
    .sort({ rollNo: 1, name: 1 })
    .limit(500)
    .lean();
  res.json({ scope, items });
});

// What a Class In-Charge may set on a new student. Department, year, section
// and semester are NOT here: they are always taken from the faculty's scope.
const CLASS_STUDENT_INPUT = ['title', 'gender', 'rollNo', 'stayType', 'phone', 'parentPhone'];
const SCOPE_FIELDS = ['department', 'year', 'section', 'semester'];

/**
 * Class In-Charge creates a student login in their own class. Any attempt to
 * name another department / year / section / semester, or another role, is
 * refused outright (not silently corrected) and recorded.
 */
export const createClassStudent = asyncHandler(async (req, res) => {
  const scope = exactClassInCharge(req.user);
  if (!scope) {
    void logSecurity(req, 'USER_CREATED', { success: false, reason: 'no_class_in_charge_scope' });
    throw new ApiError(403, 'Only a Class In-Charge can create student accounts, and only for their own class');
  }

  const tampered = SCOPE_FIELDS.filter((k) => {
    const sent = req.body[k];
    if (sent === undefined || sent === null || sent === '') return false;
    return String(sent).trim().toUpperCase() !== String(scope[k]).toUpperCase();
  });
  if (req.body.role !== undefined && req.body.role !== 'student') tampered.push('role');
  if (tampered.length) {
    void logSecurity(req, 'USER_CREATED', { success: false, reason: 'scope_tampering', details: { fields: tampered, classInCharge: scope } });
    throw new ApiError(403, 'You can only create student accounts for your own Class In-Charge class');
  }

  const email = String(req.body.email).toLowerCase().trim();
  if (await User.exists({ email })) throw new ApiError(409, 'An account with this email already exists');
  // A student of this class deleted within the restore window (15 days) comes back exactly
  // as they were, with all their records (only the new password is used).
  // Any other deleted account is outside a Class In-Charge's reach.
  const prior = await findDeletedAccount(email);
  if (prior) {
    const old = prior.user;
    const ownStudent = STUDENT_ROLES.includes(prior.role) && (!old || inScope(scope, old));
    if (!ownStudent) {
      throw new ApiError(409, `This email belongs to an account deleted less than ${graceLabel()} ago that is not a student of your class. Ask an Admin to restore it by creating the same email.`);
    }
  }
  await assertIdentifiersFree(prior, { rollNo: req.body.rollNo });
  if (!prior?.user && req.body.rollNo) {
    const rawRoll = String(req.body.rollNo).trim();
    const dupeRoll = await User.exists({ rollNo: { $regex: new RegExp(`^${rawRoll.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } });
    if (dupeRoll) throw new ApiError(409, 'That register number is already in use by another student');
  }
  if (req.body.phone && req.body.parentPhone) {
    const p1 = normalizePhoneDigits(req.body.phone);
    const p2 = normalizePhoneDigits(req.body.parentPhone);
    if (p1 && p2 && p1 === p2) {
      throw new ApiError(422, 'Student mobile number and parent mobile number cannot be the same');
    }
  }

  const { user, restored } = await createOrRestoreUser(prior, {
    name: req.body.name,
    email,
    password: req.body.password,
    mustChangePassword: true, // the Class In-Charge set it: the student chooses their own at first sign-in
    role: 'student',
    ...pick(req.body, CLASS_STUDENT_INPUT),
    ...scope,
  });

  logActivity(req, restored ? 'class.student_restore' : 'class.student_create', {
    entityType: 'user',
    entityId: user._id,
    summary: `student: ${user.email}${restored ? ' (restored with previous records)' : ''}`,
  });
  void logSecurity(req, 'USER_CREATED', {
    target: user,
    entityType: 'user',
    entityId: user._id,
    details: { role: 'student', via: 'class_in_charge', ...scope, ...(restored ? { restored: true } : {}) },
  });
  void notifyUsers([user._id], {
    type: 'system',
    title: 'Your Vexon account is ready',
    message: `Sign in with ${user.email} using the password your Class In-Charge gave you.`,
  }, { push: false });

  res.status(201).json({ ...(await User.findById(user._id).select(CLASS_STUDENT_FIELDS).lean()), restored });
});

// What a Class In-Charge may change on a student of their class. Department is
// deliberately absent: moving a student to another department stays with Admin.
const CLASS_STUDENT_EDITABLE = ['title', 'gender', 'name', 'email', 'rollNo', 'phone', 'parentPhone', 'stayType', 'year', 'section', 'semester'];
const CLASS_STUDENT_DETAIL_FIELDS = `${CLASS_STUDENT_FIELDS} phone parentPhone`;
const CLASS_SCOPE_KEYS = ['year', 'section', 'semester'];

/**
 * A student of the faculty's exact Class In-Charge class, or a 403. A student
 * of another class, a staff account and an unknown id all get the same answer,
 * so the endpoint cannot be used to probe accounts outside the class.
 */
async function ownClassStudent(req, select) {
  const scope = exactClassInCharge(req.user);
  if (!scope) throw new ApiError(403, 'Only a Class In-Charge can manage student details, and only for their own class');
  const student = await User.findOne({ _id: req.params.id, role: { $in: STUDENT_ROLES }, ...scope }).select(select);
  if (!student || !inScope(scope, student)) throw new ApiError(403, 'You can only manage students of your own class');
  return { scope, student };
}

/** One student of the Class In-Charge's own class, with the details the edit form needs. */
export const getClassStudent = asyncHandler(async (req, res) => {
  const { student } = await ownClassStudent(req, CLASS_STUDENT_DETAIL_FIELDS);
  res.set('Cache-Control', 'no-store');
  res.json(student.toObject());
});

/**
 * Class In-Charge edits a student of their own class: name, login email, roll
 * number, mobiles, stay, and year / section / semester (which may move the
 * student out of the class — after that it is the new class's in-charge, or
 * Admin, who can edit them). Any other field in the request is ignored, and a
 * different department is refused outright.
 */
export const updateClassStudent = asyncHandler(async (req, res) => {
  const { scope, student } = await ownClassStudent(req, CLASS_STUDENT_DETAIL_FIELDS);
  if (req.body.department !== undefined && String(req.body.department) !== String(student.department)) {
    void logSecurity(req, 'USER_UPDATED', { target: student, success: false, reason: 'scope_tampering', entityType: 'user', entityId: student._id, details: { fields: ['department'] } });
    throw new ApiError(403, 'Only an administrator can move a student to another department');
  }

  const before = Object.fromEntries(CLASS_SCOPE_KEYS.map((k) => [k, student[k] ?? null]));
  for (const key of CLASS_STUDENT_EDITABLE) {
    if (req.body[key] === undefined) continue;
    let value = req.body[key] === '' || req.body[key] === null ? undefined : req.body[key];
    if ((key === 'name' || key === 'email' || key === 'section') && value === undefined) {
      throw new ApiError(422, `${{ name: 'Name', email: 'Email', section: 'Section' }[key]} cannot be empty`);
    }
    if (key === 'email') value = String(value).toLowerCase().trim();
    if (String(value ?? '') !== String(student[key] ?? '')) student[key] = value;
  }

  if (student.isModified('email') && (await User.exists({ email: student.email, _id: { $ne: student._id } }))) {
    throw new ApiError(409, 'An account with this email already exists');
  }
  // Checked here as well as in the model: saving with validateModifiedOnly would
  // skip the model's error when only one of title / gender changed.
  if ((student.title === 'Mr' && student.gender === 'female') || (student.title === 'Ms' && student.gender === 'male')) {
    throw new ApiError(422, `${student.title} cannot be used with gender ${student.gender === 'male' ? 'Male' : 'Female'}`);
  }
  if (student.isModified('rollNo') && student.rollNo) {
    const rawRoll = String(student.rollNo).trim();
    const dupeRoll = await User.exists({
      rollNo: { $regex: new RegExp(`^${rawRoll.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
      _id: { $ne: student._id },
    });
    if (dupeRoll) throw new ApiError(409, 'That register number is already in use by another student');
  }
  if (student.phone && student.parentPhone) {
    const p1 = normalizePhoneDigits(student.phone);
    const p2 = normalizePhoneDigits(student.parentPhone);
    if (p1 && p2 && p1 === p2) {
      throw new ApiError(422, 'Student mobile number and parent mobile number cannot be the same');
    }
  }
  if (!student.year || !student.semester) throw new ApiError(422, 'Year and semester are required');
  if (yearOfSemester(student.semester) !== student.year) {
    throw new ApiError(422, `Semester ${student.semester} belongs to year ${yearOfSemester(student.semester)}, not year ${student.year}`);
  }

  const changed = CLASS_STUDENT_EDITABLE.filter((k) => student.isModified(k));
  if (!changed.length) return res.json({ ...student.toObject(), movedOutOfClass: false });
  await student.save({ validateModifiedOnly: true });

  // Security & Logs: field names only — never the phone numbers themselves.
  const sec = { target: student, entityType: 'user', entityId: student._id, reason: 'class_in_charge_edit' };
  if (CLASS_SCOPE_KEYS.some((k) => changed.includes(k))) {
    void logSecurity(req, 'ACADEMIC_SCOPE_CHANGED', {
      ...sec,
      details: { previous: before, new: Object.fromEntries(CLASS_SCOPE_KEYS.map((k) => [k, student[k] ?? null])) },
    });
  }
  void logSecurity(req, 'USER_UPDATED', { ...sec, details: { fields: changed } });
  logActivity(req, 'class.student_update', { entityType: 'user', entityId: student._id, summary: `${student.email}: ${changed.join(', ')}` });
  void notifyUsers([student._id], {
    type: 'system',
    title: 'Your details were updated',
    message: `Your Class In-Charge updated: ${changed.join(', ')}`,
  }, { push: false });

  res.json({ ...student.toObject(), movedOutOfClass: !inScope(scope, student) });
});

/** Route guard: only Admin and Faculty reach the reset handler; anyone else gets a recorded 403. */
export function passwordResetRoles(req, _res, next) {
  // req.policyGrant: a staff account holding an additional User/Staff Management → edit policy.
  if (['admin', 'faculty', 'super_admin'].includes(req.user?.role) || req.policyGrant === true) return next();
  void logSecurity(req, 'PASSWORD_RESET_FAILED', { success: false, reason: 'role_not_permitted', entityType: 'user', details: { targetId: req.params.id } });
  next(new ApiError(403, 'You do not have permission to reset passwords'));
}

/**
 * Authorized password reset — no current password needed, because the caller
 * is not the account owner:
 *   - Admin: any account except another Admin's (and not their own — that is
 *     a self-service change with the current password).
 *   - Faculty: students of their exact Class In-Charge class only.
 *   - Everyone else: refused.
 * Afterwards every session of the target is revoked and tokenVersion bumped,
 * so the user must sign in again everywhere. No password value is ever
 * logged, returned or stored anywhere but as the bcrypt hash.
 */
export const resetUserPassword = asyncHandler(async (req, res) => {
  const actor = req.user;
  const fail = (status, message, reason, target) => {
    void logSecurity(req, 'PASSWORD_RESET_FAILED', { target, success: false, reason, entityType: 'user', entityId: target?._id });
    return new ApiError(status, message);
  };

  if (!['admin', 'faculty', 'super_admin'].includes(actor.role) && !isStaffGrantee(actor)) throw fail(403, 'You do not have permission to reset passwords', 'role_not_permitted');

  const target = await User.findById(req.params.id).select('+password +tokenVersion +failedLogins +lockUntil +lastFailedLoginAt +lockoutCount');
  if (!target) throw fail(404, 'User not found', 'target_not_found');
  if (String(target._id) === String(actor._id)) {
    throw fail(400, 'Use Change password in Account security to change your own password', 'self_reset', target);
  }

  let scope = null;
  if (actor.role === 'admin' || actor.role === 'super_admin') {
    // Admin accounts are reset through the console (forced change at next sign-in).
    if (target.role === 'admin' || target.role === 'super_admin') throw fail(403, 'Another administrator’s password cannot be reset here', 'target_is_admin', target);
    const module = moduleForRole(target.role);
    if (!adminAllows(actor, module, 'edit', target.department)) {
      throw fail(403, 'Your administrator policies do not include this action', 'policy_not_granted', target);
    }
  } else if (isStaffGrantee(actor) && target.role !== 'admin' && target.role !== 'super_admin' && adminAllows(actor, moduleForRole(target.role), 'edit', target.department)) {
    // Additional policy (User / Staff Management → edit) granted to this staff account.
  } else {
    scope = exactClassInCharge(actor);
    if (!scope) throw fail(403, 'Only a Class In-Charge can reset student passwords', 'no_class_in_charge_scope', target);
    if (!inScope(scope, target)) throw fail(403, 'You can only reset passwords for students in your own class', 'target_out_of_scope', target);
  }

  target.password = req.body.newPassword;
  // Whoever reset it knows it: an ordinary user chooses their own at next sign-in. (Admin and IT support accounts are never reset here.)
  if (target.role !== 'admin' && target.role !== 'super_admin') target.mustChangePassword = true;
  target.tokenVersion = (target.tokenVersion || 0) + 1;
  target.failedLogins = 0;
  target.lockUntil = undefined;
  target.lastFailedLoginAt = undefined;
  target.lockoutCount = 0;
  await target.save();
  await clearAccountLocks(target._id);

  const signedOut = await revokeSessions({ user: target._id }, 'password_reset');
  const reason = typeof req.body.reason === 'string' && req.body.reason.trim() ? req.body.reason.trim() : undefined;
  const sec = { target, entityType: 'user', entityId: target._id };
  logActivity(req, 'auth.password_reset_by_staff', { entityType: 'user', entityId: target._id, summary: `${target.email} by ${actor.role}` });
  void logSecurity(req, 'PASSWORD_RESET', {
    ...sec,
    reason,
    details: { via: actor.role === 'admin' || actor.role === 'super_admin' ? actor.role : 'class_in_charge', ...(scope ? { classInCharge: scope } : {}), sessionsRevoked: signedOut },
  });
  if (signedOut) void logSecurity(req, 'FORCED_LOGOUT', { ...sec, reason: 'password_reset', details: { sessions: signedOut } });
  void notifyUsers([target._id], {
    type: 'system',
    title: 'Your password was reset',
    message: `Your password was reset by your ${actor.role === 'faculty' ? 'Class In-Charge' : 'administrator'}. Sign in with the new password.`,
    link: '/settings/security',
  }, { push: false });

  res.set('Cache-Control', 'no-store');
  res.json({ message: 'Password reset. The user has been signed out everywhere and must sign in with the new password.', sessionsRevoked: signedOut });
});
