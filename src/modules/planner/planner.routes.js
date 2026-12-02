import { Router } from 'express';
import { z } from 'zod';
import { authMiddleware } from '../../middleware/auth.middleware.js';
import { validateBody } from '../../middleware/validate.middleware.js';
import { AppError } from '../../utils/AppError.js';
import { StudyPlan, StudySession, StudyTask, Subject } from '../../models/planner.model.js';
import { invalidateUserContext } from '../ai/ai.context.service.js';
import { env } from '../../config/env.js';

import { generatedSessionSchema } from './planner.schemas.js';

const subjectSchema = z.object({ name: z.string().trim().min(1).max(200) });
const planSchema = z.object({
  title: z.string().trim().min(1).max(300),
  summary: z.string().max(2000).optional(),
  status: z.enum(['DRAFT', 'ACCEPTED', 'ACTIVE', 'COMPLETED', 'ARCHIVED', 'REJECTED']).optional(),
  sessions: z.array(generatedSessionSchema).optional(),
});
const taskSchema = z.object({
  subjectId: z.string().optional(),
  title: z.string().trim().min(1).max(300),
  description: z.string().max(2000).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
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

const planTransitions = {
  DRAFT: ['ACCEPTED', 'REJECTED'],
  ACCEPTED: ['ACTIVE', 'COMPLETED', 'ARCHIVED'],
  ACTIVE: ['COMPLETED', 'ARCHIVED'],
  COMPLETED: ['ARCHIVED'],
  REJECTED: ['ARCHIVED'],
  ARCHIVED: [],
};

function getPaging(req) {
  const hasPaging = req.query.before !== undefined || req.query.limit !== undefined;
  const limit = Math.min(
    Math.max(1, Number(req.query.limit) || env.PAGE_DEFAULT_LIMIT),
    env.PAGE_MAX_LIMIT
  );
  const beforeDate = req.query.before ? new Date(req.query.before) : null;
  return { hasPaging, limit, beforeDate };
}

async function updateStudyPlan(req) {
  const plan = await StudyPlan.findOne({ _id: req.params.id, userId: req.user.id });
  if (!plan) return null;

  const currentStatus = plan.status ?? 'DRAFT';
  const nextStatus = req.body.status;
  if (nextStatus && nextStatus !== currentStatus && !planTransitions[currentStatus]?.includes(nextStatus)) {
    throw new AppError(409, 'INVALID_PLAN_TRANSITION', `Study plan cannot move from ${currentStatus} to ${nextStatus}.`);
  }

  Object.assign(plan, req.body);
  if (nextStatus === 'ACCEPTED' && !plan.acceptedAt) plan.acceptedAt = new Date();
  if (nextStatus === 'REJECTED' && !plan.rejectedAt) plan.rejectedAt = new Date();
  if (nextStatus === 'ARCHIVED' && !plan.archivedAt) plan.archivedAt = new Date();
  await plan.save();
  invalidateUserContext(req.user.id);
  return plan;
}

function crud(model, path, schema, { createDocument, updateDocument } = {}) {
  const router = Router();
  router.get(path, async (req, res, next) => {
    try {
      const { hasPaging, limit, beforeDate } = getPaging(req);
      const filter = { userId: req.user.id };
      if (model === StudyTask || model === Subject) {
        filter.isDeleted = false;
      }
      if (beforeDate) filter.createdAt = { $lt: beforeDate };

      const query = model.find(filter).sort({ createdAt: -1 }).lean();
      if (hasPaging) query.limit(limit);

      const docs = await query;
      res.json(docs);
    } catch (err) { next(err); }
  });

  router.post(path, validateBody(schema), async (req, res, next) => {
    try {
      const document = createDocument
        ? await createDocument(req)
        : await model.create({ ...req.body, userId: req.user.id });
      invalidateUserContext(req.user.id);
      res.status(201).json(document);
    } catch (err) { next(err); }
  });

  router.patch(`${path}/:id`, validateBody(schema.partial()), async (req, res, next) => {
    try {
      const document = updateDocument
        ? await updateDocument(req)
        : await model.findOneAndUpdate({ _id: req.params.id, userId: req.user.id }, req.body, { new: true, runValidators: true });
      if (!document) throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
      invalidateUserContext(req.user.id);
      res.json(document);
    } catch (err) { next(err); }
  });

  router.delete(`${path}/:id`, async (req, res, next) => {
    try {
      const document = model === StudyTask
        ? await model.findOneAndUpdate(
          { _id: req.params.id, userId: req.user.id, isDeleted: false },
          { $set: { isDeleted: true, updatedAt: new Date() } },
          { new: true, timestamps: false }
        )
        : await model.findOneAndDelete({ _id: req.params.id, userId: req.user.id });
      if (!document) throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
      invalidateUserContext(req.user.id);
      res.status(200).json({ success: true });
    } catch (err) { next(err); }
  });

  return router;
}

const router = Router();
router.use(authMiddleware);
router.use(crud(Subject, '/subjects', subjectSchema));
router.use(crud(StudyPlan, '/study-plans', planSchema, {
  createDocument: async (req) => {
    if (req.body.status && req.body.status !== 'DRAFT') {
      throw new AppError(400, 'BAD_REQUEST', 'New study plans must start as DRAFT.');
    }
    const created = await StudyPlan.create({ ...req.body, userId: req.user.id, status: 'DRAFT' });
    invalidateUserContext(req.user.id);
    return created;
  },
  updateDocument: updateStudyPlan,
}));
router.use(crud(StudyTask, '/tasks', taskSchema));
router.use(crud(StudySession, '/sessions', sessionSchema));
export default router;
