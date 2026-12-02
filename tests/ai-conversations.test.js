import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://localhost:27017/calmweek_test';
process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-chars';

const conversations = [];
const Conversation = {
  create: jest.fn(async (data) => {
    const conversation = {
      ...data,
      _id: `conversation-${conversations.length + 1}`,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    conversations.push(conversation);
    return conversation;
  }),
  find: jest.fn((filter) => ({
    sort() {
      return {
        async lean() {
          return conversations.filter((conversation) =>
            Object.entries(filter).every(([key, value]) => {
              if (key === '$or') return value.some((condition) => {
                if (condition.type?.$exists === false) return conversation.type === undefined;
                return conversation.type === condition.type;
              });
              return conversation[key] === value;
            })
          );
        },
      };
    },
  })),
};
const ConversationMessage = {};

jest.unstable_mockModule('../src/models/ai.model.js', () => ({ Conversation, ConversationMessage }));

const jwt = (await import('jsonwebtoken')).default;
const { default: aiRouter } = await import('../src/modules/ai/ai.routes.js');
const { errorMiddleware } = await import('../src/middleware/error.middleware.js');

const app = express();
app.use(express.json());
app.use('/api/v1/ai', aiRouter);
app.use(errorMiddleware);

const token = jwt.sign({ sub: 'user-a' }, process.env.JWT_SECRET);
const auth = (method, path) => request(app)[method](path).set('Authorization', `Bearer ${token}`);

describe('AI conversation types', () => {
  beforeEach(() => {
    conversations.length = 0;
    jest.clearAllMocks();
  });

  test('creates a typed conversation with an optional title', async () => {
    const response = await auth('post', '/api/v1/ai/conversations')
      .send({ type: 'STUDY_PLANNER', title: null });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ title: 'Study Plan Session', type: 'STUDY_PLANNER' });
    expect(Conversation.create).toHaveBeenCalledWith({
      userId: 'user-a',
      title: 'Study Plan Session',
      type: 'STUDY_PLANNER',
    });
  });

  test('defaults omitted type to wellness and filters conversation lists by type', async () => {
    await auth('post', '/api/v1/ai/conversations').send({ title: 'Wellness' });
    await auth('post', '/api/v1/ai/conversations').send({ title: 'Study', type: 'STUDY_PLANNER' });

    const response = await auth('get', '/api/v1/ai/conversations?type=STUDY_PLANNER');

    expect(response.status).toBe(200);
    expect(response.body).toHaveLength(1);
    expect(response.body[0]).toMatchObject({ title: 'Study', type: 'STUDY_PLANNER' });
    expect(Conversation.find).toHaveBeenCalledWith({ userId: 'user-a', type: 'STUDY_PLANNER' });
  });

  test('rejects unsupported conversation types', async () => {
    const response = await auth('get', '/api/v1/ai/conversations?type=OTHER');

    expect(response.status).toBe(400);
  });
});
