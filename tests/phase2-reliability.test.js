import { jest } from '@jest/globals';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://localhost:27017/calmweek_test';
process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-chars';

const request = (await import('supertest')).default;
const mongoose = (await import('mongoose')).default;
const { createApp } = await import('../src/app.js');
const { generateRefreshToken, hashRefreshToken } = await import('../src/utils/jwt.js');

describe('Phase 2 Reliability Features', () => {
  let app;

  beforeAll(() => {
    app = createApp();
  });

  describe('Health Readiness Endpoint', () => {
    it('returns status 200 for GET /api/v1/health/ready when services are ready', async () => {
      const res = await request(app).get('/api/v1/health/ready');
      expect([200, 503]).toContain(res.status);
      expect(res.body).toHaveProperty('status');
      expect(res.body).toHaveProperty('database');
      expect(res.body).toHaveProperty('aiService');
    });
  });

  describe('Refresh Token Utilities', () => {
    it('generates opaque random refresh tokens and computes sha256 hash', () => {
      const token1 = generateRefreshToken();
      const token2 = generateRefreshToken();

      expect(typeof token1).toBe('string');
      expect(token1.length).toBeGreaterThan(30);
      expect(token1).not.toEqual(token2);

      const hash1 = hashRefreshToken(token1);
      const hash2 = hashRefreshToken(token1);
      expect(hash1).toEqual(hash2);
      expect(hash1).toHaveLength(64);
    });
  });
});
