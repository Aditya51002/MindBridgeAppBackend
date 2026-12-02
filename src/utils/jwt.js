import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AppError } from './AppError.js';

function requireJwtSecret() {
  if (!env.JWT_SECRET) {
    throw new AppError(500, 'INTERNAL_SERVER_ERROR', 'JWT_SECRET is not configured.');
  }
  return env.JWT_SECRET;
}

export function signAccessToken(userId) {
  return jwt.sign({ sub: String(userId) }, requireJwtSecret(), {
    expiresIn: env.ACCESS_TOKEN_TTL || env.JWT_EXPIRES_IN,
  });
}

export function verifyAccessToken(token) {
  try {
    const payload = jwt.verify(token, requireJwtSecret());
    if (!payload?.sub) {
      throw new AppError(401, 'UNAUTHORIZED', 'Invalid authentication token.');
    }
    return payload;
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err.name === 'TokenExpiredError') {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication token has expired.');
    }
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid authentication token.');
  }
}

export function generateRefreshToken() {
  return crypto.randomBytes(40).toString('hex');
}

export function hashRefreshToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}
