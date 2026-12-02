import { env } from '../../config/env.js';
import { Assessment, JournalEntry, MoodCheckIn } from '../../models/wellness.model.js';
import { LearningProfile } from '../../models/learning-profile.model.js';
import { StudyPlan, StudySession, StudyTask, Subject } from '../../models/planner.model.js';
import { getSafeLearningPreferences } from '../learningProfile/assessment.definition.js';

const HISTORY_LIMIT = 30;

function asDateOnly(date) {
  return date.toISOString().slice(0, 10);
}

export async function buildStudyPlanContext(userId, { includeJournalContext = false } = {}) {
  const today = asDateOnly(new Date());
  const windowStart = asDateOnly(new Date(Date.now() - env.STUDY_PLAN_HISTORY_DAYS * 24 * 60 * 60 * 1000));
  const scheduleThrough = asDateOnly(new Date(Date.now() + 60 * 24 * 60 * 60 * 1000));
  const [subjects, tasks, sessions, moods, assessments, activePlans, journals, learningProfile] = await Promise.all([
    Subject.find({ userId }).sort({ createdAt: -1 }).limit(20).lean(),
    StudyTask.find({
      userId,
      isDeleted: { $ne: true },
      $or: [
        { scheduledDate: { $gte: windowStart, $lte: scheduleThrough } },
        { date: { $gte: windowStart, $lte: scheduleThrough } },
      ],
    }).sort({ scheduledDate: -1, date: -1 }).limit(HISTORY_LIMIT).lean(),
    StudySession.find({ userId, date: { $gte: windowStart, $lte: scheduleThrough } })
      .sort({ date: -1 }).limit(HISTORY_LIMIT).lean(),
    MoodCheckIn.find({
      userId,
      isDeleted: { $ne: true },
      localDate: { $gte: windowStart, $lte: today },
    })
      .sort({ localDate: -1 }).limit(env.STUDY_PLAN_HISTORY_DAYS).lean(),
    Assessment.find({
      userId,
      completedAt: {
        $gte: new Date(`${windowStart}T00:00:00.000Z`),
        $lte: new Date(`${today}T23:59:59.999Z`),
      },
    })
      .sort({ completedAt: -1 }).limit(3).lean(),
    StudyPlan.find({ userId, status: { $in: ['ACCEPTED', 'ACTIVE'] } }).sort({ updatedAt: -1 }).limit(5).lean(),
    includeJournalContext
      ? JournalEntry.find({
        userId,
        isDeleted: { $ne: true },
        date: { $gte: windowStart, $lte: today },
      })
        .sort({ date: -1 }).limit(2).lean()
      : Promise.resolve([]),
    LearningProfile.findOne({ userId, assessmentStatus: 'COMPLETED' }).lean(),
  ]);

  const normalizedTasks = tasks.map((task) => {
    const date = task.scheduledDate ?? task.date ?? null;
    const status = task.status?.toUpperCase() ?? (task.completed ? 'COMPLETED' : 'PENDING');
    return {
      title: task.title,
      date,
      status,
      priority: task.priority ?? null,
      missed: Boolean(date && date < today && !['COMPLETED', 'CANCELLED'].includes(status)),
    };
  });
  const eligibleTasks = normalizedTasks.filter(({ status }) => status !== 'CANCELLED');
  const completedTasks = eligibleTasks.filter(({ status }) => status === 'COMPLETED').length;
  const missedTasks = eligibleTasks.filter(({ missed }) => missed).length;
  const stressValues = moods.map(({ intensity }) => intensity).filter(Number.isFinite);
  const elevatedMoodEntries = moods.filter(({ mood }) => ['LOW', 'VERY_LOW'].includes(mood)).length;
  const safeLearningPreferences = getSafeLearningPreferences(learningProfile);

  return {
    historyWindow: {
      days: env.STUDY_PLAN_HISTORY_DAYS,
      from: windowStart,
      through: today,
      scheduleThrough,
    },
    academic: {
      authorizedSubjects: subjects.map(({ _id, name }) => ({ id: String(_id), name })),
      activePlans: activePlans.map(({ title, status, sessions }) => ({
        title,
        status,
        sessionCount: Array.isArray(sessions) ? sessions.length : 0,
      })),
      taskHistory: {
        considered: eligibleTasks.length,
        completed: completedTasks,
        missed: missedTasks,
        completionRate: eligibleTasks.length ? Number((completedTasks / eligibleTasks.length).toFixed(2)) : null,
        recentTasks: normalizedTasks.slice(0, 12),
      },
      sessionHistory: sessions.slice(0, 12).map(({ title, date, status, durationMinutes, priority }) => ({
        title,
        date,
        status,
        durationMinutes,
        priority,
      })),
    },
    wellness: {
      recentMoodEntries: moods.map(({ localDate, mood, intensity }) => ({ date: localDate, mood, stressIntensity: intensity })),
      averageStressIntensity: stressValues.length
        ? Number((stressValues.reduce((total, intensity) => total + intensity, 0) / stressValues.length).toFixed(1))
        : null,
      lowMoodEntries: elevatedMoodEntries,
      recentAssessmentResults: assessments.map(({ resultCategory, totalScore, completedAt }) => ({
        category: resultCategory,
        score: totalScore,
        completedAt,
      })),
      journalContext: {
        included: includeJournalContext,
        entries: includeJournalContext
          ? journals.map(({ date, mood, content }) => ({ date, mood: mood ?? null, excerpt: content.slice(0, 250) }))
          : [],
      },
    },
    learningProfile: safeLearningPreferences
      ? {
        assessmentVersion: learningProfile.assessmentVersion,
        profileVersion: learningProfile.profileVersion,
        preferences: safeLearningPreferences,
      }
      : null,
    unavailable: [
      'Exam dates and subject difficulty are not stored in the backend planner models.',
      ...(learningProfile ? [] : ['No completed learning profile is available.']),
      'No relaxation-activity history is available.',
      'Journal context is excluded unless explicitly requested.',
    ],
  };
}
