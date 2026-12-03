import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import { assessmentQuestions } from '../src/modules/learningProfile/assessment.definition.js';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://localhost:27017/calmweek_test';
process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-chars';
process.env.AI_SERVICE_ENABLED = 'true';
process.env.AI_SERVICE_URL = 'http://127.0.0.1:8000';
process.env.AI_SERVICE_API_KEY = 'test-internal-key-at-least-32-chars';

const state = { messages: [], conversations: [], fixtures: {}, learningProfiles: {}, failAssistantCreate: 0 };
const makeQuery = (records) => {
  let limit = Infinity;
  return {
    sort() { return this; },
    limit(value) { limit = value; return this; },
    async lean() { return records.slice(0, limit).map((record) => ({ ...record })); },
  };
};
const findOne = jest.fn(async (filter) => state.messages.find((record) =>
  Object.entries(filter).every(([key, value]) => key === 'conversationId' ? String(record[key]) === String(value) : record[key] === value)
) ?? null);
const baseFindOne = findOne.getMockImplementation();
const Conversation = {
  findOne: jest.fn(async ({ _id, userId }) => state.conversations.find((conversation) => conversation._id === _id && conversation.userId === userId) ?? null),
};
const StudyPlan = { create: jest.fn() };
const StudySession = { find: jest.fn() };
const Subject = { find: jest.fn() };
const ConversationMessage = {
  findOne,
  find: jest.fn((filter) => makeQuery(state.messages.filter((record) => {
    if (filter.userId && record.userId !== filter.userId) return false;
    if (filter.conversationId && String(record.conversationId) !== String(filter.conversationId)) return false;
    if (filter._id?.$ne && String(record._id) === String(filter._id.$ne)) return false;
    return !filter.$or || filter.$or.some((clause) => clause.status === 'COMPLETED' ? record.status === 'COMPLETED' : record.status == null);
  }))),
  create: jest.fn(async (data) => {
    if (data.role === 'assistant' && state.failAssistantCreate > 0) {
      state.failAssistantCreate -= 1;
      throw new Error('simulated Mongo persistence failure');
    }
    if (data.requestId && state.messages.some((item) => item.userId === data.userId && item.requestId === data.requestId && item.role === data.role)) {
      throw Object.assign(new Error('duplicate request key'), { code: 11000 });
    }
    const message = {
      ...data,
      _id: `message-${state.messages.length + 1}`,
      createdAt: new Date(),
      async save() { return this; },
    };
    state.messages.push(message);
    return message;
  }),
  findOneAndUpdate: jest.fn(async (filter, update) => {
    const message = state.messages.find((item) => item._id === filter._id && item.status === filter.status && item.content === filter.content);
    if (!message) return null;
    Object.assign(message, update.$set);
    for (const key of Object.keys(update.$unset || {})) delete message[key];
    return message;
  }),
};
function fixtureModel(name) {
  return { find: jest.fn((filter) => makeQuery(state.fixtures[name]?.[filter.userId] ?? [])) };
}
const MoodCheckIn = fixtureModel('moods');
const Assessment = fixtureModel('assessments');
const StudyTask = fixtureModel('study');
const profileAnswers = (supportPreference) => Object.fromEntries(assessmentQuestions.map((question) => [
  question.id,
  {
    selected: question.id === 'q15'
      ? [supportPreference]
      : question.type === 'multiple' ? [question.choices[0].value] : question.choices[0].value,
  },
]));
const LearningProfile = {
  findOne: jest.fn(({ userId }) => ({
    lean: async () => state.learningProfiles[userId] ?? null,
  })),
};
const askRag = jest.fn();

jest.unstable_mockModule('../src/models/ai.model.js', () => ({ Conversation, ConversationMessage }));
jest.unstable_mockModule('../src/models/wellness.model.js', () => ({ MoodCheckIn, Assessment, JournalEntry: {} }));
jest.unstable_mockModule('../src/models/planner.model.js', () => ({ StudyPlan, StudySession, StudyTask, Subject }));
jest.unstable_mockModule('../src/models/learning-profile.model.js', () => ({ LearningProfile }));
jest.unstable_mockModule('../src/integrations/rag/rag.client.js', () => ({
  askRag,
  retrieveRag: jest.fn(),
  generateStudyPlan: jest.fn(),
  getInsights: jest.fn(),
  reflectJournal: jest.fn(),
  summarize: jest.fn(),
  voiceSession: jest.fn(),
  safetyCheck: jest.fn(),
}));

const jwt = (await import('jsonwebtoken')).default;
const { default: aiRouter } = await import('../src/modules/ai/ai.routes.js');
const { errorMiddleware } = await import('../src/middleware/error.middleware.js');
const { AppError } = await import('../src/utils/AppError.js');

const app = express();
app.use(express.json());
app.use('/api/v1/ai', aiRouter);
app.use(errorMiddleware);

const conversationA = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const conversationB = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const conversationC = 'cccccccccccccccccccccccc';
const token = (userId) => jwt.sign({ sub: userId }, process.env.JWT_SECRET);
const send = (userId, conversationId, body) => request(app)
  .post(`/api/v1/ai/conversations/${conversationId}/messages`)
  .set('Authorization', `Bearer ${token(userId)}`)
  .send(body);
const success = (answer = 'A grounded answer.') => ({
  requestId: 'request-from-body', answer, sources: [], confidence: { level: 'LOW' },
  model: 'test-model', provider: 'groq', promptVersion: 'mindbridge-v1', usage: {},
});

describe('AI message persistence, idempotency, and context isolation', () => {
  afterEach(() => findOne.mockImplementation(baseFindOne));

  beforeEach(() => {
    state.messages = [];
    state.conversations = [
      { _id: conversationA, userId: 'user-a', type: 'WELLNESS', updatedAt: new Date(), async save() { return this; } },
      { _id: conversationB, userId: 'user-b', type: 'STUDY_PLANNER', updatedAt: new Date(), async save() { return this; } },
      { _id: conversationC, userId: 'user-a', type: 'STUDY_PLANNER', updatedAt: new Date(), async save() { return this; } },
    ];
    state.fixtures = {};
    state.learningProfiles = {};
    state.failAssistantCreate = 0;
    jest.clearAllMocks();
    askRag.mockResolvedValue(success());
  });

  test('persists user before inference, then returns the stored answer for a replay', async () => {
    const body = { requestId: 'req-x', content: 'Explain photosynthesis' };
    const first = await send('user-a', conversationA, body);
    expect(first.status).toBe(200);
    expect(state.messages.map(({ role, status }) => [role, status])).toEqual([['user', 'COMPLETED'], ['assistant', 'COMPLETED']]);
    const replay = await send('user-a', conversationA, body);
    expect(replay.status).toBe(200);
    expect(replay.body.message.id).toBe(first.body.message.id);
    expect(askRag).toHaveBeenCalledTimes(1);
    expect(state.messages).toHaveLength(2);
  });

  test('rejects request ID reuse with different content', async () => {
    await send('user-a', conversationA, { requestId: 'req-x', content: 'First message' });
    const conflict = await send('user-a', conversationA, { requestId: 'req-x', content: 'Changed message' });
    expect(conflict.status).toBe(409);
    expect(askRag).toHaveBeenCalledTimes(1);
    expect(state.messages).toHaveLength(2);
  });

  test('uses the persisted conversation type and ignores a client override', async () => {
    await send('user-a', conversationA, {
      requestId: 'req-wellness',
      content: 'I feel overwhelmed',
      conversationType: 'STUDY_PLANNER',
    });
    await send('user-a', conversationC, { requestId: 'req-study', content: 'Help me study' });

    expect(askRag.mock.calls.map(([payload]) => payload.conversationType)).toEqual(['WELLNESS', 'STUDY_PLANNER']);
  });

  test('marks inference timeout failed and permits a same-ID retry', async () => {
    askRag.mockRejectedValueOnce(new AppError(504, 'AI_SERVICE_TIMEOUT', 'AI service timed out.'));
    const body = { requestId: 'req-retry', content: 'Retry me' };
    const failed = await send('user-a', conversationA, body);
    expect(failed.status).toBe(504);
    expect(state.messages[0]).toMatchObject({ role: 'user', status: 'FAILED', errorCode: 'AI_SERVICE_TIMEOUT' });
    const retried = await send('user-a', conversationA, body);
    expect(retried.status).toBe(200);
    expect(state.messages).toHaveLength(2);
    expect(state.messages[0].status).toBe('COMPLETED');
    expect(askRag).toHaveBeenCalledTimes(2);
  });

  test('recovers after inference succeeded but assistant insertion failed without rerunning inference', async () => {
    state.failAssistantCreate = 1;
    const body = { requestId: 'req-persist', content: 'Keep the result' };
    const first = await send('user-a', conversationA, body);
    expect(first.status).toBe(503);
    expect(first.body.message).not.toContain('simulated Mongo');
    expect(state.messages[0]).toMatchObject({ status: 'PENDING', generatedAnswer: 'A grounded answer.' });
    const retry = await send('user-a', conversationA, body);
    expect(retry.status).toBe(200);
    expect(askRag).toHaveBeenCalledTimes(1);
    expect(state.messages).toHaveLength(2);
    expect(state.messages[0].status).toBe('COMPLETED');
  });

  test('rejects concurrent duplicate while first request is generating', async () => {
    askRag.mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      return success();
    });
    const body = { requestId: 'req-concurrent', content: 'One request' };
    const responses = await Promise.all([send('user-a', conversationA, body), send('user-a', conversationA, body)]);
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(askRag).toHaveBeenCalledTimes(1);
    expect(state.messages).toHaveLength(2);
  });

  test('unique request index closes the simultaneous first-claim race', async () => {
    let lookups = 0;
    let openGate;
    const gate = new Promise((resolve) => { openGate = resolve; });
    findOne.mockImplementation(async (filter) => {
      if (filter.role === 'user' && filter.requestId === 'req-first-race') {
        lookups += 1;
        if (lookups === 2) openGate();
        await gate;
      }
      return baseFindOne(filter);
    });
    const body = { requestId: 'req-first-race', content: 'Single user message' };
    const responses = await Promise.all([send('user-a', conversationA, body), send('user-a', conversationA, body)]);
    expect(responses.map(({ status }) => status)).toEqual([200, 200]);
    expect(state.messages.filter(({ role }) => role === 'user')).toHaveLength(1);
    expect(state.messages.filter(({ role }) => role === 'assistant')).toHaveLength(1);
    expect(responses[0].body.message.id).toBe(responses[1].body.message.id);
    expect(askRag).toHaveBeenCalledTimes(1);
    findOne.mockImplementation(baseFindOne);
  });

  test('does not expose another user conversation or personal context', async () => {
    const denied = await send('user-a', conversationB, { requestId: 'req-denied', content: 'No access' });
    expect(denied.status).toBe(404);
    expect(askRag).not.toHaveBeenCalled();
  });

  test('sends only requested database summaries for the authenticated user and excludes mood notes', async () => {
    state.fixtures = {
      moods: {
        'user-a': [{ localDate: '2026-12-01', mood: 'LOW', intensity: 4, note: 'private note A' }],
        'user-b': [{ localDate: '2026-12-01', mood: 'HAPPY', intensity: 1, note: 'private note B' }],
      },
      assessments: {
        'user-a': [{ totalScore: 8, resultCategory: 'moderate', assessmentVersion: 'v1', completedAt: new Date() }],
        'user-b': [{ totalScore: 1, resultCategory: 'low', assessmentVersion: 'v1', completedAt: new Date() }],
      },
      study: {
        'user-a': [{ title: 'User A study task', scheduledDate: '2026-12-03', status: 'PENDING', priority: 'HIGH' }],
        'user-b': [{ title: 'User B study task', scheduledDate: '2026-12-03', status: 'PENDING', priority: 'LOW' }],
      },
    };
    state.learningProfiles = {
      'user-a': { assessmentStatus: 'COMPLETED', answers: profileAnswers('listen') },
      'user-b': { assessmentStatus: 'COMPLETED', answers: profileAnswers('practical-solutions') },
    };
    const contextFlags = { includeMoodSummary: true, includeAssessmentSummary: true, includeStudySummary: true, moodSummary: 'client override' };
    await send('user-a', conversationA, { requestId: 'req-context-a', content: 'Help me plan', context: contextFlags });
    await send('user-b', conversationB, { requestId: 'req-context-b', content: 'Help me plan', context: contextFlags });
    const contextA = Object.values(askRag.mock.calls[0][0].context).join('\n');
    const contextB = Object.values(askRag.mock.calls[1][0].context).join('\n');
    expect(contextA).toContain('User A study task');
    expect(contextA).not.toContain('User B');
    expect(contextA).not.toContain('private note');
    expect(contextA).not.toContain('client override');
    expect(contextA).toContain('listen');
    expect(contextB).toContain('practical-solutions');
    expect(contextB).toContain('User B study task');
    expect(contextB).not.toContain('User A');
  });

  test('context flags default off', async () => {
    await send('user-a', conversationA, { requestId: 'req-no-context', content: 'No context' });
    expect(askRag.mock.calls[0][0].context).toEqual({});
  });

  test('ignores incomplete learning profiles in authorized assessment context', async () => {
    state.learningProfiles['user-a'] = {
      assessmentStatus: 'IN_PROGRESS',
      answers: { q1: { selected: '25-45' } },
    };
    await send('user-a', conversationA, {
      requestId: 'req-incomplete-profile',
      content: 'Help me manage stress',
      context: { includeAssessmentSummary: true },
    });
    expect(askRag.mock.calls[0][0].context.assessmentSummary).toContain('"preferences":null');
    expect(askRag.mock.calls[0][0].context.assessmentSummary).toContain('non-clinical');
  });

  test('accepts serialized null requestId and context from mobile clients', async () => {
    const response = await send('user-a', conversationA, {
      requestId: null,
      content: 'Hello from Android',
      context: null,
    });
    expect(response.status).toBe(200);
    expect(askRag).toHaveBeenCalledWith(expect.objectContaining({
      message: 'Hello from Android',
      context: {},
    }));
  });
});
