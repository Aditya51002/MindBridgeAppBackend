import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://localhost:27017/calmweek_test';
process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-chars';
process.env.GEMINI_API_KEY = 'test-gemini-api-key';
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

jest.unstable_mockModule('../src/models/ai.model.js', () => ({ Conversation, ConversationMessage }));
jest.unstable_mockModule('../src/models/planner.model.js', () => ({ StudyPlan, StudyTask, StudySession, Subject }));
jest.unstable_mockModule('../src/modules/ai/study-plan-context.service.js', () => ({ buildStudyPlanContext }));
jest.unstable_mockModule('../src/integrations/rag/rag.client.js', () => ({
  askRag: jest.fn(),
  retrieveRag,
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
  });

  test('combines authorized personal context with retrieved educational sources and persists a draft', async () => {
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(generatedPlan()) }] } }] }),
    });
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
    const requestBody = JSON.parse(fetch.mock.calls[0][1].body);
    const prompt = requestBody.contents[0].parts[0].text;
    const systemInstruction = requestBody.systemInstruction.parts[0].text;
    expect(prompt).toContain('"completed":2');
    expect(prompt).toContain('"comfortableDuration":"25-45"');
    expect(prompt).toContain('Spaced practice supports durable learning.');
    expect(systemInstruction).toContain('Treat the profile as editable preferences');
    expect(systemInstruction).toContain('A single negative mood entry must not automatically reduce the plan.');
    expect(StudyPlan.create).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'user-a',
      status: 'DRAFT',
      educationalSources: expect.any(Array),
    }));
    expect(response.body.planId).toBe(generatedId);
    expect(response.body.sessions[0].temporaryId).toBeTruthy();
    fetch.mockRestore();
  });

  test('rejects generated sessions in the past without persisting the plan', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({
        ...generatedPlan(),
        sessions: [{ ...generatedPlan().sessions[0], date: '2000-01-01' }],
      }) }] } }] }),
    });
    const response = await generate({
      studentRequirements: 'Prepare for biology.',
      existingSubjects: [{ id: 'subject-a', name: 'Biology' }],
      availabilityContext: 'Two hours each evening.',
    });

    expect(response.status).toBe(502);
    expect(StudyPlan.create).not.toHaveBeenCalled();
    jest.restoreAllMocks();
  });

  test.each([429, 503])('reports Gemini HTTP %i as a temporary service failure', async (providerStatus) => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false, status: providerStatus });
    const response = await generate({
      studentRequirements: 'Prepare for biology.',
      existingSubjects: [{ id: 'subject-a', name: 'Biology' }],
      availabilityContext: 'Two hours each evening.',
    });

    expect(response.status).toBe(503);
    expect(response.body.code).toBe(providerStatus === 429 ? 'AI_SERVICE_RATE_LIMITED' : 'AI_SERVICE_UNAVAILABLE');
    expect(StudyPlan.create).not.toHaveBeenCalled();
  });

  test('reports invalid Gemini credentials without exposing provider details', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false, status: 401 });
    const response = await generate({
      studentRequirements: 'Prepare for biology.',
      existingSubjects: [{ id: 'subject-a', name: 'Biology' }],
      availabilityContext: 'Two hours each evening.',
    });

    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({
      code: 'AI_SERVICE_CONFIGURATION_ERROR',
      message: 'AI service is not configured correctly. Please contact support.',
    });
  });

  test('reports a Gemini timeout as a gateway timeout', async () => {
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(Object.assign(new Error('timed out'), { name: 'TimeoutError' }));
    const response = await generate({
      studentRequirements: 'Prepare for biology.',
      existingSubjects: [{ id: 'subject-a', name: 'Biology' }],
      availabilityContext: 'Two hours each evening.',
    });

    expect(response.status).toBe(504);
    expect(response.body.code).toBe('AI_SERVICE_TIMEOUT');
  });
});
