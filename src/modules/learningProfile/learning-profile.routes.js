import { isDeepStrictEqual } from 'node:util';
import { Router } from 'express';
import { z } from 'zod';
import { authMiddleware } from '../../middleware/auth.middleware.js';
import { validateBody } from '../../middleware/validate.middleware.js';
import { LearningProfile, LearningProfileSnapshot } from '../../models/learning-profile.model.js';
import { AppError } from '../../utils/AppError.js';
import { invalidateUserContext } from '../ai/ai.context.service.js';
import {
  ASSESSMENT_VERSION,
  assessmentQuestions,
  createLearningPreferences,
  validateAnswers,
} from './assessment.definition.js';

const answersSchema = z.record(z.string(), z.unknown()).refine((answers) => validateAnswers(answers), {
  message: 'Answers must match the current assessment questions.',
});
const draftSchema = z.object({ answers: answersSchema });
const submitSchema = z.object({ answers: answersSchema.refine((answers) => validateAnswers(answers, { complete: true }), {
  message: 'Answer all assessment questions before submitting.',
}) });

function completionPercentage(answers) {
  return Math.round((Object.keys(answers).length / assessmentQuestions.length) * 100);
}

function publicStatus(profile) {
  if (!profile) {
    return { status: 'NOT_STARTED', completionPercentage: 0, assessmentVersion: ASSESSMENT_VERSION };
  }
  const status = profile.assessmentStatus === 'COMPLETED' && profile.assessmentVersion !== ASSESSMENT_VERSION
    ? 'NEEDS_UPDATING'
    : profile.assessmentStatus;
  return {
    status,
    completionPercentage: profile.completionPercentage,
    assessmentVersion: profile.assessmentVersion,
    updatedAt: profile.updatedAt,
    completedAt: profile.completedAt,
  };
}

function publicProfile(profile) {
  if (!profile) return publicStatus(null);
  return {
    ...publicStatus(profile),
    profileVersion: profile.profileVersion,
    answers: profile.answers,
    baseline: profile.baseline,
    currentPreferences: profile.currentPreferences,
    derivedPreferences: profile.derivedPreferences,
    createdAt: profile.createdAt,
  };
}

async function findProfile(userId) {
  return LearningProfile.findOne({ userId }).lean();
}

async function saveCompletedProfile(req, res, source) {
  const current = await findProfile(req.user.id);
  const preferences = createLearningPreferences(req.body.answers);
  if (current?.profileVersion > 0 && current.assessmentVersion === ASSESSMENT_VERSION
    && isDeepStrictEqual(current.answers, req.body.answers)
    && isDeepStrictEqual(current.currentPreferences, preferences)) {
    if (current.assessmentStatus === 'COMPLETED') return res.json(publicProfile(current));
    const restored = await LearningProfile.findOneAndUpdate(
      { userId: req.user.id },
      { $set: { assessmentStatus: 'COMPLETED', completionPercentage: 100, completedAt: new Date() } },
      { new: true, runValidators: true }
    ).lean();
    return res.json(publicProfile(restored));
  }

  const now = new Date();
  const profileVersion = (current?.profileVersion ?? 0) + 1;
  const snapshot = {
    userId: req.user.id,
    profileVersion,
    assessmentVersion: ASSESSMENT_VERSION,
    answers: req.body.answers,
    profileData: preferences,
    source,
  };
  try {
    await LearningProfileSnapshot.create(snapshot);
  } catch (error) {
    if (error?.code === 11000) {
      const latest = await findProfile(req.user.id);
      if (latest?.assessmentStatus === 'COMPLETED' && isDeepStrictEqual(latest.answers, req.body.answers)) {
        return res.json(publicProfile(latest));
      }
      throw new AppError(409, 'PROFILE_UPDATED_CONCURRENTLY', 'The learning profile changed during this update. Reload it and try again.');
    }
    throw error;
  }

  const profile = await LearningProfile.findOneAndUpdate(
    { userId: req.user.id },
    {
      $set: {
        assessmentVersion: ASSESSMENT_VERSION,
        assessmentStatus: 'COMPLETED',
        answers: req.body.answers,
        completionPercentage: 100,
        baseline: current?.baseline ?? preferences,
        currentPreferences: preferences,
        derivedPreferences: {},
        profileVersion,
        completedAt: now,
      },
      $setOnInsert: {
        userId: req.user.id,
        startedAt: current?.startedAt ?? now,
      },
    },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
  ).lean();
  invalidateUserContext(req.user.id);
  return res.json(publicProfile(profile));
}

export const learningAssessmentRouter = Router();
learningAssessmentRouter.use(authMiddleware);

learningAssessmentRouter.get('/', (_req, res) => {
  res.json({ version: ASSESSMENT_VERSION, estimatedMinutes: 5, questions: assessmentQuestions });
});

learningAssessmentRouter.get('/status', async (req, res, next) => {
  try {
    res.json(publicStatus(await findProfile(req.user.id)));
  } catch (error) { next(error); }
});

learningAssessmentRouter.put('/draft', validateBody(draftSchema), async (req, res, next) => {
  try {
    const current = await findProfile(req.user.id);
    const previousAnswers = current?.assessmentVersion === ASSESSMENT_VERSION ? current.answers : {};
    const answers = { ...previousAnswers, ...req.body.answers };
    const profile = await LearningProfile.findOneAndUpdate(
      { userId: req.user.id },
      {
        $set: {
          assessmentVersion: ASSESSMENT_VERSION,
          assessmentStatus: 'IN_PROGRESS',
          answers,
          completionPercentage: completionPercentage(answers),
          startedAt: current?.startedAt ?? new Date(),
        },
        $setOnInsert: { userId: req.user.id },
      },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    ).lean();
    res.json(publicProfile(profile));
  } catch (error) { next(error); }
});

learningAssessmentRouter.post('/skip', async (req, res, next) => {
  try {
    const current = await findProfile(req.user.id);
    if (current?.assessmentStatus === 'COMPLETED') return res.json(publicProfile(current));
    const profile = await LearningProfile.findOneAndUpdate(
      { userId: req.user.id },
      {
        $set: {
          assessmentVersion: ASSESSMENT_VERSION,
          assessmentStatus: 'SKIPPED',
        },
        $setOnInsert: { userId: req.user.id, answers: {}, completionPercentage: 0 },
      },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    ).lean();
    res.json(publicProfile(profile));
  } catch (error) { next(error); }
});

learningAssessmentRouter.post('/submit', validateBody(submitSchema), async (req, res, next) => {
  try { await saveCompletedProfile(req, res, 'ASSESSMENT'); }
  catch (error) { next(error); }
});

export const learningProfileRouter = Router();
learningProfileRouter.use(authMiddleware);

learningProfileRouter.get('/', async (req, res, next) => {
  try { res.json(publicProfile(await findProfile(req.user.id))); }
  catch (error) { next(error); }
});

learningProfileRouter.patch('/', validateBody(submitSchema), async (req, res, next) => {
  try {
    const current = await findProfile(req.user.id);
    if (!current?.currentPreferences || current.profileVersion < 1) {
      throw new AppError(409, 'PROFILE_NOT_COMPLETED', 'Complete the learning assessment before editing your profile.');
    }
    return await saveCompletedProfile(req, res, 'USER_EDIT');
  } catch (error) { next(error); }
});

learningProfileRouter.get('/history', async (req, res, next) => {
  try {
    const snapshots = await LearningProfileSnapshot.find({ userId: req.user.id }).sort({ profileVersion: -1 }).lean();
    res.json(snapshots);
  } catch (error) { next(error); }
});

learningProfileRouter.delete('/', async (req, res, next) => {
  try {
    await Promise.all([
      LearningProfile.deleteOne({ userId: req.user.id }),
      LearningProfileSnapshot.deleteMany({ userId: req.user.id }),
    ]);
    invalidateUserContext(req.user.id);
    res.json({ success: true });
  } catch (error) { next(error); }
});
