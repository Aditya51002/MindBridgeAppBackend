import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import { z } from 'zod';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://localhost:27017/calmweek_test';
process.env.FRONTEND_URL = 'http://localhost:3000';

const mockConnection = {
  readyState: 1,
  on: jest.fn(),
};

const mockSchema = class {
  constructor(def) {
    this.definition = def;
  }
  index() {}
};
mockSchema.Types = { ObjectId: 'ObjectId' };

const mockMongoose = {
  connection: mockConnection,
  connect: jest.fn().mockResolvedValue(mockConnection),
  disconnect: jest.fn().mockResolvedValue(undefined),
  Schema: mockSchema,
  model: jest.fn(() => ({})),
};

jest.unstable_mockModule('mongoose', () => ({ default: mockMongoose }));

const { validateEnv } = await import('../src/config/env.js');
const { connectDatabase, disconnectDatabase } = await import('../src/config/database.js');
const { createApp } = await import('../src/app.js');
const { errorMiddleware } = await import('../src/middleware/error.middleware.js');
const { AppError } = await import('../src/utils/AppError.js');

describe('Phase 1 Backend Foundation', () => {
  beforeEach(() => {
    mockConnection.readyState = 1;
    mockMongoose.connect.mockClear();
    mockMongoose.disconnect.mockClear();
  });

  test('1. Express application initializes correctly', () => {
    const app = createApp();
    expect(app).toBeDefined();
    expect(typeof app.use).toBe('function');
  });

  test('2. Health endpoint responds correctly when DB is connected', async () => {
    mockConnection.readyState = 1;
    const app = createApp();

    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.database).toBe('connected');
    expect(res.body.environment).toBe('test');
    expect(res.body.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    expect(res.body.MONGODB_URI).toBeUndefined();
  });

  test('3. Health endpoint reports database unavailability (503)', async () => {
    mockConnection.readyState = 0;
    const app = createApp();

    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(503);
    expect(res.body.status).toBe('degraded');
    expect(res.body.database).toBe('disconnected');
  });

  test('4. Unknown routes return standardized 404 response', async () => {
    const app = createApp();

    const res = await request(app).get('/api/v1/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
    expect(typeof res.body.message).toBe('string');
    expect(res.body.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  });

  test('5. Error middleware returns standardized JSON structure for AppError, ZodError, and unexpected errors', async () => {
    const testApp = express();
    testApp.get('/app-err', (_req, _res, next) => next(new AppError(403, 'FORBIDDEN', 'Access denied.')));
    testApp.get('/zod-err', (_req, _res, next) => {
      try {
        z.object({ email: z.string().email() }).parse({ email: 'bad' });
      } catch (err) {
        next(err);
      }
    });
    testApp.get('/unhandled-err', (_req, _res, next) => next(new Error('boom')));
    testApp.use(errorMiddleware);

    const res403 = await request(testApp).get('/app-err');
    expect(res403.status).toBe(403);
    expect(res403.body).toMatchObject({ status: 403, code: 'FORBIDDEN', message: 'Access denied.' });

    const res400 = await request(testApp).get('/zod-err');
    expect(res400.status).toBe(400);
    expect(res400.body).toMatchObject({ status: 400, code: 'BAD_REQUEST' });

    const res500 = await request(testApp).get('/unhandled-err');
    expect(res500.status).toBe(500);
    expect(res500.body).toMatchObject({ status: 500, code: 'INTERNAL_SERVER_ERROR' });
    expect(res500.body.stack).toBeUndefined();
  });

  test('6. Invalid environment variables are rejected', () => {
    expect(() => validateEnv({ NODE_ENV: 'development', PORT: '5000' })).toThrow(/MONGODB_URI/);
    expect(() =>
      validateEnv({ NODE_ENV: 'staging', PORT: '5000', MONGODB_URI: 'mongodb://localhost:27017/db' })
    ).toThrow(/Invalid environment configuration/);
    expect(() =>
      validateEnv({ NODE_ENV: 'development', PORT: 'not-a-port', MONGODB_URI: 'mongodb://localhost:27017/db' })
    ).toThrow(/Invalid environment configuration/);
    expect(() =>
      validateEnv({ NODE_ENV: 'production', MONGODB_URI: 'mongodb://localhost:27017/db' })
    ).toThrow(/JWT_SECRET/);
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb://localhost:27017/db',
        JWT_SECRET: 'too-short',
      })
    ).toThrow(/JWT_SECRET/);
    expect(
      validateEnv({ NODE_ENV: 'test', MONGODB_URI: 'mongodb://localhost:27017/db' }).JWT_SECRET
    ).toBeUndefined();
  });

  test('7. CORS configuration allows configured origin and blocks unknown origins', async () => {
    const app = createApp();

    const allowed = await request(app).get('/api/v1/health').set('Origin', 'http://localhost:3000');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:3000');

    const blocked = await request(app).get('/api/v1/health').set('Origin', 'https://evil.example.com');
    expect(blocked.headers['access-control-allow-origin']).toBeUndefined();
  });

  test('8. Database connection failures are handled and active connections are reused', async () => {
    mockConnection.readyState = 0;
    mockMongoose.connect.mockRejectedValueOnce(new Error('ECONNREFUSED'));

    await expect(connectDatabase('mongodb://127.0.0.1:27017/invalid')).rejects.toThrow('ECONNREFUSED');
    expect(mockMongoose.connect).toHaveBeenCalledTimes(1);

    mockConnection.readyState = 1;
    await connectDatabase('mongodb://127.0.0.1:27017/calmweek_test');
    expect(mockMongoose.connect).toHaveBeenCalledTimes(1);

    await disconnectDatabase();
    expect(mockMongoose.disconnect).toHaveBeenCalledTimes(1);
  });
});
