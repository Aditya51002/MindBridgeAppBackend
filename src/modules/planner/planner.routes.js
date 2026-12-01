import { Router } from 'express';
import { z } from 'zod';
import { authMiddleware } from '../../middleware/auth.middleware.js';
import { validateBody } from '../../middleware/validate.middleware.js';
import { AppError } from '../../utils/AppError.js';
import { StudyPlan, StudySession, StudyTask, Subject } from '../../models/planner.model.js';

const subjectSchema = z.object({ name: z.string().trim().min(1).max(200) });
const planSchema = z.object({
  title: z.string().trim().min(1).max(300),
  summary: z.string().max(2000).optional(),
  status: z.enum(['DRAFT', 'ACCEPTED', 'ACTIVE', 'COMPLETED', 'ARCHIVED', 'REJECTED']).optional(),
  sessions: z.array(z.record(z.string(), z.unknown())).optional(),
});
const taskSchema = z.object({
  subjectId: z.string().optional(),
  title: z.string().trim().min(1).max(300),
  description: z.string().max(2000).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  completed: z.boolean().optional(),
});
const sessionSchema = z.object({
  subjectId: z.string().optional(),
  title: z.string().trim().min(1).max(300),
  description: z.string().max(2000).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  durationMinutes: z.number().int().min(1),
  sessionType: z.enum(['FOCUS', 'SHORT_BREAK', 'LONG_BREAK']),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH']),
  status: z.enum(['SCHEDULED', 'COMPLETED', 'CANCELLED']).optional(),
});

function crud(model, path, schema) {
  const router = Router();
  router.get(path, async (req, res, next) => {
    try { res.json(await model.find({ userId: req.user.id, isDeleted: { $ne: true } }).sort({ createdAt: -1 })); }
    catch (err) { next(err); }
  });
  router.post(path, validateBody(schema), async (req, res, next) => {
    try { res.status(201).json(await model.create({ ...req.body, userId: req.user.id })); }
    catch (err) { next(err); }
  });
  router.patch(`${path}/:id`, validateBody(schema.partial()), async (req, res, next) => {
    try {
      const document = await model.findOneAndUpdate({ _id: req.params.id, userId: req.user.id }, req.body, { new: true, runValidators: true });
      if (!document) throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
      res.json(document);
    } catch (err) { next(err); }
  });
  router.delete(`${path}/:id`, async (req, res, next) => {
    try {
      const document = model === StudyTask
        ? await model.findOneAndUpdate(
          { _id: req.params.id, userId: req.user.id, isDeleted: { $ne: true } },
          { $set: { isDeleted: true, updatedAt: new Date() } },
          { new: true, timestamps: false }
        )
        : await model.findOneAndDelete({ _id: req.params.id, userId: req.user.id });
      if (!document) throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
      res.status(200).json({ success: true });
    } catch (err) { next(err); }
  });
  return router;
}

const router = Router();
router.use(authMiddleware);
router.use(crud(Subject, '/subjects', subjectSchema));
router.use(crud(StudyPlan, '/study-plans', planSchema));
router.use(crud(StudyTask, '/tasks', taskSchema));
router.use(crud(StudySession, '/sessions', sessionSchema));
export default router;
