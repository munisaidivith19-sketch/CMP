import crypto from 'node:crypto';
import GatePass, { generateGatePassSecurityCode, normalizeGateCode } from '../models/GatePass.js';
import TimetableSlot from '../models/TimetableSlot.js';
import User from '../models/User.js';
import { env } from '../config/env.js';
import { ApiError } from '../utils/http.js';
import { distanceMeters } from '../utils/geo.js';
import { facultyClasses, inClasses } from '../utils/academicScope.js';
import { notifyUsers } from '../utils/notify.js';
import { sendParentMessage } from './otp/otpService.js';
import { renderExitSms } from './otp/providers/collegeSmsProvider.js';

export const RETURN_QR_PREFIX = 'CCRT:';

// A device whose clock is further off than this is not lined up with ours: its
// `sentAt` is ignored and the reading's age is judged on the server clock alone.
export const MAX_CLOCK_SKEW_MS = 24 * 3600 * 1000;

export const LOCATION_MESSAGES = {
  outside_geofence: 'Your current location could not be verified as being within the campus area. Please enter the campus and try again.',
  low_accuracy: 'Your current location is not accurate enough. Please move to an open area and try again.',
  stale_location: 'Your location information is outdated. Please try again.',
};

/**
 * Decide a single location reading against the configured campus geofence.
 * Distance is computed here from the raw coordinates; nothing the client
 * claims about distance or verification is used. Distance is compared at
 * centimeter precision so a reading exactly on the radius counts as inside.
 *
 * A precise reading (accuracy within the configured limit) is judged by its
 * point alone. A less precise one — typical indoors, where the device falls
 * back to Wi-Fi / cell positioning — is still accepted when its whole
 * uncertainty circle lies inside the campus (distance + accuracy ≤ radius):
 * wherever the student really is within that error, they are on campus. A
 * circle that crosses the boundary cannot be decided and stays low_accuracy;
 * one entirely beyond it is outside_geofence.
 *
 * Freshness: `timestamp` is stamped by the device's clock, which on many
 * phones and PCs is off from ours by more than the whole age limit. When the
 * client also says when it sent the reading (`sentAt`, same device clock) and
 * that clock is within MAX_CLOCK_SKEW_MS of ours, the age is measured on the
 * device clock (sentAt − timestamp), so a wrong clock does not make every
 * reading look stale. Otherwise the server clock is used. Either way the
 * reading must be at most maxAgeSeconds old.
 */
export function evaluateLocation({ latitude, longitude, accuracy, timestamp, sentAt }, now = Date.now()) {
  const cfg = env.location;
  const distance = distanceMeters({ latitude: cfg.collegeLatitude, longitude: cfg.collegeLongitude }, { latitude, longitude });
  const d = Math.round(distance * 100) / 100;
  const precise = accuracy <= cfg.maxAccuracyMeters;
  const takenAt = new Date(timestamp).getTime();
  const sent = sentAt === undefined || sentAt === null ? Number.NaN : new Date(sentAt).getTime();
  const reference = Number.isFinite(sent) && Math.abs(now - sent) <= MAX_CLOCK_SKEW_MS ? sent : now;
  let reason = null;
  if (Math.abs(reference - takenAt) > cfg.maxAgeSeconds * 1000) reason = 'stale_location';
  else if (precise) reason = d > cfg.radiusMeters ? 'outside_geofence' : null;
  else if (d + accuracy <= cfg.radiusMeters) reason = null; // certainly inside, even at the edge of the error
  else reason = d - accuracy > cfg.radiusMeters ? 'outside_geofence' : 'low_accuracy';
  return { distance, reason };
}

/**
 * Give an active (student-outside) pass a fresh return credential: an opaque
 * random QR token plus a short spoken code in the existing gate-code format.
 * Any earlier return credential for the pass stops working.
 *
 * `override` ({ by, reason }) is an Admin issuing it without a location check:
 * it is recorded on the pass as such, never as a verified location.
 */
export async function issueReturnCredential(passId, studentId, now = new Date(), override = null) {
  const minutes = override ? env.location.returnOverrideMinutes : env.location.returnCredentialMinutes;
  const expiresAt = new Date(now.getTime() + minutes * 60000);
  const stamp = override
    ? { returnOverride: { by: override.by, at: now, reason: override.reason } }
    : { returnLocationVerifiedAt: now };
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const token = crypto.randomBytes(24).toString('base64url');
    const code = generateGatePassSecurityCode();
    try {
      const pass = await GatePass.findOneAndUpdate(
        { _id: passId, student: studentId, status: 'active', actualExit: { $ne: null } },
        { $set: { returnToken: token, returnCode: code, returnCredentialExpiresAt: expiresAt, ...stamp } },
        { returnDocument: 'after' }
      );
      if (!pass) throw new ApiError(409, 'This gate pass is no longer waiting for your return');
      return { token, code, expiresAt };
    } catch (err) {
      if (err?.code !== 11000) throw err; // another pass holds this code right now — draw again
    }
  }
  throw new ApiError(503, 'Could not create a return code. Please try again.');
}

/** "CCRT:<token>" from a scanned QR, or a typed 4-character return code. */
export function parseReturnCredential(input) {
  const raw = String(input ?? '').trim();
  if (raw.toUpperCase().startsWith(RETURN_QR_PREFIX)) {
    const token = raw.slice(RETURN_QR_PREFIX.length);
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw new ApiError(422, 'This QR code is not a return pass');
    return { returnToken: token };
  }
  const code = normalizeGateCode(raw);
  if (!code) throw new ApiError(422, 'Enter a valid 4-character return code (letters and numbers)');
  return { returnCode: code };
}

/**
 * Faculty assigned to the student's current class (department + year +
 * section + semester), via the same timetable / class in-charge assignment
 * used for faculty scope everywhere else. Never the whole department.
 */
export async function assignedFacultyIds(student) {
  if (!student?.department || !student?.section) return [];
  const teaching = await TimetableSlot.find({ department: student.department, section: student.section, isActive: true, isBreak: { $ne: true } }).distinct('faculty');
  const candidates = await User.find({
    role: 'faculty',
    isActive: true,
    $or: [{ _id: { $in: teaching } }, { department: student.department, section: student.section }],
  })
    .select('department section teachingYears')
    .lean();
  const assigned = await Promise.all(candidates.map(async (f) => (inClasses(await facultyClasses(f), student) ? f._id : null)));
  return assigned.filter(Boolean);
}

export const fmtParts = (date) => {
  const tz = env.timezone;
  return {
    date: new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: '2-digit', month: '2-digit', year: 'numeric' }).format(date),
    time24: new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(date),
    time12: new Intl.DateTimeFormat('en-IN', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true }).format(date).toUpperCase(),
  };
};

/**
 * Tell the parent (SMS provider) that the student has left campus. Call only
 * after the exit has been committed. The number is the pass holder's
 * registered parent mobile from their account (falling back to the one
 * captured on the pass), never anything from the request. Never throws.
 */
export async function notifyExited({ pass, student, exitedAt }) {
  const holder = await User.findById(student._id || student).select('parentPhone name').lean().catch(() => null);
  const to = holder?.parentPhone || pass.parentPhone;
  if (!to) return { parentSent: false };
  const { date, time12 } = fmtParts(exitedAt);
  const parentSent = await sendParentMessage({
    to,
    kind: 'gate_pass_exit',
    message: renderExitSms({ studentName: student.name || holder?.name || 'Your ward', date, time: time12 }),
  });
  return { parentSent };
}

/**
 * Tell the student's assigned class faculty (in-app + push) that the student is
 * back. No SMS goes to the parent on return. Call only after the return has
 * been committed. Never throws.
 */
export async function notifyReturned({ pass, student, returnedAt }) {
  const { date, time24 } = fmtParts(returnedAt);
  const facultyIds = await assignedFacultyIds(student).catch((err) => {
    console.error('[gate-pass] could not resolve class faculty:', err.message);
    return [];
  });
  // Security-verified return only (this runs from the gate's IN record), to
  // the student's own class faculty only; a faculty member may switch these
  // off, and the Android app hides the text on the lock screen.
  await notifyUsers(facultyIds, {
    type: 'gate_pass',
    title: '🔔 Student Returned to Campus',
    message: `${student.name} — Roll No: ${student.rollNo || '—'} has returned to the campus.\nDate: ${date}\nTime: ${time24}`,
    link: `/gate-pass/${pass._id}`,
  }, { category: 'student_entry', eventKey: `returned:${pass._id}` });
  return { facultyNotified: facultyIds.length };
}
