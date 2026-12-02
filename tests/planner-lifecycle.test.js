import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://localhost:27017/calmweek_test';
process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-chars';

const planId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const plans = [];
const StudyPlan = {
  findOne: jest.fn(async ({ _id, userId }) => plans.find((plan) => plan._id === _id && plan.userId === userId) ?? null),
  create: jest.fn(async (data) => {
    const plan = { ...data, _id: planId, async save() { return this; } };
    plans.push(plan);
    return plan;
  }),
  find: jest.fn(() => ({ sort() { return []; } })),
  findOneAndDelete: jest.fn(),
};
const Subject = {};
const StudyTask = {};
const StudySession = {};

jest.unstable_mockModule('../src/models/planner.model.js', () => ({ StudyPlan, Subject, StudyTask, StudySession }));

const jwt = (await import('jsonwebtoken')).default;
const { default: plannerRouter } = await import('../src/modules/planner/planner.routes.js');
const { errorMiddleware } = await import('../src/middleware/error.middleware.js');

const app = express();
app.use(express.json());
app.use('/api/v1/planner', plannerRouter);
app.use(errorMiddleware);

const patchPlan = (body, userId = 'user-a') => request(app)
  .patch(`/api/v1/planner/study-plans/${planId}`)
  .set('Authorization', `Bearer ${jwt.sign({ sub: userId }, process.env.JWT_SECRET)}`)
  .send(body);

describe('persisted study-plan lifecycle', () => {
  beforeEach(() => {
    plans.length = 0;
    jest.clearAllMocks();
  });

  test('accepts by updating the owned draft instead of creating another plan', async () => {
    plans.push({
      _id: planId,
      userId: 'user-a',
      title: 'Biology plan',
      status: 'DRAFT',
      sessions: [{ temporaryId: 'session-1', title: 'Review', date: '2026-12-03' }],
      async save() { return this; },
    });

    const response = await patchPlan({
      status: 'ACCEPTED',
      sessions: [{ temporaryId: 'session-1', title: 'Review', date: '2026-12-04' }],
    });

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('ACCEPTED');
    expect(response.body.sessions).toHaveLength(1);
    expect(plans).toHaveLength(1);
    expect(plans[0].acceptedAt).toBeInstanceOf(Date);
    expect(StudyPlan.findOne).toHaveBeenCalledWith({ _id: planId, userId: 'user-a' });
  });

  test('retains rejected plans and rejects invalid lifecycle transitions', async () => {
    plans.push({
      _id: planId,
      userId: 'user-a',
      title: 'Rejected plan',
      status: 'DRAFT',
      sessions: [],
      async save() { return this; },
    });
    const archivedDraft = await patchPlan({ status: 'ARCHIVED' });
    expect(archivedDraft.status).toBe(409);

    const rejected = await patchPlan({ status: 'REJECTED' });
    expect(rejected.status).toBe(200);
    expect(plans).toHaveLength(1);
    expect(plans[0].rejectedAt).toBeInstanceOf(Date);

    const archived = await patchPlan({ status: 'ARCHIVED' });
    expect(archived.status).toBe(200);
    const reaccepted = await patchPlan({ status: 'ACCEPTED' });
    expect(reaccepted.status).toBe(409);
  });

  test('does not expose or update another user’s plan', async () => {
    plans.push({
      _id: planId,
      userId: 'user-b',
      title: 'Private plan',
      status: 'DRAFT',
      sessions: [],
      async save() { return this; },
    });
    const response = await patchPlan({ status: 'ACCEPTED' });
    expect(response.status).toBe(404);
    expect(plans[0].status).toBe('DRAFT');
  });
});
