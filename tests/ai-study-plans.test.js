import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import { AppError } from '../src/utils/AppError.js';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://localhost:27017/calmweek_test';
process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-chars';
process.env.AI_SERVICE_ENABLED = 'true';
process.env.AI_SERVICE_URL = 'http://127.0.0.1:8000';
process.env.AI_SERVICE_API_KEY = 'test-internal-key-at-least-32-chars';

const generatedId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const StudyPlan = {
  create: jest.fn(async (data) => ({ ...data, _id: generatedId })),
};
const StudyTask = {};
const StudySession = {};
const Subject = {};
const Conversation = {};
const ConversationMessage = {};
const buildStudyPlanContext = jest.fn();
const retrieveRag = jest.fn();
const generateStudyPlan = jest.fn();

jest.unstable_mockModule('../src/models/ai.model.js', () => ({ Conversation, ConversationMessage }));
jest.unstable_mockModule('../src/models/planner.model.js', () => ({ StudyPlan, StudyTask, StudySession, Subject }));
jest.unstable_mockModule('../src/modules/ai/study-plan-context.service.js', () => ({ buildStudyPlanContext }));
jest.unstable_mockModule('../src/integrations/rag/rag.client.js', () => ({
  askRag: jest.fn(),
  retrieveRag,
  generateStudyPlan,
  getInsights: jest.fn(),
  reflectJournal: jest.fn(),
  summarize: jest.fn(),
  voiceSession: jest.fn(),
  safetyCheck: jest.fn(),
}));

const jwt = (await import('jsonwebtoken')).default;
const { default: aiRouter } = await import('../src/modules/ai/ai.routes.js');
const { errorMiddleware } = await import('../src/middleware/error.middleware.js');

const app = express();
app.use(express.json());
app.use('/api/v1/ai', aiRouter);
app.use(errorMiddleware);

const token = jwt.sign({ sub: 'user-a' }, process.env.JWT_SECRET);
const generate = (body) => request(app)
  .post('/api/v1/ai/study-plans/generate')
  .set('Authorization', `Bearer ${token}`)
  .send(body);

const tomorrow = () => new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
const generatedPlan = () => ({
  title: 'Balanced Biology Plan',
  summary: 'Workload is paced around recent completion history and available time.',
  sessions: [{
    subjectId: 'subject-a',
    title: 'Cell review',
    date: tomorrow(),
    startTime: '09:00',
    endTime: '10:00',
    durationMinutes: 60,
    sessionType: 'FOCUS',
    priority: 'MEDIUM',
  }],
});

describe('personalized structured study-plan generation', () => {
  afterEach(() => jest.restoreAllMocks());

  beforeEach(() => {
    jest.clearAllMocks();
    buildStudyPlanContext.mockResolvedValue({
      academic: { taskHistory: { completed: 2, missed: 1 } },
      wellness: { recentMoodEntries: [{ mood: 'VERY_LOW', stressIntensity: 5 }] },
      learningProfile: {
        profileVersion: 1,
        preferences: { focus: { comfortableDuration: '25-45' } },
      },
      unavailable: ['Subject difficulty is unavailable.'],
    });
    retrieveRag.mockResolvedValue({
      sources: [{ documentId: 'resource-1', title: 'Study techniques', page: 2, snippet: 'Spaced practice supports durable learning.' }],
    });
    generateStudyPlan.mockResolvedValue(generatedPlan());
  });

  test('combines authorized personal context with retrieved educational sources and persists a draft', async () => {
    const response = await generate({
      userId: 'spoofed-user',
      studentRequirements: 'Prepare for biology.',
      existingSubjects: [{ id: 'subject-a', name: 'Biology' }],
      availabilityContext: 'Two hours each evening.',
    });

    expect(response.status).toBe(200);
    expect(buildStudyPlanContext).toHaveBeenCalledWith('user-a', { includeJournalContext: false });
    expect(retrieveRag).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'user-a',
      conversationType: 'STUDY_PLANNER',
      limit: 5,
    }));
    expect(generateStudyPlan).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'user-a',
      studentRequirements: 'Prepare for biology.',
    }));
    expect(StudyPlan.create).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'user-a',
      status: 'DRAFT',
      educationalSources: expect.any(Array),
    }));
    expect(response.body.planId).toBe(generatedId);
    expect(response.body.sessions[0].temporaryId).toBeTruthy();
  });

  test('rejects generated sessions in the past without persisting the plan', async () => {
    generateStudyPlan.mockResolvedValueOnce({
      ...generatedPlan(),
      sessions: [{ ...generatedPlan().sessions[0], date: '2000-01-01' }],
    });

    const response = await generate({
      studentRequirements: 'Prepare for biology.',
      existingSubjects: [{ id: 'subject-a', name: 'Biology' }],
      availabilityContext: 'Two hours each evening.',
    });

    expect(response.status).toBe(502);
    expect(StudyPlan.create).not.toHaveBeenCalled();
  });

  test('reports AI service failure gracefully', async () => {
    generateStudyPlan.mockRejectedValueOnce(new AppError(503, 'AI_SERVICE_UNAVAILABLE', 'AI service is unavailable.'));
    const response = await generate({
      studentRequirements: 'Prepare for biology.',
      existingSubjects: [{ id: 'subject-a', name: 'Biology' }],
      availabilityContext: 'Two hours each evening.',
    });

    expect(response.status).toBe(503);
    expect(StudyPlan.create).not.toHaveBeenCalled();
  });
});
