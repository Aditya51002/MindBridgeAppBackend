import mongoose from 'mongoose';

const timestamps = { timestamps: true };

const moodCheckInSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  syncId: { type: String },
  syncAt: { type: Date },
  isDeleted: { type: Boolean, default: false },
  localDate: { type: String, required: true },
  mood: { type: String, enum: ['VERY_HAPPY', 'HAPPY', 'NEUTRAL', 'LOW', 'VERY_LOW'], required: true },
  intensity: { type: Number, min: 1, max: 5, required: true },
  note: { type: String, maxlength: 2000 },
}, timestamps);
moodCheckInSchema.index({ userId: 1, localDate: 1 }, { unique: true });
moodCheckInSchema.index({ userId: 1, syncId: 1 }, { unique: true, partialFilterExpression: { syncId: { $type: 'string' } } });
moodCheckInSchema.index({ userId: 1, updatedAt: 1 });
moodCheckInSchema.index({ userId: 1, syncAt: 1 });

const assessmentSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  totalScore: { type: Number, required: true, min: 0 },
  resultCategory: { type: String, required: true },
  assessmentVersion: { type: String, required: true },
  completedAt: { type: Date, required: true },
  answers: [{
    questionId: { type: String, required: true },
    selectedScore: { type: Number, required: true },
    _id: false,
  }],
}, timestamps);
assessmentSchema.index({ userId: 1, completedAt: -1 });

const journalSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  syncId: { type: String },
  syncAt: { type: Date },
  isDeleted: { type: Boolean, default: false },
  date: { type: String, required: true },
  prompt: { type: String, required: true, maxlength: 500 },
  content: { type: String, required: true, maxlength: 10000 },
  mood: { type: String, enum: ['VERY_HAPPY', 'HAPPY', 'NEUTRAL', 'LOW', 'VERY_LOW'] },
}, timestamps);
journalSchema.index({ userId: 1, syncId: 1 }, { unique: true, partialFilterExpression: { syncId: { $type: 'string' } } });
journalSchema.index({ userId: 1, updatedAt: 1 });
journalSchema.index({ userId: 1, syncAt: 1 });

export const MoodCheckIn = mongoose.models?.MoodCheckIn || mongoose.model('MoodCheckIn', moodCheckInSchema);
export const Assessment = mongoose.models?.Assessment || mongoose.model('Assessment', assessmentSchema);
export const JournalEntry = mongoose.models?.JournalEntry || mongoose.model('JournalEntry', journalSchema);
