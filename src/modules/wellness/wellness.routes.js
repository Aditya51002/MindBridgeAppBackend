import { Router } from 'express';
import { z } from 'zod';
import { authMiddleware } from '../../middleware/auth.middleware.js';
import { validateBody } from '../../middleware/validate.middleware.js';
import { AppError } from '../../utils/AppError.js';
import { Assessment, JournalEntry, MoodCheckIn } from '../../models/wellness.model.js';
import { invalidateUserContext } from '../ai/ai.context.service.js';
import { reflectJournal } from '../../integrations/rag/rag.client.js';
import { env } from '../../config/env.js';

const moodSchema = z.object({
  localDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  mood: z.enum(['VERY_HAPPY', 'HAPPY', 'NEUTRAL', 'LOW', 'VERY_LOW']),
  intensity: z.number().int().min(1).max(5),
  note: z.string().max(2000).optional(),
});
const assessmentSchema = z.object({
  totalScore: z.number().min(0),
  resultCategory: z.string().trim().min(1).max(100),
  assessmentVersion: z.string().trim().min(1).max(50),
  completedAt: z.string().datetime(),
  answers: z.array(z.object({ questionId: z.string().min(1), selectedScore: z.number() })),
});
const journalSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  prompt: z.string().trim().min(1).max(500),
  content: z.string().trim().min(1).max(10000),
  mood: z.enum(['VERY_HAPPY', 'HAPPY', 'NEUTRAL', 'LOW', 'VERY_LOW']).optional(),
});

function getPaging(req) {
  const hasPaging = req.query.before !== undefined || req.query.limit !== undefined;
  const limit = Math.min(
    Math.max(1, Number(req.query.limit) || env.PAGE_DEFAULT_LIMIT),
    env.PAGE_MAX_LIMIT
  );
  const beforeDate = req.query.before ? new Date(req.query.before) : null;
  return { hasPaging, limit, beforeDate };
}

async function owned(model, req) {
  const document = await model.findOne({ _id: req.params.id, userId: req.user.id, isDeleted: false });
  if (!document) throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
  return document;
}

const moodRouter = Router();
moodRouter.use(authMiddleware);
moodRouter.get('/check-ins', async (req, res, next) => {
  try {
    const { hasPaging, limit, beforeDate } = getPaging(req);
    const filter = { userId: req.user.id, isDeleted: false };
    if (beforeDate) filter.createdAt = { $lt: beforeDate };

    const query = MoodCheckIn.find(filter).sort({ localDate: -1, createdAt: -1 }).lean();
    if (hasPaging) query.limit(limit);

    const records = await query;
    res.json(records);
  } catch (err) { next(err); }
});

moodRouter.post('/check-ins', validateBody(moodSchema), async (req, res, next) => {
  try {
    const created = await MoodCheckIn.create({ ...req.body, userId: req.user.id });
    invalidateUserContext(req.user.id);
    res.status(201).json(created);
  } catch (err) { next(err); }
});

export const assessmentRouter = Router();
assessmentRouter.use(authMiddleware);
assessmentRouter.get('/', async (req, res, next) => {
  try {
    const { hasPaging, limit, beforeDate } = getPaging(req);
    const filter = { userId: req.user.id };
    if (beforeDate) filter.completedAt = { $lt: beforeDate };

    const query = Assessment.find(filter).sort({ completedAt: -1 }).lean();
    if (hasPaging) query.limit(limit);

    const records = await query;
    res.json(records);
  } catch (err) { next(err); }
});

assessmentRouter.post('/', validateBody(assessmentSchema), async (req, res, next) => {
  try {
    const created = await Assessment.create({
      ...req.body,
      userId: req.user.id,
      completedAt: new Date(req.body.completedAt),
    });
    invalidateUserContext(req.user.id);
    res.status(201).json(created);
  } catch (err) { next(err); }
});

export const journalRouter = Router();
journalRouter.use(authMiddleware);
journalRouter.get('/entries', async (req, res, next) => {
  try {
    const { hasPaging, limit, beforeDate } = getPaging(req);
    const filter = { userId: req.user.id, isDeleted: false };
    if (beforeDate) filter.createdAt = { $lt: beforeDate };

    const query = JournalEntry.find(filter).sort({ date: -1, createdAt: -1 }).lean();
    if (hasPaging) query.limit(limit);

    const records = await query;
    res.json(records);
  } catch (err) { next(err); }
});

journalRouter.post('/entries', validateBody(journalSchema), async (req, res, next) => {
  try {
    const created = await JournalEntry.create({ ...req.body, userId: req.user.id });
    invalidateUserContext(req.user.id);
    res.status(201).json(created);
  } catch (err) { next(err); }
});

journalRouter.patch('/entries/:id', validateBody(journalSchema.partial()), async (req, res, next) => {
  try {
    const entry = await owned(JournalEntry, req);
    Object.assign(entry, req.body);
    await entry.save();
    invalidateUserContext(req.user.id);
    res.json(entry);
  } catch (err) { next(err); }
});

journalRouter.delete('/entries/:id', async (req, res, next) => {
  try {
    await owned(JournalEntry, req);
    await JournalEntry.updateOne(
      { _id: req.params.id, userId: req.user.id },
      { $set: { isDeleted: true, updatedAt: new Date() } },
      { timestamps: false }
    );
    invalidateUserContext(req.user.id);
    res.status(200).json({ success: true });
  } catch (err) { next(err); }
});

journalRouter.post('/entries/:id/reflection', async (req, res, next) => {
  try {
    const entry = await owned(JournalEntry, req);
    const result = await reflectJournal({
      requestId: req.body.requestId || `req-${Date.now()}`,
      userId: req.user.id,
      journalEntry: {
        date: entry.date,
        prompt: entry.prompt,
        content: entry.content,
        mood: entry.mood,
      },
    });
    res.json(result);
  } catch (err) { next(err); }
});

moodRouter.assessmentRouter = assessmentRouter;
moodRouter.journalRouter = journalRouter;
export default moodRouter;
