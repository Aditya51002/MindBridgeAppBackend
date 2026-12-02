import { z } from 'zod';

export const generatedSessionSchema = z.object({
  temporaryId: z.string().optional(),
  subjectId: z.string().nullable().optional(),
  title: z.string().trim().min(1).max(300),
  description: z.string().max(2000).nullable().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  durationMinutes: z.number().int().min(1).max(1440).optional(),
  sessionType: z.enum(['FOCUS', 'SHORT_BREAK', 'LONG_BREAK']).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
});
