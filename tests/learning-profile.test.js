import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://localhost:27017/calmweek_test';
process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-chars';

const profiles = new Map();
const snapshots = [];
const LearningProfile = {
  findOne: jest.fn(({ userId }) => ({ lean: async () => profiles.get(userId) ?? null })),
  findOneAndUpdate: jest.fn((filter, update) => {
    let profile = profiles.get(filter.userId);
    if (!profile) profile = { userId: filter.userId, profileVersion: 0, answers: {}, completionPercentage: 0 };
    if (update.$setOnInsert) {
      for (const [key, value] of Object.entries(update.$setOnInsert)) {
        if (profile[key] === undefined) profile[key] = value;
      }
    }
    Object.assign(profile, update.$set);
    profile.updatedAt = new Date();
    profiles.set(filter.userId, profile);
    return { lean: async () => profile };
  }),
  deleteOne: jest.fn(({ userId }) => ({ deletedCount: Number(profiles.delete(userId)) })),
};
const LearningProfileSnapshot = {
  create: jest.fn(async (snapshot) => {
    if (snapshots.some((item) => item.userId === snapshot.userId && item.profileVersion === snapshot.profileVersion)) {
      throw Object.assign(new Error('duplicate key'), { code: 11000 });
    }
    snapshots.push({ ...snapshot, createdAt: new Date() });
    return snapshot;
  }),
  find: jest.fn(({ userId }) => ({
    sort: () => ({ lean: async () => snapshots.filter((item) => item.userId === userId) }),
  })),
  deleteMany: jest.fn(({ userId }) => {
    const remaining = snapshots.filter((item) => item.userId !== userId);
    snapshots.splice(0, snapshots.length, ...remaining);
  }),
};

jest.unstable_mockModule('../src/models/learning-profile.model.js', () => ({ LearningProfile, LearningProfileSnapshot }));

const jwt = (await import('jsonwebtoken')).default;
const { learningAssessmentRouter, learningProfileRouter } = await import('../src/modules/learningProfile/learning-profile.routes.js');
const { errorMiddleware } = await import('../src/middleware/error.middleware.js');
const { assessmentQuestions } = await import('../src/modules/learningProfile/assessment.definition.js');

const app = express();
app.use(express.json());
app.use('/assessment', learningAssessmentRouter);
app.use('/learning-profile', learningProfileRouter);
app.use(errorMiddleware);

const token = (userId) => jwt.sign({ sub: userId }, process.env.JWT_SECRET);
const auth = (userId = 'user-a') => ({ Authorization: `Bearer ${token(userId)}` });
const validAnswers = Object.fromEntries(assessmentQuestions.map((question) => [
  question.id,
  { selected: question.type === 'multiple' ? [question.choices[0].value] : question.choices[0].value },
]));

describe('learning assessment and profile APIs', () => {
  beforeEach(() => {
    profiles.clear();
    snapshots.splice(0);
    jest.clearAllMocks();
  });

  test('returns the versioned 20-question definition and requires authentication', async () => {
    const definition = await request(app).get('/assessment/');
    expect(definition.status).toBe(401);
    const authorized = await request(app).get('/assessment/').set(auth());
    expect(authorized.status).toBe(200);
    expect(authorized.body.questions).toHaveLength(20);
    expect(new Set(authorized.body.questions.map(({ category }) => category)).size).toBe(6);
  });

  test('saves partial drafts and isolates each user status', async () => {
    const draft = await request(app).put('/assessment/draft').set(auth()).send({
      answers: { q1: { selected: '25-45', otherText: null }, q2: { selected: ['phone', 'noise'] } },
    });
    expect(draft.status).toBe(200);
    expect(draft.body.status).toBe('IN_PROGRESS');
    expect(draft.body.completionPercentage).toBe(10);
    const otherUser = await request(app).get('/assessment/status').set(auth('user-b'));
    expect(otherUser.body).toMatchObject({ status: 'NOT_STARTED', completionPercentage: 0 });
    const invalid = await request(app).put('/assessment/draft').set(auth()).send({
      answers: { q1: { selected: 'invented-value' } },
    });
    expect(invalid.status).toBe(400);
  });

  test('allows skipping and later resuming the assessment', async () => {
    const skipped = await request(app).post('/assessment/skip').set(auth());
    expect(skipped.body.status).toBe('SKIPPED');
    const resumed = await request(app).put('/assessment/draft').set(auth()).send({
      answers: { q1: { selected: '25-45' } },
    });
    expect(resumed.body).toMatchObject({ status: 'IN_PROGRESS', completionPercentage: 5 });
  });

  test('creates a deterministic profile, preserves the baseline, and makes repeat submission idempotent', async () => {
    const submitted = await request(app).post('/assessment/submit').set(auth()).send({ answers: validAnswers });
    expect(submitted.status).toBe(200);
    expect(submitted.body).toMatchObject({
      status: 'COMPLETED',
      completionPercentage: 100,
      profileVersion: 1,
      currentPreferences: { focus: { comfortableDuration: 'under-15' } },
    });
    expect(submitted.body.baseline).toEqual(submitted.body.currentPreferences);
    const replay = await request(app).post('/assessment/submit').set(auth()).send({ answers: validAnswers });
    expect(replay.status).toBe(200);
    expect(replay.body.profileVersion).toBe(1);
    expect(snapshots).toHaveLength(1);
  });

  test('rejects incomplete submission and keeps profiles private', async () => {
    const incomplete = await request(app).post('/assessment/submit').set(auth()).send({
      answers: { q1: { selected: 'under-15' } },
    });
    expect(incomplete.status).toBe(400);
    await request(app).post('/assessment/submit').set(auth()).send({ answers: validAnswers });
    const otherUser = await request(app).get('/learning-profile/').set(auth('user-b'));
    expect(otherUser.body.status).toBe('NOT_STARTED');
  });

  test('editing preferences creates a versioned snapshot without changing the baseline', async () => {
    await request(app).post('/assessment/submit').set(auth()).send({ answers: validAnswers });
    const editedAnswers = { ...validAnswers, q1: { selected: '25-45' } };
    const updated = await request(app).patch('/learning-profile/').set(auth()).send({ answers: editedAnswers });
    expect(updated.status).toBe(200);
    expect(updated.body.profileVersion).toBe(2);
    expect(updated.body.currentPreferences.focus.comfortableDuration).toBe('25-45');
    expect(updated.body.baseline.focus.comfortableDuration).toBe('under-15');
    expect(snapshots.map(({ source }) => source)).toEqual(['ASSESSMENT', 'USER_EDIT']);
  });

  test('profile edits can be resumed from a saved draft', async () => {
    await request(app).post('/assessment/submit').set(auth()).send({ answers: validAnswers });
    const editedAnswers = { ...validAnswers, q1: { selected: '25-45' } };
    await request(app).put('/assessment/draft').set(auth()).send({
      answers: { q1: editedAnswers.q1 },
    });
    const updated = await request(app).patch('/learning-profile/').set(auth()).send({ answers: editedAnswers });
    expect(updated.status).toBe(200);
    expect(updated.body.profileVersion).toBe(2);
    expect(updated.body.baseline.focus.comfortableDuration).toBe('under-15');
  });

  test('keeps deletion and history scoped to the authenticated user', async () => {
    await request(app).post('/assessment/submit').set(auth()).send({ answers: validAnswers });
    await request(app).post('/assessment/submit').set(auth('user-b')).send({ answers: validAnswers });
    const history = await request(app).get('/learning-profile/history').set(auth());
    expect(history.body).toHaveLength(1);
    const deleted = await request(app).delete('/learning-profile/').set(auth());
    expect(deleted.body).toEqual({ success: true });
    expect((await request(app).get('/learning-profile/').set(auth())).body.status).toBe('NOT_STARTED');
    expect((await request(app).get('/learning-profile/').set(auth('user-b'))).body.status).toBe('COMPLETED');
    expect(snapshots.map(({ userId }) => userId)).toEqual(['user-b']);
  });
});
