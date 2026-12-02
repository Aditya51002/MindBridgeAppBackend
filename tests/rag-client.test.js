import { jest } from '@jest/globals';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://localhost:27017/calmweek_test';
process.env.AI_SERVICE_ENABLED = 'true';
process.env.AI_SERVICE_URL = 'http://127.0.0.1:8000';
process.env.AI_SERVICE_API_KEY = 'test-internal-key-at-least-32-chars';

const { askRag } = await import('../src/integrations/rag/rag.client.js');
const { validateEnv } = await import('../src/config/env.js');

const request = {
  requestId: 'req-1',
  userId: 'user-1',
  conversationId: 'conversation-1',
  conversationType: 'WELLNESS',
  message: 'Explain photosynthesis',
  recentMessages: [],
  context: {},
  options: { temperature: 0.2, maxTokens: 1024 },
};
const response = {
  requestId: 'req-1',
  conversationType: 'WELLNESS',
  answer: 'Plants convert light into chemical energy.',
  sources: [],
  confidence: { level: 'LOW' },
  model: 'llama-3.1-8b-instant',
  provider: 'groq',
  promptVersion: 'mindbridge-v1',
  usage: {},
};

describe('RAG integration client', () => {
  afterEach(() => jest.restoreAllMocks());

  test('sends the service key and request ID, then validates the response', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, json: async () => response });
    await expect(askRag(request)).resolves.toEqual(response);
    expect(fetch.mock.calls[0][1].headers).toMatchObject({
      'x-service-api-key': 'test-internal-key-at-least-32-chars',
      'x-request-id': 'req-1',
    });
  });

  test('rejects an invalid Python response', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, json: async () => ({ ...response, answer: '' }) });
    await expect(askRag(request)).rejects.toMatchObject({ status: 503, code: 'AI_SERVICE_UNAVAILABLE' });
  });

  test.each([
    [401, 'AI_SERVICE_AUTH_FAILED'],
    [429, 'AI_SERVICE_RATE_LIMITED'],
    [422, 'AI_SERVICE_INVALID_RESPONSE'],
    [503, 'AI_SERVICE_UNAVAILABLE'],
  ])('maps Python HTTP %i to safe code %s', async (status, code) => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false, status });
    await expect(askRag(request)).rejects.toMatchObject({ code });
  });

  test('maps Python network timeout to a safe timeout error', async () => {
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(Object.assign(new Error('secret provider detail'), { name: 'TimeoutError' }));
    await expect(askRag(request)).rejects.toMatchObject({ status: 504, code: 'AI_SERVICE_TIMEOUT' });
  });

  test('uses the retrieval-only endpoint and validates its response', async () => {
    const { retrieveRag } = await import('../src/integrations/rag/rag.client.js');
    const retrieval = {
      requestId: 'plan-1',
      userId: 'user-1',
      query: 'Exam preparation and memory techniques',
      conversationType: 'STUDY_PLANNER',
      limit: 5,
    };
    const result = {
      requestId: 'plan-1',
      conversationType: 'STUDY_PLANNER',
      sources: [{ documentId: 'doc-1', title: 'Learning', snippet: 'Spaced practice' }],
    };
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, json: async () => result });
    await expect(retrieveRag(retrieval)).resolves.toEqual(result);
    expect(fetch.mock.calls[0][0]).toMatch(/\/retrieve$/);
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual(retrieval);
  });

  test('requires private service configuration when enabled', () => {
    const base = { NODE_ENV: 'production', MONGODB_URI: 'mongodb://localhost/db', JWT_SECRET: 'a'.repeat(32), AI_SERVICE_ENABLED: 'true' };
    expect(() => validateEnv(base)).toThrow(/AI_SERVICE_URL and AI_SERVICE_API_KEY/);
    expect(() => validateEnv({ ...base, AI_SERVICE_URL: 'http://localhost:8000', AI_SERVICE_API_KEY: 'a'.repeat(32) })).not.toThrow();
  });
});
