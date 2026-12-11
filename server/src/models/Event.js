import mongoose from 'mongoose';
import { EVENT_CATEGORIES } from '../constants.js';

const { Schema } = mongoose;

const registrationSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: ['registered', 'waitlisted', 'attended', 'pending', 'rejected'], default: 'registered' },
    registeredAt: { type: Date, default: Date.now },
    attendanceDays: [
      {
        date: { type: String, required: true }, // 'YYYY-MM-DD'
        attended: { type: Boolean, default: false },
        markedBy: { type: Schema.Types.ObjectId, ref: 'User' },
        markedAt: { type: Date, default: Date.now },
      },
    ],
  },
  { _id: false }
);

const eventSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, required: true, trim: true, maxlength: 5000 },
    category: { type: String, enum: EVENT_CATEGORIES, default: 'other' },
    club: { type: Schema.Types.ObjectId, ref: 'Club' },
    organizer: { type: Schema.Types.ObjectId, ref: 'User', required: true },

    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    registrationDeadline: Date,
    venue: { type: String, required: true, trim: true, maxlength: 160 },
    poster: String,
    tags: [{ type: String, trim: true, lowercase: true, maxlength: 40 }],

    facultyCoordinators: [{ type: Schema.Types.ObjectId, ref: 'User' }],

    // Participation limit (0 = unlimited). `registeredCount` is maintained
    // atomically so concurrent registrations can never exceed capacity.
    capacity: { type: Number, default: 0, min: 0, max: 100000 },
    registeredCount: { type: Number, default: 0, min: 0 },
    registrations: { type: [registrationSchema], default: [] },

    requireApproval: { type: Boolean, default: false },
    isFeatured: { type: Boolean, default: false },
  },
  { timestamps: true, toJSON: { versionKey: false } }
);

eventSchema.index({ startDate: 1, category: 1 });
eventSchema.index({ club: 1, startDate: 1 });
eventSchema.index({ facultyCoordinators: 1 });
eventSchema.index({ 'registrations.user': 1 });
eventSchema.index(
  { title: 'text', description: 'text', tags: 'text', venue: 'text' },
  { weights: { title: 6, tags: 3, venue: 1, description: 1 }, name: 'event_text' }
);

eventSchema.pre('validate', function checkDates() {
  if (this.startDate && this.endDate && this.endDate < this.startDate) {
    this.invalidate('endDate', 'End date must be after start date');
  }
  if (this.registrationDeadline && this.endDate && this.registrationDeadline > this.endDate) {
    this.invalidate('registrationDeadline', 'Registration deadline must be before the event ends');
  }
});

export default mongoose.model('Event', eventSchema);
