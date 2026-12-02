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
  AI_SERVICE_ENABLED: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  AI_SERVICE_URL: z.string().trim().url().optional(),
  AI_SERVICE_API_KEY: z.preprocess((value) => typeof value === 'string' && !value.trim() ? undefined : value, z.string().trim().min(32).optional()),
  AI_SERVICE_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(60000),
  STUDY_PLAN_HISTORY_DAYS: z.coerce.number().int().min(7).max(90).default(30),
  GOOGLE_PLACES_API_KEY: z.string().trim().optional(),
  FRONTEND_URL: z.string().trim().default('http://localhost:3000'),
  RATE_LIMIT_AUTH_MAX: z.coerce.number().int().min(1).default(20),
  RATE_LIMIT_AI_MAX: z.coerce.number().int().min(1).default(50),
  RATE_LIMIT_DEFAULT_MAX: z.coerce.number().int().min(1).default(100),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(15 * 60 * 1000),
  PAGE_DEFAULT_LIMIT: z.coerce.number().int().min(1).default(50),
  PAGE_MAX_LIMIT: z.coerce.number().int().min(1).default(200),
  SYNC_PULL_MAX: z.coerce.number().int().min(1).default(500),
  CONTEXT_CACHE_TTL_MS: z.coerce.number().int().min(1000).default(60000),
  CONTEXT_CACHE_MAX: z.coerce.number().int().min(1).default(1000),
  AI_RETRY_MAX: z.coerce.number().int().min(0).default(2),
  AI_RETRY_BASE_MS: z.coerce.number().int().min(10).default(300),
  AI_BREAKER_FAILURES: z.coerce.number().int().min(1).default(5),
  AI_BREAKER_COOLDOWN_MS: z.coerce.number().int().min(1000).default(30000),
  MONGO_MAX_POOL: z.coerce.number().int().min(1).default(20),
  MONGO_MIN_POOL: z.coerce.number().int().min(0).default(2),
  DEFAULT_TIMEZONE: z.string().trim().default('Asia/Kolkata'),
  ACCESS_TOKEN_TTL: z.string().trim().default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).default(30),
  UPLOAD_MAX_BYTES: z.coerce.number().int().min(1024).default(10485760),
  REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).default(95000),
  MONGO_SYNC_INDEXES: z.enum(['true', 'false']).default('false').transform((val) => val === 'true'),
  MONGO_TRANSACTIONS: z.enum(['true', 'false']).default('false').transform((val) => val === 'true'),
  VOICE_MODES: z.string().trim().default('study_planner,assistant'),
  INTERNAL_MAX_BODY: z.string().trim().default('256kb'),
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

  if (config.AI_SERVICE_ENABLED && (!config.AI_SERVICE_URL || !config.AI_SERVICE_API_KEY)) {
    ctx.addIssue({ code: 'custom', path: ['AI_SERVICE_URL'], message: 'AI_SERVICE_URL and AI_SERVICE_API_KEY are required when AI_SERVICE_ENABLED=true' });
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
