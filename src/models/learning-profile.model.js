import mongoose from 'mongoose';

const learningProfileSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  profileVersion: { type: Number, default: 0 },
  assessmentVersion: { type: String, required: true },
  assessmentStatus: {
    type: String,
    enum: ['IN_PROGRESS', 'COMPLETED', 'SKIPPED'],
    default: 'IN_PROGRESS',
  },
  answers: { type: mongoose.Schema.Types.Mixed, default: {} },
  completionPercentage: { type: Number, min: 0, max: 100, default: 0 },
  baseline: { type: mongoose.Schema.Types.Mixed, default: null },
  currentPreferences: { type: mongoose.Schema.Types.Mixed, default: null },
  derivedPreferences: { type: mongoose.Schema.Types.Mixed, default: {} },
  startedAt: { type: Date },
  completedAt: { type: Date },
}, { timestamps: true });

const learningProfileSnapshotSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  profileVersion: { type: Number, required: true },
  assessmentVersion: { type: String, required: true },
  answers: { type: mongoose.Schema.Types.Mixed, required: true },
  profileData: { type: mongoose.Schema.Types.Mixed, required: true },
  source: { type: String, enum: ['ASSESSMENT', 'USER_EDIT'], required: true },
}, { timestamps: true });

learningProfileSnapshotSchema.index({ userId: 1, profileVersion: 1 }, { unique: true });
learningProfileSnapshotSchema.index({ userId: 1, createdAt: -1 });

export const LearningProfile = mongoose.models?.LearningProfile
  || mongoose.model('LearningProfile', learningProfileSchema);
export const LearningProfileSnapshot = mongoose.models?.LearningProfileSnapshot
  || mongoose.model('LearningProfileSnapshot', learningProfileSnapshotSchema);
