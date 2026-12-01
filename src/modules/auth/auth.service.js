import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import nodemailer from 'nodemailer';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { PasswordResetToken } from '../../models/password-reset-token.model.js';
import { User } from '../../models/user.model.js';
import { AppError } from '../../utils/AppError.js';
import { signAccessToken } from '../../utils/jwt.js';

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
    // shortcut: SMTP not configured; configure SMTP_* env vars for live email delivery
    logger.info('Password reset requested without SMTP configured; skipping email dispatch');
    return;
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
    throw new AppError(400, 'BAD_REQUEST', 'An account with this email already exists.');
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const user = await User.create({ fullName, email, passwordHash });
  const token = signAccessToken(user._id.toString());

  return { token, user: toPublicUser(user) };
}

export async function loginUser({ email, password }) {
  const user = await User.findOne({ email }).select('+passwordHash');
  if (!user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid email or password.');
  }

  const isMatch = await bcrypt.compare(password, user.passwordHash);
  if (!isMatch) {
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid email or password.');
  }

  const token = signAccessToken(user._id.toString());
  return { token, user: toPublicUser(user) };
}

export async function requestPasswordReset({ email }, deps = {}) {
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
    await sendEmail(user.email, rawToken);
  }

  return {
    message: 'Password reset instructions sent to your email.',
    success: true,
  };
}
