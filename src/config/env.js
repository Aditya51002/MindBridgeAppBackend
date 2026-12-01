import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  MONGODB_URI: z.string().trim().min(1, 'MONGODB_URI is required'),
  JWT_SECRET: z.string().trim().min(32, 'JWT_SECRET must be at least 32 characters').optional(),
  JWT_EXPIRES_IN: z.string().trim().default('7d'),
  SMTP_HOST: z.string().trim().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_USER: z.string().trim().optional(),
  SMTP_PASS: z.string().trim().optional(),
  EMAIL_FROM: z.string().trim().default('no-reply@calmweek.example.com'),
  GEMINI_API_KEY: z.string().trim().optional(),
  AI_MODEL: z.string().trim().default('gemini-2.5-flash'),
  GOOGLE_PLACES_API_KEY: z.string().trim().optional(),
  FRONTEND_URL: z.string().trim().default('http://localhost:3000'),
}).superRefine((config, ctx) => {
  if (config.NODE_ENV !== 'test' && !config.JWT_SECRET) {
    ctx.addIssue({
      code: 'custom',
      path: ['JWT_SECRET'],
      message: 'JWT_SECRET is required outside test environments',
    });
  }

  if (Boolean(config.SMTP_USER) !== Boolean(config.SMTP_PASS)) {
    ctx.addIssue({
      code: 'custom',
      path: ['SMTP_PASS'],
      message: 'SMTP_USER and SMTP_PASS must be configured together',
    });
  }

  if (!config.SMTP_HOST && (config.SMTP_USER || config.SMTP_PASS)) {
    ctx.addIssue({
      code: 'custom',
      path: ['SMTP_HOST'],
      message: 'SMTP_HOST is required when SMTP credentials are configured',
    });
  }
});

export function validateEnv(rawEnv = process.env) {
  const normalized = {
    ...rawEnv,
    MONGODB_URI: rawEnv.MONGODB_URI ?? rawEnv.MongodbURI,
    GEMINI_API_KEY: rawEnv.GEMINI_API_KEY ?? rawEnv.GeminiAPI,
  };

  const parsed = envSchema.safeParse(normalized);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return parsed.data;
}

export const env = validateEnv();
