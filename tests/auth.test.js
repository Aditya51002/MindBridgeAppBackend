import crypto from 'node:crypto';
import { jest } from '@jest/globals';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://localhost:27017/calmweek_test';
process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-32-chars';
process.env.JWT_EXPIRES_IN = '7d';
process.env.FRONTEND_URL = 'http://localhost:3000';
process.env.SMTP_HOST = 'smtp.test';

const mockUserModel = {
  findOne: jest.fn(),
  create: jest.fn(),
  updateOne: jest.fn(),
};

const mockResetTokenModel = {
  updateMany: jest.fn(),
  updateOne: jest.fn(),
  create: jest.fn(),
  findOneAndUpdate: jest.fn(),
  schema: {
    indexes: jest.fn(() => [[{ expiresAt: 1 }, { expireAfterSeconds: 0 }]]),
  },
};

const mockConnection = { readyState: 1, on: jest.fn() };
const mockMongoose = {
  connection: mockConnection,
  connect: jest.fn().mockResolvedValue(mockConnection),
  disconnect: jest.fn().mockResolvedValue(undefined),
  Schema: class {
    constructor(def) {
      this.definition = def;
      this._indexes = [];
    }
    index(fields, opts) {
      this._indexes.push([fields, opts]);
    }
    indexes() {
      return this._indexes;
    }
  },
  model: jest.fn((name) => (name === 'User' ? mockUserModel : mockResetTokenModel)),
};
mockMongoose.Schema.Types = { ObjectId: 'ObjectId' };

const mockSendMail = jest.fn().mockResolvedValue({});
jest.unstable_mockModule('nodemailer', () => ({
  default: { createTransport: jest.fn(() => ({ sendMail: mockSendMail })) },
}));
jest.unstable_mockModule('mongoose', () => ({ default: mockMongoose }));

const bcrypt = (await import('bcrypt')).default;
const { createApp } = await import('../src/app.js');
const { authMiddleware } = await import('../src/middleware/auth.middleware.js');
const { errorMiddleware } = await import('../src/middleware/error.middleware.js');
const { requestPasswordReset } = await import('../src/modules/auth/auth.service.js');

let authRequestId = 1;
const postAuth = (app, path) =>
  request(app).post(path).set('X-Forwarded-For', `192.0.2.${authRequestId++}`);

describe('Phase 2 Authentication & Security', () => {
  let app;

  beforeEach(() => {
    app = createApp();
    jest.clearAllMocks();
  });

  describe('POST /api/v1/auth/register', () => {
    test('registers user, hashes password, returns 201 with token and public user', async () => {
      mockUserModel.findOne.mockResolvedValueOnce(null);
      mockUserModel.create.mockImplementationOnce(async ({ fullName, email, passwordHash }) => ({
        _id: '507f1f77bcf86cd799439011',
        fullName,
        email,
        passwordHash,
        createdAt: new Date('2026-11-23T12:00:00Z'),
      }));

      const res = await postAuth(app, '/api/v1/auth/register').send({
        fullName: 'Alex Smith',
        email: 'Alex.Smith@University.EDU',
        password: 'SecurePassword123!',
      });

      expect(res.status).toBe(201);
      expect(typeof res.body.token).toBe('string');
      expect(res.body.user).toEqual({
        id: '507f1f77bcf86cd799439011',
        fullName: 'Alex Smith',
        email: 'alex.smith@university.edu',
        createdAt: '2026-11-23T12:00:00Z',
      });
      expect(res.body.user.passwordHash).toBeUndefined();
      expect(res.body.user.password).toBeUndefined();

      const createdArg = mockUserModel.create.mock.calls[0][0];
      expect(createdArg.passwordHash).not.toBe('SecurePassword123!');
      expect(await bcrypt.compare('SecurePassword123!', createdArg.passwordHash)).toBe(true);
    });

    test('rejects missing fullName with 400', async () => {
      const res = await postAuth(app, '/api/v1/auth/register').send({
        email: 'alex@university.edu',
        password: 'SecurePassword123!',
      });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('BAD_REQUEST');
    });

    test('rejects invalid email with 400', async () => {
      const res = await postAuth(app, '/api/v1/auth/register').send({
        fullName: 'Alex Smith',
        email: 'not-an-email',
        password: 'SecurePassword123!',
      });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('BAD_REQUEST');
    });

    test('rejects weak password with 400', async () => {
      const res = await postAuth(app, '/api/v1/auth/register').send({
        fullName: 'Alex Smith',
        email: 'alex@university.edu',
        password: 'weak',
      });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('BAD_REQUEST');
    });

    test('rejects duplicate email with 400', async () => {
      mockUserModel.findOne.mockResolvedValueOnce({ _id: 'existing' });
      const res = await postAuth(app, '/api/v1/auth/register').send({
        fullName: 'Alex Smith',
        email: 'alex@university.edu',
        password: 'SecurePassword123!',
      });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('BAD_REQUEST');
    });

    test('handles database failure with 500', async () => {
      mockUserModel.findOne.mockRejectedValueOnce(new Error('DB connection lost'));
      const res = await postAuth(app, '/api/v1/auth/register').send({
        fullName: 'Alex Smith',
        email: 'alex@university.edu',
        password: 'SecurePassword123!',
      });
      expect(res.status).toBe(500);
      expect(res.body.code).toBe('INTERNAL_SERVER_ERROR');
    });
  });

  describe('POST /api/v1/auth/login', () => {
    test('logs in valid user and returns 200 with token', async () => {
      const passwordHash = await bcrypt.hash('SecurePassword123!', 10);
      mockUserModel.findOne.mockReturnValueOnce({
        select: jest.fn().mockResolvedValueOnce({
          _id: '507f1f77bcf86cd799439011',
          fullName: 'Alex Smith',
          email: 'alex@university.edu',
          passwordHash,
          createdAt: new Date('2026-11-23T12:00:00Z'),
        }),
      });

      const res = await postAuth(app, '/api/v1/auth/login').send({
        email: 'ALEX@university.edu',
        password: 'SecurePassword123!',
      });

      expect(res.status).toBe(200);
      expect(typeof res.body.token).toBe('string');
      expect(res.body.user.passwordHash).toBeUndefined();
    });

    test('returns generic 401 for incorrect password or nonexistent email', async () => {
      const passwordHash = await bcrypt.hash('SecurePassword123!', 10);
      mockUserModel.findOne.mockReturnValueOnce({
        select: jest.fn().mockResolvedValueOnce({
          _id: '507f1f77bcf86cd799439011',
          email: 'alex@university.edu',
          passwordHash,
        }),
      });

      const badPass = await postAuth(app, '/api/v1/auth/login').send({
        email: 'alex@university.edu',
        password: 'WrongPassword123!',
      });

      mockUserModel.findOne.mockReturnValueOnce({
        select: jest.fn().mockResolvedValueOnce(null),
      });

      const noUser = await postAuth(app, '/api/v1/auth/login').send({
        email: 'nobody@university.edu',
        password: 'SecurePassword123!',
      });

      expect(badPass.status).toBe(401);
      expect(noUser.status).toBe(401);
      expect(badPass.body.message).toBe(noUser.body.message);
    });

    test('rejects missing credentials and malformed JSON with 400', async () => {
      const missing = await postAuth(app, '/api/v1/auth/login').send({ email: 'alex@university.edu' });
      expect(missing.status).toBe(400);

      const malformed = await postAuth(app, '/api/v1/auth/login')
        .set('Content-Type', 'application/json')
        .send('{bad-json');
      expect(malformed.status).toBe(400);
      expect(malformed.body.code).toBe('BAD_REQUEST');
    });
  });

  describe('JWT Authentication Middleware', () => {
    const protectedApp = express();
    protectedApp.get('/protected', authMiddleware, (req, res) => res.json({ userId: req.user.id }));
    protectedApp.use(errorMiddleware);

    test('allows valid token and attaches req.user.id', async () => {
      const token = jwt.sign({ sub: 'usr_123' }, process.env.JWT_SECRET, { expiresIn: '1h' });
      const res = await request(protectedApp).get('/protected').set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.userId).toBe('usr_123');
    });

    test('rejects missing, malformed, invalid, and expired tokens with 401', async () => {
      const missing = await request(protectedApp).get('/protected');
      expect(missing.status).toBe(401);

      const malformed = await request(protectedApp).get('/protected').set('Authorization', 'Token abc');
      expect(malformed.status).toBe(401);

      const invalid = await request(protectedApp).get('/protected').set('Authorization', 'Bearer invalid.jwt.token');
      expect(invalid.status).toBe(401);

      const expiredToken = jwt.sign({ sub: 'usr_123' }, process.env.JWT_SECRET, { expiresIn: '-1s' });
      const expired = await request(protectedApp).get('/protected').set('Authorization', `Bearer ${expiredToken}`);
      expect(expired.status).toBe(401);
    });
  });

  describe('POST /api/v1/auth/reset-password', () => {
    test('returns 200 and stores hashed single-use expiring token for known email', async () => {
      mockUserModel.findOne.mockResolvedValueOnce({ _id: 'usr_1', email: 'alex@university.edu' });
      mockResetTokenModel.updateMany.mockResolvedValueOnce({ modifiedCount: 1 });
      mockResetTokenModel.create.mockResolvedValueOnce({});

      const res = await postAuth(app, '/api/v1/auth/reset-password').send({ email: 'alex@university.edu' });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        message: 'If an account exists, password reset instructions will be sent to your email.',
        success: true,
      });
      expect(mockResetTokenModel.updateMany).toHaveBeenCalledWith(
        { userId: 'usr_1', usedAt: null },
        expect.objectContaining({ $set: expect.objectContaining({ usedAt: expect.any(Date) }) })
      );
      const created = mockResetTokenModel.create.mock.calls[0][0];
      expect(created.tokenHash).toMatch(/^[a-f0-9]{64}$/);
      expect(created.expiresAt.getTime()).toBeGreaterThan(Date.now());
    });

    test('returns 200 without creating token for unknown email', async () => {
      mockUserModel.findOne.mockResolvedValueOnce(null);

      const res = await postAuth(app, '/api/v1/auth/reset-password').send({ email: 'unknown@university.edu' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(mockResetTokenModel.create).not.toHaveBeenCalled();
    });

    test('returns the same response for known and unknown addresses', async () => {
      mockUserModel.findOne.mockResolvedValueOnce(null);
      const unknown = await postAuth(app, '/api/v1/auth/reset-password')
        .send({ email: 'unknown@university.edu' });

      mockUserModel.findOne.mockResolvedValueOnce({ _id: 'usr_1', email: 'alex@university.edu' });
      mockResetTokenModel.updateMany.mockResolvedValueOnce({});
      mockResetTokenModel.create.mockResolvedValueOnce({});
      const known = await postAuth(app, '/api/v1/auth/reset-password')
        .send({ email: 'alex@university.edu' });

      expect(known.status).toBe(unknown.status);
      expect(known.body).toEqual(unknown.body);
    });

    test('rejects invalid email with 400', async () => {
      const res = await postAuth(app, '/api/v1/auth/reset-password').send({ email: 'invalid' });
      expect(res.status).toBe(400);
    });

    test('propagates email provider failure', async () => {
      mockUserModel.findOne.mockResolvedValueOnce({ _id: 'usr_1', email: 'alex@university.edu' });
      mockResetTokenModel.updateMany.mockResolvedValueOnce({});
      mockResetTokenModel.create.mockResolvedValueOnce({});
      mockResetTokenModel.updateOne.mockResolvedValueOnce({});

      const failingSend = jest.fn().mockRejectedValueOnce(new Error('SMTP connection failed'));
      await expect(requestPasswordReset({ email: 'alex@university.edu' }, { sendEmail: failingSend }))
        .rejects.toMatchObject({ status: 503, code: 'SERVICE_UNAVAILABLE' });
      expect(mockResetTokenModel.updateOne).toHaveBeenCalled();
    });
  });

  describe('POST /api/v1/auth/reset-password/confirm', () => {
    test('atomically consumes token, hashes new password, and rejects old password', async () => {
      const rawToken = 'a'.repeat(64);
      const savedUser = {
        _id: 'usr_1',
        fullName: 'Alex Smith',
        email: 'alex@university.edu',
        passwordHash: await bcrypt.hash('OldPassword123!', 10),
        createdAt: new Date('2026-11-23T12:00:00Z'),
      };

      mockResetTokenModel.findOneAndUpdate.mockResolvedValueOnce({ userId: 'usr_1' });
      mockUserModel.updateOne.mockImplementationOnce(async (_filter, update) => {
        savedUser.passwordHash = update.$set.passwordHash;
        return { matchedCount: 1 };
      });
      mockResetTokenModel.updateMany.mockResolvedValueOnce({});
      mockUserModel.findOne.mockReturnValue({
        select: jest.fn().mockResolvedValue(savedUser),
      });

      const res = await postAuth(app, '/api/v1/auth/reset-password/confirm').send({
        token: rawToken,
        newPassword: 'NewSecurePassword123!',
      });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ message: 'Password has been reset successfully.', success: true });
      const expectedHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      expect(mockResetTokenModel.findOneAndUpdate).toHaveBeenCalledWith(
        {
          tokenHash: expectedHash,
          expiresAt: { $gt: expect.any(Date) },
          usedAt: null,
        },
        { $set: { usedAt: expect.any(Date) } },
        { new: true }
      );
      expect(mockResetTokenModel.updateMany).toHaveBeenCalledWith(
        { userId: 'usr_1', usedAt: null },
        { $set: { usedAt: expect.any(Date) } }
      );
      expect(await bcrypt.compare('NewSecurePassword123!', savedUser.passwordHash)).toBe(true);

      const oldPassword = await postAuth(app, '/api/v1/auth/login').send({
        email: 'alex@university.edu',
        password: 'OldPassword123!',
      });
      const newPassword = await postAuth(app, '/api/v1/auth/login').send({
        email: 'alex@university.edu',
        password: 'NewSecurePassword123!',
      });
      expect(oldPassword.status).toBe(401);
      expect(newPassword.status).toBe(200);
    });

    test('only one concurrent confirmation consumes a token', async () => {
      mockResetTokenModel.findOneAndUpdate
        .mockResolvedValueOnce({ userId: 'usr_1' })
        .mockResolvedValueOnce(null);
      mockUserModel.updateOne.mockResolvedValueOnce({ matchedCount: 1 });
      mockResetTokenModel.updateMany.mockResolvedValueOnce({});

      const confirm = () =>
        postAuth(app, '/api/v1/auth/reset-password/confirm').send({
          token: 'a'.repeat(64),
          newPassword: 'NewSecurePassword123!',
        });
      const responses = await Promise.all([confirm(), confirm()]);

      expect(responses.map(({ status }) => status).sort()).toEqual([200, 400]);
      expect(mockResetTokenModel.findOneAndUpdate).toHaveBeenCalledTimes(2);
      expect(mockUserModel.updateOne).toHaveBeenCalledTimes(1);
    });

    test.each(['expired', 'reused', 'invalid'])('rejects %s reset tokens', async () => {
      mockResetTokenModel.findOneAndUpdate.mockResolvedValueOnce(null);

      const res = await postAuth(app, '/api/v1/auth/reset-password/confirm').send({
        token: 'not-a-valid-reset-token',
        newPassword: 'NewSecurePassword123!',
      });

      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({
        status: 400,
        code: 'BAD_REQUEST',
        message: 'Invalid or expired password reset token.',
      });
      expect(mockUserModel.updateOne).not.toHaveBeenCalled();
    });

    test('validates new password using registration requirements', async () => {
      const res = await postAuth(app, '/api/v1/auth/reset-password/confirm').send({
        token: 'a'.repeat(64),
        newPassword: 'weak',
      });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('BAD_REQUEST');
      expect(mockResetTokenModel.findOneAndUpdate).not.toHaveBeenCalled();
    });
  });
});
