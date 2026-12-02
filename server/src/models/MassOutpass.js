import mongoose from 'mongoose';

const { Schema } = mongoose;

/** Why a hosteller did not get a pass in an institutional mass outpass. */
export const MASS_OUTPASS_REASONS = {
  no_parent_phone: 'No parent mobile number on file. Ask the administrator to add it, then request a normal gate pass.',
  already_outside: 'Already outside campus on another gate pass.',
  already_approved: 'Already has an approved gate pass that has not been used yet.',
  invalid_record: 'The student record is incomplete, so the pass could not be created.',
  create_failed: 'The pass could not be created because of a server error. Request a normal gate pass.',
};

/**
 * One institutional mass outpass authorised by the Principal, with every
 * hosteller who did NOT get a pass and why. The details are copied at the
 * time, so the list still reads correctly if a student's record changes later.
 */
const notIssuedSchema = new Schema(
  {
    student: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, trim: true, maxlength: 120 },
    rollNo: { type: String, trim: true, maxlength: 40 },
    department: { type: String, trim: true, maxlength: 80 },
    year: Number,
    section: { type: String, trim: true, maxlength: 10 },
    reason: { type: String, enum: Object.keys(MASS_OUTPASS_REASONS), required: true },
    reasonText: { type: String, trim: true, maxlength: 300 },
    // Technical detail for create_failed / invalid_record (shown to staff only).
    detail: { type: String, trim: true, maxlength: 300 },
  },
  { _id: false }
);

const massOutpassSchema = new Schema(
  {
    by: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    description: { type: String, trim: true, maxlength: 500 },
    regarding: { type: String, trim: true, maxlength: 40 },
    fromDate: { type: Date, required: true },
    toDate: { type: Date, required: true, index: true },
    totalHostelers: { type: Number, default: 0 },
    issuedCount: { type: Number, default: 0 },
    status: { type: String, enum: ['running', 'done'], default: 'running' },
    notIssued: { type: [notIssuedSchema], default: [] },
  },
  { timestamps: true, toJSON: { versionKey: false } }
);

massOutpassSchema.index({ 'notIssued.student': 1, toDate: -1 });

export default mongoose.model('MassOutpass', massOutpassSchema);
