import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import nodemailer from 'nodemailer';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { PasswordResetToken } from '../../models/password-reset-token.model.js';
import { RefreshToken } from '../../models/refresh-token.model.js';
import { User } from '../../models/user.model.js';
import { AppError } from '../../utils/AppError.js';
import { generateRefreshToken, hashRefreshToken, signAccessToken } from '../../utils/jwt.js';

const BCRYPT_ROUNDS = 10;
const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;

function toPublicUser(user) {
  const createdAt = user.createdAt instanceof Date
    ? user.createdAt.toISOString().replace(/\.\d{3}Z$/, 'Z')
    : new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

  return {
    id: user._id ? user._id.toString() : user.id,
    fullName: user.fullName,
    email: user.email,
    createdAt,
  };
}

async function issueRefreshToken(userId) {
  const rawToken = generateRefreshToken();
  const tokenHash = hashRefreshToken(rawToken);
  const ttlMs = (env.REFRESH_TOKEN_TTL_DAYS || 30) * 24 * 60 * 60 * 1000;
  await RefreshToken.create({
    userId,
    tokenHash,
    expiresAt: new Date(Date.now() + ttlMs),
  });
  return rawToken;
}

export function createEmailTransporter() {
  if (!env.SMTP_HOST) return null;
  return nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
  });
}

export async function sendPasswordResetEmail(email, rawToken, transporter = createEmailTransporter()) {
  if (!transporter) {
    throw new AppError(503, 'SERVICE_UNAVAILABLE', 'Password reset email delivery is not configured.');
  }

  await transporter.sendMail({
    from: env.EMAIL_FROM,
    to: email,
    subject: 'CalmWeek Password Reset',
    text: `Use this token to reset your CalmWeek password (valid for 30 minutes): ${rawToken}`,
  });
}

export async function registerUser({ fullName, email, password }) {
  const existing = await User.findOne({ email });
  if (existing) {
    throw new AppError(409, 'CONFLICT', 'An account with this email already exists.');
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  let user;
  try {
    user = await User.create({ fullName, email, passwordHash });
  } catch (err) {
    if (err?.code === 11000) {
      throw new AppError(409, 'CONFLICT', 'An account with this email already exists.');
    }
    throw err;
  }
  const token = signAccessToken(user._id.toString());
  const refreshToken = await issueRefreshToken(user._id);

  return { token, refreshToken, user: toPublicUser(user) };
}

export async function loginUser({ email, password }) {
  const user = await User.findOne({ email }).select('+passwordHash');
  if (!user) {
    await bcrypt.hash(password, BCRYPT_ROUNDS);
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid email or password.');
  }

  const isMatch = await bcrypt.compare(password, user.passwordHash);
  if (!isMatch) {
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid email or password.');
  }

  const token = signAccessToken(user._id.toString());
  const refreshToken = await issueRefreshToken(user._id);
  return { token, refreshToken, user: toPublicUser(user) };
}

export async function refreshSession({ refreshToken }) {
  const tokenHash = hashRefreshToken(refreshToken);
  const existing = await RefreshToken.findOneAndDelete({
    tokenHash,
    expiresAt: { $gt: new Date() },
  });
  if (!existing) {
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid or expired refresh token.');
  }
  const token = signAccessToken(existing.userId.toString());
  const newRefreshToken = await issueRefreshToken(existing.userId);
  return { token, refreshToken: newRefreshToken };
}

export async function logoutUser({ refreshToken }) {
  if (refreshToken) {
    const tokenHash = hashRefreshToken(refreshToken);
    await RefreshToken.deleteOne({ tokenHash });
  }
  return { success: true, message: 'Logged out successfully.' };
}

export async function requestPasswordReset({ email }, deps = {}) {
  if (!deps.sendEmail && !env.SMTP_HOST) {
    throw new AppError(503, 'SERVICE_UNAVAILABLE', 'Password reset email delivery is not configured.');
  }

  const user = await User.findOne({ email });

  if (user) {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    await PasswordResetToken.updateMany(
      { userId: user._id, usedAt: null },
      { $set: { usedAt: new Date() } }
    );

    await PasswordResetToken.create({
      userId: user._id,
      tokenHash,
      expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
    });

    const sendEmail = deps.sendEmail ?? sendPasswordResetEmail;
    try {
      await sendEmail(user.email, rawToken);
    } catch {
      await PasswordResetToken.updateOne(
        { tokenHash, usedAt: null },
        { $set: { usedAt: new Date() } }
      );
      logger.error('Password reset email delivery failed');
      throw new AppError(503, 'SERVICE_UNAVAILABLE', 'Password reset email could not be delivered.');
    }
  }

  return {
    message: 'If an account exists, password reset instructions will be sent to your email.',
    success: true,
  };
}

export async function confirmPasswordReset({ token, newPassword }) {
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const now = new Date();
  const resetToken = await PasswordResetToken.findOneAndUpdate(
    { tokenHash, expiresAt: { $gt: now }, usedAt: null },
    { $set: { usedAt: now } },
    { new: true }
  );

  if (!resetToken) {
    throw new AppError(400, 'BAD_REQUEST', 'Invalid or expired password reset token.');
  }

  const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  const updateResult = await User.updateOne(
    { _id: resetToken.userId },
    { $set: { passwordHash } }
  );
  if (updateResult.matchedCount === 0) {
    throw new AppError(400, 'BAD_REQUEST', 'Invalid or expired password reset token.');
  }

  await PasswordResetToken.updateMany(
    { userId: resetToken.userId, usedAt: null },
    { $set: { usedAt: now } }
  );

  return { message: 'Password has been reset successfully.', success: true };
}
