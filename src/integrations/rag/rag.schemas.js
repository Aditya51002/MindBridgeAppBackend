import { z } from 'zod';

export const ragRequestSchema = z.object({
  requestId: z.string().min(1).max(100),
  userId: z.string().min(1).max(100),
  conversationId: z.string().min(1).max(100),
  message: z.string().trim().min(1).max(10000),
  recentMessages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().min(1).max(4000) })).max(20),
  context: z.record(z.string(), z.string().max(2000).nullable()),
  options: z.object({ temperature: z.number().min(0).max(1), maxTokens: z.number().int().min(1).max(2048) }),
});

export const ragResponseSchema = z.object({
  requestId: z.string(),
  answer: z.string().min(1).max(20000),
  sources: z.array(z.object({
    documentId: z.string().nullable().optional(),
    title: z.string().optional(),
    page: z.number().nullable().optional(),
    snippet: z.string().optional(),
  })).max(20),
  confidence: z.object({ level: z.enum(['LOW', 'MEDIUM', 'HIGH']) }),
  model: z.string(),
  provider: z.string(),
  promptVersion: z.string(),
  usage: z.record(z.string(), z.number()).default({}),
});
