import { Assessment, MoodCheckIn } from '../../models/wellness.model.js';
import { LearningProfile } from '../../models/learning-profile.model.js';
import { StudyTask } from '../../models/planner.model.js';
import { getSafeLearningPreferences } from '../learningProfile/assessment.definition.js';
import { env } from '../../config/env.js';

class ContextCache {
  constructor() {
    this.cache = new Map();
  }

  get(key) {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      return null;
    }
    this.cache.delete(key);
    this.cache.set(key, entry);
    return entry.value;
  }

  set(key, value) {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= env.CONTEXT_CACHE_MAX) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }
    this.cache.set(key, {
      value,
      expiresAt: Date.now() + env.CONTEXT_CACHE_TTL_MS,
    });
  }

  invalidateUser(userId) {
    const prefix = `${userId}:`;
    for (const key of this.cache.keys()) {
      if (key.startsWith(prefix)) {
        this.cache.delete(key);
      }
    }
  }

  clear() {
    this.cache.clear();
  }
}

export const contextCache = new ContextCache();

export function invalidateUserContext(userId) {
  contextCache.invalidateUser(userId);
}

export async function getPersonalContext(userId, context = {}) {
  const flagsKey = `${userId}:${Boolean(context?.includeMoodSummary)}:${Boolean(context?.includeAssessmentSummary)}:${Boolean(context?.includeStudySummary)}`;
  const cached = contextCache.get(flagsKey);
  if (cached) return cached;

  const summaries = {};
  if (context?.includeMoodSummary) {
    const records = await MoodCheckIn.find({ userId, isDeleted: false }).sort({ localDate: -1 }).limit(7).lean();
    summaries.moodSummary = JSON.stringify(records.map(({ localDate, mood, intensity }) => ({ localDate, mood, intensity }))).slice(0, 2000);
  }
  if (context?.includeAssessmentSummary) {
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
  if (context?.includeStudySummary) {
    const records = await StudyTask.find({ userId, isDeleted: false }).sort({ scheduledDate: 1 }).limit(20).lean();
    summaries.studySummary = JSON.stringify(records.map(({ title, scheduledDate, status, priority }) => ({ title, scheduledDate, status, priority }))).slice(0, 2000);
  }

  contextCache.set(flagsKey, summaries);
  return summaries;
}
