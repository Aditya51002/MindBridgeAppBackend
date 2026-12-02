import { z } from 'zod';

export const ragRequestSchema = z.object({
  requestId: z.string().min(1).max(100),
  userId: z.string().min(1).max(100),
  conversationId: z.string().min(1).max(100),
  conversationType: z.enum(['WELLNESS', 'STUDY_PLANNER']),
  message: z.string().trim().min(1).max(10000),
  recentMessages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().min(1).max(4000) })).max(20),
  context: z.record(z.string(), z.string().max(2000).nullable()),
  options: z.object({ temperature: z.number().min(0).max(1), maxTokens: z.number().int().min(1).max(2048) }),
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
  requestId: z.string(),
  conversationType: z.enum(['WELLNESS', 'STUDY_PLANNER']),
  answer: z.string().min(1).max(20000),
  sources: z.array(sourceSchema).max(20),
  confidence: z.object({ level: z.enum(['LOW', 'MEDIUM', 'HIGH']) }),
  model: z.string(),
  provider: z.string(),
  promptVersion: z.string(),
  usage: z.record(z.string(), z.number()).default({}),
});

export const ragRetrievalResponseSchema = z.object({
  requestId: z.string(),
  conversationType: z.enum(['WELLNESS', 'STUDY_PLANNER']),
  sources: z.array(sourceSchema).max(10),
});
