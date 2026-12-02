import { Assessment, MoodCheckIn } from '../../models/wellness.model.js';
import { LearningProfile } from '../../models/learning-profile.model.js';
import { StudyTask } from '../../models/planner.model.js';
import { getSafeLearningPreferences } from '../learningProfile/assessment.definition.js';

export async function getPersonalContext(userId, context) {
  const summaries = {};
  if (context.includeMoodSummary) {
    const records = await MoodCheckIn.find({ userId, isDeleted: { $ne: true } }).sort({ localDate: -1 }).limit(7).lean();
    summaries.moodSummary = JSON.stringify(records.map(({ localDate, mood, intensity }) => ({ localDate, mood, intensity }))).slice(0, 2000);
  }
  if (context.includeAssessmentSummary) {
    const [records, learningProfile] = await Promise.all([
      Assessment.find({ userId }).sort({ completedAt: -1 }).limit(3).lean(),
      LearningProfile.findOne({ userId, assessmentStatus: 'COMPLETED' }).lean(),
    ]);
    summaries.assessmentSummary = JSON.stringify({
      assessmentResults: records.map(({ totalScore, resultCategory, assessmentVersion, completedAt }) => ({
        totalScore,
        resultCategory,
        assessmentVersion,
        completedAt,
      })),
      learningProfile: {
        kind: 'self-reported, non-clinical learning preferences',
        preferences: getSafeLearningPreferences(learningProfile),
      },
    }).slice(0, 3000);
  }
  if (context.includeStudySummary) {
    const records = await StudyTask.find({ userId, isDeleted: { $ne: true } }).sort({ scheduledDate: 1 }).limit(20).lean();
    summaries.studySummary = JSON.stringify(records.map(({ title, scheduledDate, status, priority }) => ({ title, scheduledDate, status, priority }))).slice(0, 2000);
  }
  return summaries;
}
