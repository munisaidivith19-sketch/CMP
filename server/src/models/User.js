import { FIRST_SIGN_IN_TERMS_ROLES } from '../legal/registry.js';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { GENDERS, OPTIONAL_NOTIFICATION_CATEGORIES, REMINDER_MINUTES, ROLES, STAY_TYPES, TITLES, yearOfSemester } from '../constants.js';
import { isLooseEmail } from '../utils/strings.js';

const { Schema } = mongoose;

const achievementSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 500 },
    date: Date,
  },
  { _id: true }
);

const tagList = {
  type: [{ type: String, trim: true, lowercase: true, maxlength: 40 }],
  validate: [(v) => v.length <= 25, 'Too many items (max 25)'],
  default: [],
};

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    // Honorific + gender chosen by the admin when the login is created.
    title: { type: String, enum: TITLES },
    gender: { type: String, enum: GENDERS },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      // Same rule as the old /^\S+@\S+\.\S+$/ match (empty values left to
      // `required`), checked in linear time: the regex backtracked for minutes.
      validate: { validator: (v) => v == null || v === '' || isLooseEmail(v), message: 'Invalid email' },
    },
    password: { type: String, required: true, minlength: 8, select: false },
    role: { type: String, enum: ROLES, default: 'student', index: true },

    // Academic profile
    department: { type: String, trim: true, maxlength: 80, index: true },
    year: { type: Number, min: 1, max: 6 },
    // Class section + current semester drive the timetable and attendance roster.
    // Assigned by an administrator (never self-assigned by students).
    section: { type: String, trim: true, uppercase: true, maxlength: 10, index: true },
    semester: { type: Number, min: 1, max: 12 },
    // Set when a promotion past the final semester makes this student an alumnus.
    graduatedAt: Date,
    // Faculty only: the years/sections they are cleared to teach. An upper bound
    // on timetable assignment — actual permissions come from TimetableSlot rows.
    teachingYears: { type: [{ type: Number, min: 1, max: 4 }], default: undefined },
    teachingSections: { type: [{ type: String, trim: true, uppercase: true, maxlength: 10 }], default: undefined },
    // Faculty only: the exact class they are Class In-Charge of ("Our Class").
    // `department` + `section` above already name it — Gate Pass routes
    // approvals on those two and they stay the single source — and these two
    // complete the identity, so the class is exact rather than inferred.
    // Distinct from teachingYears, which is the general years handled.
    inChargeYear: { type: Number, min: 1, max: 4 },
    inChargeSemester: { type: Number, min: 1, max: 8 },
    rollNo: { type: String, trim: true, uppercase: true, maxlength: 30 },
    // Staff (faculty / HOD / principal) identifier, assigned by an administrator.
    employeeId: { type: String, trim: true, maxlength: 30 },
    // Student residence type.
    stayType: { type: String, enum: STAY_TYPES },
    // Only meaningful for students; never shown to classmates, only to staff.
    parentPhone: { type: String, trim: true, maxlength: 20 },
    // Short-lived lock while a gate pass request is being created, so parallel
    // requests cannot each pass the "one open pass" check. Never returned.
    gatePassLockUntil: { type: Date, select: false },
    designation: { type: String, trim: true, maxlength: 80 }, // faculty
    bio: { type: String, trim: true, maxlength: 500 },
    avatar: String,
    phone: { type: String, trim: true, maxlength: 20 },

    interests: tagList,
    skills: tagList,
    extracurriculars: tagList,
    achievements: { type: [achievementSchema], default: [] },

    clubs: [{ type: Schema.Types.ObjectId, ref: 'Club' }],

    // Module policies (policies.js). Only meaningful for role 'admin'. An admin
    // with policyManaged = true is deny-by-default and may use only the modules
    // and actions granted here (middleware/adminPolicy.js); an admin without it
    // is a legacy, unrestricted admin. Written only by the policy service —
    // never copied from a request body by any other path.
    policyManaged: { type: Boolean, default: false },
    policies: {
      type: [
        {
          _id: false,
          module: { type: String, required: true, maxlength: 40 },
          actions: { type: [{ type: String, maxlength: 20 }], default: [] },
          scope: { type: String, enum: ['campus', 'department'], default: 'campus' },
          department: { type: String, trim: true, maxlength: 80 },
        },
      ],
      default: [],
    },
    // Delegation limits (policies.js → normalizeDelegation / rolesFor / policyCap).
    // Only meaningful for a policy-managed admin; written only by IT support
    // (PUT /console/admins/:id/delegation). Each list narrows what the module
    // policies allow; null / missing means "no extra limit" so existing admins
    // keep exactly their current access.
    delegation: {
      createRoles: { type: [{ type: String, maxlength: 20 }], default: undefined },
      assignRoles: { type: [{ type: String, maxlength: 20 }], default: undefined },
      grantablePolicies: {
        type: [
          {
            _id: false,
            module: { type: String, required: true, maxlength: 40 },
            actions: { type: [{ type: String, maxlength: 20 }], default: [] },
            scope: { type: String, enum: ['campus', 'department'], default: 'campus' },
            department: { type: String, trim: true, maxlength: 80 },
          },
        ],
        default: undefined,
      },
      updatedAt: Date,
      updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    },
    // Set when IT support issues a temporary password: every request except
    // the account routes is refused until the user picks their own password.
    mustChangePassword: { type: Boolean, default: false },
    // Set once, when an account is created in a FIRST_SIGN_IN_TERMS_ROLES role
    // (legal/registry.js): the Terms must be accepted before anything else,
    // including the password change. Cleared for good when accepted
    // (services/legal.js). No default, so existing accounts are never asked.
    termsAcceptancePending: { type: Boolean },
    // Who provisioned this account (IT support for admin accounts).
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },

    // Security
    isActive: { type: Boolean, default: true },
    // Soft delete: a deleted account keeps its _id (and every record linked to
    // it) but is invisible to the app — see the query filter below. Until
    // purgeAt (15 days later by default) creating an account again with the same
    // email restores it; after that it is removed for good (services/userRestore.js).
    deletedAt: { type: Date, default: null, index: true },
    deletedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    purgeAt: { type: Date, index: { sparse: true } },
    tokenVersion: { type: Number, default: 0, select: false },
    // Failed sign-ins across every network since the last success (24 h cooldown).
    // The 3-strike lock itself is per network, in LoginThrottle (utils/loginSecurity.js);
    // lockUntil is the account-wide backstop reached only by a distributed guess.
    failedLogins: { type: Number, default: 0, select: false },
    lockUntil: { type: Date, select: false },
    lastFailedLoginAt: { type: Date, select: false },
    lockoutCount: { type: Number, default: 0, select: false },
    // Short per-account lease held while one sign-in attempt is being checked,
    // so parallel password guesses are processed one at a time and cannot all
    // read the same failedLogins count (racing past the lockout).
    loginBusyUntil: { type: Date, select: false },
    lastLogin: Date,
    lastSeenAt: Date, // last Socket.io disconnect (chat "last seen")

    // Password reset: only a SHA-256 hash of the emailed token is stored.
    resetTokenHash: { type: String, select: false },
    resetTokenExpires: { type: Date, select: false },

    // Expo push tokens for the Android app (one per installed device), each
    // bound to the session that registered it: revoking or signing out that
    // session drops the token, and only tokens of live sessions get pushes.
    pushTokens: {
      type: [{ token: { type: String, maxlength: 200 }, addedAt: { type: Date, default: Date.now }, session: { type: Schema.Types.ObjectId, ref: 'Session' } }],
      default: [],
      select: false,
    },
    // Optional notification categories this user switched off, and how many
    // minutes before a class the next-period reminder comes.
    notificationPrefs: {
      disabled: { type: [{ type: String, enum: OPTIONAL_NOTIFICATION_CATEGORIES }], default: [] },
      reminderMinutes: { type: Number, enum: REMINDER_MINUTES, default: 10 },
    },
  },
  { timestamps: true }
);

userSchema.index({ role: 1, department: 1, year: 1, section: 1, semester: 1 }, { name: 'class_roster' });
userSchema.index(
  { employeeId: 1 },
  { unique: true, name: 'unique_employee_id', partialFilterExpression: { employeeId: { $type: 'string' } } }
);
userSchema.index(
  { rollNo: 1 },
  { unique: true, name: 'unique_roll_no', partialFilterExpression: { rollNo: { $type: 'string' } } }
);
userSchema.index(
  { name: 'text', department: 'text', skills: 'text', interests: 'text' },
  { weights: { name: 5, skills: 3, interests: 2, department: 1 }, name: 'user_text' }
);

/**
 * Class In-Charge integrity: the in-charge year and semester are a faculty-only
 * pair, must come together, need a section to complete the class, and the
 * semester must belong to the year (year 3 → semester 5 or 6). Enforced on the
 * model so every write path — create, admin edit, seed — obeys the same rule.
 */
// Every write path that creates an account (admin form, imports, scripts) gets
// the first-sign-in Terms requirement for these roles.
userSchema.pre('validate', function markFirstSignInTerms() {
  if (this.isNew && this.termsAcceptancePending === undefined && FIRST_SIGN_IN_TERMS_ROLES.includes(this.role)) {
    this.termsAcceptancePending = true;
  }
});

userSchema.pre('validate', function checkClassInCharge() {
  const hasYear = this.inChargeYear != null;
  const hasSemester = this.inChargeSemester != null;
  if (!hasYear && !hasSemester) return;
  if (this.role !== 'faculty') {
    this.invalidate('inChargeYear', 'In-charge year and semester apply to faculty accounts only');
  } else if (hasYear !== hasSemester) {
    this.invalidate(hasYear ? 'inChargeSemester' : 'inChargeYear', 'Set both the in-charge year and the in-charge semester');
  } else if (!this.section) {
    this.invalidate('section', 'Choose the Class In Charge section for this in-charge year and semester');
  } else if (yearOfSemester(this.inChargeSemester) !== this.inChargeYear) {
    this.invalidate(
      'inChargeSemester',
      `Semester ${this.inChargeSemester} belongs to year ${yearOfSemester(this.inChargeSemester)}, not year ${this.inChargeYear}`
    );
  }
});

userSchema.pre('validate', function checkTitleGender() {
  if (this.title === 'Mr' && this.gender === 'female') this.invalidate('title', 'Mr cannot be used with gender Female');
  if (this.title === 'Ms' && this.gender === 'male') this.invalidate('title', 'Ms cannot be used with gender Male');
});

/**
 * Whenever a query asks for a user's `name` (including every populate() that
 * selects it) also fetch `title`, so each card and list can show "Dr. Mohan
 * Babu" without editing every select string in the controllers.
 */
userSchema.pre(['find', 'findOne', 'findOneAndUpdate'], function includeTitle() {
  const fields = this.projection();
  if (fields && fields.name === 1 && fields.title === undefined && !Object.values(fields).includes(0)) this.select('title');
});

/**
 * Deleted accounts are hidden from every query — sign-in, lists, search,
 * counts, populate(), updates — exactly as if the document were gone. A query
 * that names `deletedAt` itself, or sets the `withDeleted` option, sees them.
 */
const SOFT_DELETE_OPS = [
  'find', 'findOne', 'findOneAndUpdate', 'findOneAndDelete', 'findOneAndReplace',
  'countDocuments', 'distinct', 'updateOne', 'updateMany', 'replaceOne', 'deleteOne', 'deleteMany',
];
userSchema.pre(SOFT_DELETE_OPS, { document: false, query: true }, function hideDeleted() {
  if (!this.getOptions().withDeleted && this.getFilter().deletedAt === undefined) this.where({ deletedAt: null });
});
userSchema.pre('aggregate', function hideDeletedAggregate() {
  const pipeline = this.pipeline();
  const first = pipeline[0] && Object.keys(pipeline[0])[0];
  if (!this.options?.withDeleted && !['$geoNear', '$search', '$searchMeta', '$vectorSearch'].includes(first)) {
    pipeline.unshift({ $match: { deletedAt: null } });
  }
});

userSchema.pre('save', async function hashPassword() {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, 12);
});

userSchema.methods.comparePassword = function comparePassword(candidate) {
  return bcrypt.compare(candidate, this.password);
};

userSchema.set('toJSON', {
  versionKey: false,
  transform: (_doc, ret) => {
    delete ret.password;
    delete ret.tokenVersion;
    delete ret.failedLogins;
    delete ret.lockUntil;
    delete ret.resetTokenHash;
    delete ret.resetTokenExpires;
    delete ret.pushTokens;
    delete ret.deletedAt;
    delete ret.deletedBy;
    delete ret.purgeAt;
    return ret;
  },
});

export const PUBLIC_USER_FIELDS = 'name title gender email role department year section semester avatar designation employeeId';

export default mongoose.model('User', userSchema);
