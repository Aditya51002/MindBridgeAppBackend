import { Assessment, MoodCheckIn } from '../../models/wellness.model.js';
import { StudyTask } from '../../models/planner.model.js';

export async function getPersonalContext(userId, context) {
  const sections = [];
  if (context.includeMoodSummary) {
    const records = await MoodCheckIn.find({ userId, isDeleted: { $ne: true } }).sort({ localDate: -1 }).limit(7).lean();
    sections.push(`Recent mood check-ins: ${JSON.stringify(records.map(({ localDate, mood, intensity }) => ({ localDate, mood, intensity })))}`);
  }
  if (context.includeAssessmentSummary) {
    const records = await Assessment.find({ userId }).sort({ completedAt: -1 }).limit(3).lean();
    sections.push(`Recent assessments: ${JSON.stringify(records.map(({ totalScore, resultCategory, assessmentVersion, completedAt }) => ({ totalScore, resultCategory, assessmentVersion, completedAt })))}`);
  }
  if (context.includeStudySummary) {
    const records = await StudyTask.find({ userId, isDeleted: { $ne: true } }).sort({ scheduledDate: 1 }).limit(20).lean();
    sections.push(`Study tasks: ${JSON.stringify(records.map(({ title, scheduledDate, status, priority }) => ({ title, scheduledDate, status, priority })))}`);
  }
  return sections.length ? { summary: sections.join('\n').slice(0, 2000) } : {};
}
