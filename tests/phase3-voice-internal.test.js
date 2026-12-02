import { jest } from '@jest/globals';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://localhost:27017/calmweek_test';
process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-chars';
process.env.AI_SERVICE_API_KEY = 'test-service-key-at-least-32-chars';
process.env.AI_SERVICE_URL = 'http://127.0.0.1:8000';

const request = (await import('supertest')).default;
const mongoose = (await import('mongoose')).default;

const userId = new mongoose.Types.ObjectId().toString();
const User = {
  exists: jest.fn(async ({ _id }) => _id === userId),
};
const Conversation = {
  findOne: jest.fn(),
  create: jest.fn(),
};
const ConversationMessage = {
  insertMany: jest.fn(),
};
const StudyPlan = {
  findOne: jest.fn(() => ({ sort() { return { lean: async () => null }; } })),
  create: jest.fn(),
};
const StudyTask = {
  create: jest.fn(),
  findOneAndUpdate: jest.fn(),
};
const voiceSessionRag = jest.fn();
const getPersonalContext = jest.fn(async () => ({}));

jest.unstable_mockModule('../src/models/user.model.js', () => ({ User }));
jest.unstable_mockModule('../src/models/ai.model.js', () => ({ Conversation, ConversationMessage }));
jest.unstable_mockModule('../src/models/planner.model.js', () => ({ StudyPlan, StudyTask, Subject: {}, StudySession: {} }));
jest.unstable_mockModule('../src/models/wellness.model.js', () => ({ MoodCheckIn: {}, Assessment: {}, JournalEntry: {} }));
jest.unstable_mockModule('../src/modules/ai/ai.context.service.js', () => ({ getPersonalContext, invalidateUserContext: jest.fn(), contextCache: { get: () => null, set: () => {} } }));
jest.unstable_mockModule('../src/integrations/rag/rag.client.js', () => ({
  voiceSession: voiceSessionRag,
  askRag: jest.fn(),
  retrieveRag: jest.fn(),
  generateStudyPlan: jest.fn(),
  getInsights: jest.fn(),
  reflectJournal: jest.fn(),
  summarize: jest.fn(),
  safetyCheck: jest.fn(),
}));

const { createApp } = await import('../src/app.js');
const { signAccessToken } = await import('../src/utils/jwt.js');

describe('Phase 3 — Voice and Internal Capabilities', () => {
  let app;
  let userToken;

  beforeAll(() => {
    app = createApp();
    userToken = signAccessToken(userId);
  });

  beforeEach(() => {
    jest.clearAllMocks();
    User.exists.mockImplementation(async ({ _id }) => _id === userId);
  });

  describe('POST /api/v1/voice/session', () => {
    it('uses JWT userId and ignores body userId', async () => {
      voiceSessionRag.mockResolvedValue({
        url: 'wss://livekit.example.com',
        room: 'room-1',
        token: 'token-1',
        sessionId: 'session-1',
        expiresAt: 123456789,
      });

      const res = await request(app)
        .post('/api/v1/voice/session')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          userId: 'spoofed-user-id',
          mode: 'assistant',
        });

      expect(res.status).toBe(200);
      expect(voiceSessionRag).toHaveBeenCalledWith(expect.objectContaining({
        userId,
      }));
      expect(voiceSessionRag.mock.calls[0][0].userId).not.toBe('spoofed-user-id');
    });
  });

  describe('Internal Router /api/v1/internal/*', () => {
    it('rejects missing or invalid service API key', async () => {
      const res = await request(app)
        .get('/api/v1/internal/capabilities')
        .set('x-service-api-key', 'bad-key')
        .set('x-user-id', userId);

      expect(res.status).toBe(401);
    });

    it('rejects non-existent x-user-id', async () => {
      User.exists.mockResolvedValue(false);

      const res = await request(app)
        .get('/api/v1/internal/capabilities')
        .set('x-service-api-key', process.env.AI_SERVICE_API_KEY)
        .set('x-user-id', new mongoose.Types.ObjectId().toString());

      expect(res.status).toBe(404);
    });

    it('returns capabilities list for GET /internal/capabilities', async () => {
      const res = await request(app)
        .get('/api/v1/internal/capabilities')
        .set('x-service-api-key', process.env.AI_SERVICE_API_KEY)
        .set('x-user-id', userId);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.capabilities)).toBe(true);
      expect(res.body.capabilities.some((c) => c.id === 'plan.get')).toBe(true);
    });

    it('requires confirmation for write capabilities', async () => {
      const res = await request(app)
        .post('/api/v1/internal/capabilities/task.create/execute')
        .set('x-service-api-key', process.env.AI_SERVICE_API_KEY)
        .set('x-user-id', userId)
        .send({
          parameters: {
            title: 'New task',
            scheduledDate: '2026-12-05',
          },
        });

      expect(res.status).toBe(409);
      expect(res.body.code).toBe('CONFIRMATION_REQUIRED');
    });

    it('returns 404 for unknown capability ID', async () => {
      const res = await request(app)
        .post('/api/v1/internal/capabilities/unknown.cap/execute')
        .set('x-service-api-key', process.env.AI_SERVICE_API_KEY)
        .set('x-user-id', userId)
        .send({ confirmed: true });

      expect(res.status).toBe(404);
      expect(res.body.code).toBe('UNKNOWN_CAPABILITY');
    });

    it('stores transcript idempotently', async () => {
      Conversation.findOne.mockResolvedValueOnce({
        _id: 'existing-conv-id',
        sessionId: 'session-123',
      });

      const res = await request(app)
        .post('/api/v1/internal/voice/transcripts')
        .set('x-service-api-key', process.env.AI_SERVICE_API_KEY)
        .set('x-user-id', userId)
        .send({
          sessionId: 'session-123',
          mode: 'assistant',
          turns: [{ role: 'user', text: 'Hello' }],
        });

      expect(res.status).toBe(200);
      expect(res.body.duplicated).toBe(true);
      expect(ConversationMessage.insertMany).not.toHaveBeenCalled();
    });
  });
});
