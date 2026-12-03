import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { authMiddleware } from '../../middleware/auth.middleware.js';
import { validateBody } from '../../middleware/validate.middleware.js';
import { generatedSessionSchema } from '../planner/planner.schemas.js';
import {
  createConversation,
  deleteConversation,
  generateStudyPlanHandler,
  getConversations,
  getInsightsHandler,
  getMessages,
  ingestDocumentsHandler,
  sendMessage,
  streamMessage,
  summarizeHandler,
  voiceSessionHandler,
} from './ai.controller.js';

const router = Router();

const aiRateLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_AI_MAX,
  keyGenerator: (req) => req.user?.id ?? req.ip,
  validate: false,
  skip: () => env.NODE_ENV === 'test',
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      status: 429,
      code: 'TOO_MANY_REQUESTS',
      message: 'AI rate limit exceeded, please try again later.',
    });
  },
});

const conversationTypeSchema = z.enum(['WELLNESS', 'STUDY_PLANNER', 'VOICE']);
const conversationSchema = z.object({
  title: z.string().trim().min(1).max(200).nullable().optional(),
  type: conversationTypeSchema.default('WELLNESS'),
});
const messageSchema = z.object({
  content: z.string().trim().min(1).max(10000),
  requestId: z.string().trim().min(1).max(100).nullish(),
  context: z.preprocess(
    (value) => (value == null ? {} : value),
    z.object({
      includeMoodSummary: z.boolean().default(false),
      includeAssessmentSummary: z.boolean().default(false),
      includeStudySummary: z.boolean().default(false),
    }),
  ).default({}),
});

const generatePlanSchema = z.object({
  studentRequirements: z.string().trim().min(1).max(5000),
  existingSubjects: z.array(z.object({ id: z.string().min(1), name: z.string().trim().min(1).max(200) })).max(100),
  availabilityContext: z.string().trim().max(5000),
  includeJournalContext: z.preprocess((value) => (value == null ? false : value), z.boolean()).default(false),
  timezone: z.string().trim().nullish(),
});

const voiceSessionBodySchema = z.object({
  mode: z.string().min(1),
  locale: z.string().optional(),
  currentRoute: z.string().optional(),
});

const summarizeBodySchema = z.object({
  target: z.enum(['today', 'week', 'study_plan', 'journal', 'conversation']).default('today'),
  range: z.string().optional(),
  style: z.string().optional(),
});

router.use(authMiddleware);
router.use(aiRateLimiter);

router.post('/conversations', validateBody(conversationSchema), createConversation);
router.get('/conversations', getConversations);
router.get('/conversations/:conversationId/messages', getMessages);
router.post('/conversations/:conversationId/messages', validateBody(messageSchema), sendMessage);
router.post('/conversations/:conversationId/messages/stream', validateBody(messageSchema), streamMessage);
router.delete('/conversations/:conversationId', deleteConversation);
router.post('/study-plans/generate', validateBody(generatePlanSchema), generateStudyPlanHandler);
router.get('/insights', getInsightsHandler);
router.post('/summarize', validateBody(summarizeBodySchema), summarizeHandler);
router.post('/documents', ingestDocumentsHandler);

export const voiceRouter = Router();
voiceRouter.use(authMiddleware);
voiceRouter.use(aiRateLimiter);
voiceRouter.post('/session', validateBody(voiceSessionBodySchema), voiceSessionHandler);

export default router;
