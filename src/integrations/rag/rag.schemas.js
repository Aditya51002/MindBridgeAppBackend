import { z } from 'zod';

export const ragRequestSchema = z.object({
  requestId: z.string().min(1).max(100),
  userId: z.string().min(1).max(100),
  conversationId: z.string().min(1).max(100),
  conversationType: z.enum(['WELLNESS', 'STUDY_PLANNER', 'VOICE']),
  message: z.string().trim().min(1).max(10000),
  recentMessages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().min(1).max(4000) })).max(20),
  context: z.record(z.string(), z.string().max(2000).nullable()),
  options: z.object({ temperature: z.number().min(0).max(1), maxTokens: z.number().int().min(1).max(2048) }).optional(),
});

export const ragRetrievalRequestSchema = z.object({
  requestId: z.string().min(1).max(100),
  userId: z.string().min(1).max(100),
  query: z.string().trim().min(1).max(5000),
  conversationType: z.enum(['WELLNESS', 'STUDY_PLANNER']),
  limit: z.number().int().min(1).max(10),
});

const sourceSchema = z.object({
  documentId: z.string().nullable().optional(),
  title: z.string().optional(),
  page: z.number().nullable().optional(),
  snippet: z.string().optional(),
});

export const ragResponseSchema = z.object({
  requestId: z.string().optional(),
  conversationType: z.enum(['WELLNESS', 'STUDY_PLANNER', 'VOICE']).optional(),
  answer: z.string().min(1).max(20000),
  sources: z.array(sourceSchema).default([]),
  confidence: z.object({ level: z.enum(['LOW', 'MEDIUM', 'HIGH']) }).optional(),
  model: z.string().optional(),
  provider: z.string().optional(),
  promptVersion: z.string().optional(),
  safety: z.object({ level: z.enum(['SAFE', 'CONCERN', 'CRISIS']) }).optional(),
  usage: z.record(z.string(), z.number()).default({}),
});

export const ragRetrievalResponseSchema = z.object({
  requestId: z.string().optional(),
  conversationType: z.enum(['WELLNESS', 'STUDY_PLANNER']).optional(),
  sources: z.array(sourceSchema).default([]),
});

export const studyPlanResponseSchema = z.object({
  requestId: z.string().optional(),
  title: z.string().min(1).max(300),
  summary: z.string().max(4000),
  sessions: z.array(z.object({
    temporaryId: z.string().optional(),
    subjectId: z.string().nullable().optional(),
    title: z.string().trim().min(1).max(300),
    description: z.string().max(2000).optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
    endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
    durationMinutes: z.number().int().min(1).max(1440).optional(),
    sessionType: z.enum(['FOCUS', 'SHORT_BREAK', 'LONG_BREAK']).optional(),
    priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
  })).min(1),
});

export const insightsResponseSchema = z.object({
  requestId: z.string().optional(),
  summary: z.string().max(4000),
  insights: z.array(z.object({
    category: z.string(),
    title: z.string(),
    description: z.string(),
    recommendation: z.string().optional(),
  })).default([]),
});

export const reflectionResponseSchema = z.object({
  requestId: z.string().optional(),
  reflection: z.string().min(1).max(5000),
  prompts: z.array(z.string()).default([]),
});

export const summarizeResponseSchema = z.object({
  requestId: z.string().optional(),
  summary: z.string().min(1).max(10000),
  keyTakeaways: z.array(z.string()).default([]),
});

export const voiceSessionResponseSchema = z.object({
  url: z.string().url(),
  room: z.string().min(1),
  token: z.string().min(1),
  sessionId: z.string().min(1),
  expiresAt: z.number().or(z.string()),
});
