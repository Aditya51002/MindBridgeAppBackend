import { jest } from '@jest/globals';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://localhost:27017/calmweek_test';
process.env.FRONTEND_URL = 'http://localhost:3000';

const mockConnection = { readyState: 1, on: jest.fn() };
const mockSchema = class {
  constructor(def) { this.definition = def; }
  index() {}
};
mockSchema.Types = { ObjectId: 'ObjectId' };
jest.unstable_mockModule('mongoose', () => ({
  default: {
    connection: mockConnection,
    connect: jest.fn(),
    disconnect: jest.fn(),
    Schema: mockSchema,
    models: {},
    model: jest.fn(() => ({})),
  },
}));

const { createApp } = await import('../src/app.js');

describe('Nearby support resources', () => {
  test('rejects invalid coordinates and categories', async () => {
    const app = createApp();
    const res = await request(app)
      .post('/api/v1/support-resources/nearby')
      .send({ latitude: 91, longitude: 0, radiusMeters: 500, categories: [] });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('BAD_REQUEST');
  });

  test('returns 503 when Google Places is not configured', async () => {
    const app = createApp();
    const res = await request(app)
      .post('/api/v1/support-resources/nearby')
      .send({
        latitude: 37.7749,
        longitude: -122.4194,
        radiusMeters: 5000,
        categories: ['mental_health'],
      });

    expect(res.status).toBe(503);
    expect(res.body.message).toBe('The support-resource provider is unavailable. Please try again later.');
  });
});
