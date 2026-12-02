import mongoose from 'mongoose';

const timestamps = { timestamps: true };

const subjectSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  name: { type: String, required: true, trim: true, maxlength: 200 },
}, timestamps);
subjectSchema.index({ userId: 1, updatedAt: -1 });

const studyPlanSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  title: { type: String, required: true, maxlength: 300 },
  summary: { type: String, maxlength: 2000 },
  status: { type: String, enum: ['DRAFT', 'ACCEPTED', 'ACTIVE', 'COMPLETED', 'ARCHIVED', 'REJECTED'], default: 'DRAFT' },
  acceptedAt: { type: Date },
  rejectedAt: { type: Date },
  archivedAt: { type: Date },
  sessions: [{ type: mongoose.Schema.Types.Mixed }],
  educationalSources: [{ type: mongoose.Schema.Types.Mixed }],
}, timestamps);
studyPlanSchema.index({ userId: 1, updatedAt: -1 });

const taskSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  syncId: { type: String },
  syncAt: { type: Date },
  isDeleted: { type: Boolean, default: false },
  subjectId: { type: String },
  title: { type: String, required: true, maxlength: 300 },
  description: { type: String, maxlength: 2000 },
  date: { type: String },
  scheduledDate: { type: String },
  startTime: { type: String },
  estimatedDurationMinutes: { type: Number, min: 1 },
  priority: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH'] },
  status: { type: String, enum: ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] },
  completedAt: { type: Date },
  studyPlanId: { type: String },
  source: { type: String, enum: ['MANUAL', 'AI_GENERATED'] },
  completed: { type: Boolean, default: false },
}, timestamps);
taskSchema.index({ userId: 1, syncId: 1 }, { unique: true, partialFilterExpression: { syncId: { $type: 'string' } } });
taskSchema.index({ userId: 1, updatedAt: 1 });
taskSchema.index({ userId: 1, syncAt: 1 });
taskSchema.index({ userId: 1, scheduledDate: 1 });

const sessionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  subjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject' },
  title: { type: String, required: true, maxlength: 300 },
  description: { type: String, maxlength: 2000 },
  date: { type: String, required: true },
  startTime: { type: String, required: true },
  endTime: { type: String, required: true },
  durationMinutes: { type: Number, required: true, min: 1 },
  sessionType: { type: String, enum: ['FOCUS', 'SHORT_BREAK', 'LONG_BREAK'], required: true },
  priority: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH'], required: true },
  status: { type: String, enum: ['SCHEDULED', 'COMPLETED', 'CANCELLED'], default: 'SCHEDULED' },
}, timestamps);
sessionSchema.index({ userId: 1, date: 1 });

export const Subject = mongoose.models?.Subject || mongoose.model('Subject', subjectSchema);
export const StudyPlan = mongoose.models?.StudyPlan || mongoose.model('StudyPlan', studyPlanSchema);
export const StudyTask = mongoose.models?.StudyTask || mongoose.model('StudyTask', taskSchema);
export const StudySession = mongoose.models?.StudySession || mongoose.model('StudySession', sessionSchema);
