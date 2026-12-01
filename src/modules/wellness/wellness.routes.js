import { Router } from 'express';
import { z } from 'zod';
import { authMiddleware } from '../../middleware/auth.middleware.js';
import { validateBody } from '../../middleware/validate.middleware.js';
import { AppError } from '../../utils/AppError.js';
import { Assessment, JournalEntry, MoodCheckIn } from '../../models/wellness.model.js';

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

async function owned(model, req) {
  const document = await model.findOne({ _id: req.params.id, userId: req.user.id, isDeleted: { $ne: true } });
  if (!document) throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
  return document;
}

const moodRouter = Router();
moodRouter.use(authMiddleware);
moodRouter.get('/check-ins', async (req, res, next) => {
  try { res.json(await MoodCheckIn.find({ userId: req.user.id, isDeleted: { $ne: true } }).sort({ localDate: -1 })); }
  catch (err) { next(err); }
});
moodRouter.post('/check-ins', validateBody(moodSchema), async (req, res, next) => {
  try { res.status(201).json(await MoodCheckIn.create({ ...req.body, userId: req.user.id })); }
  catch (err) { next(err); }
});

export const assessmentRouter = Router();
assessmentRouter.use(authMiddleware);
assessmentRouter.get('/', async (req, res, next) => {
  try { res.json(await Assessment.find({ userId: req.user.id }).sort({ completedAt: -1 })); }
  catch (err) { next(err); }
});
assessmentRouter.post('/', validateBody(assessmentSchema), async (req, res, next) => {
  try {
    res.status(201).json(await Assessment.create({ ...req.body, userId: req.user.id, completedAt: new Date(req.body.completedAt) }));
  } catch (err) { next(err); }
});

export const journalRouter = Router();
journalRouter.use(authMiddleware);
journalRouter.get('/entries', async (req, res, next) => {
  try { res.json(await JournalEntry.find({ userId: req.user.id, isDeleted: { $ne: true } }).sort({ date: -1 })); }
  catch (err) { next(err); }
});
journalRouter.post('/entries', validateBody(journalSchema), async (req, res, next) => {
  try { res.status(201).json(await JournalEntry.create({ ...req.body, userId: req.user.id })); }
  catch (err) { next(err); }
});
journalRouter.patch('/entries/:id', validateBody(journalSchema.partial()), async (req, res, next) => {
  try {
    const entry = await owned(JournalEntry, req);
    Object.assign(entry, req.body);
    await entry.save();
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
    res.status(200).json({ success: true });
  } catch (err) { next(err); }
});

moodRouter.assessmentRouter = assessmentRouter;
moodRouter.journalRouter = journalRouter;
export default moodRouter;
