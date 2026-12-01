import { Router } from 'express';
import { z } from 'zod';
import { authMiddleware } from '../../middleware/auth.middleware.js';
import { validateBody } from '../../middleware/validate.middleware.js';
import { StudyTask } from '../../models/planner.model.js';
import { JournalEntry, MoodCheckIn } from '../../models/wellness.model.js';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const moodSchema = z.object({
  id: z.string().min(1),
  mood: z.enum(['VERY_HAPPY', 'HAPPY', 'NEUTRAL', 'LOW', 'VERY_LOW']),
  intensity: z.number().int().min(1).max(5),
  note: z.string().max(2000).nullable().optional(),
  localDate: date,
  createdAt: z.string().datetime({ offset: true }).optional(),
  updatedAt: z.string().datetime({ offset: true }),
  isDeleted: z.boolean().optional(),
});
const journalSchema = z.object({
  id: z.string().min(1),
  date,
  prompt: z.string().trim().min(1).max(500),
  content: z.string().trim().min(1).max(10000),
  mood: z.enum(['VERY_HAPPY', 'HAPPY', 'NEUTRAL', 'LOW', 'VERY_LOW']).nullable().optional(),
  createdAt: z.string().datetime({ offset: true }).optional(),
  updatedAt: z.string().datetime({ offset: true }),
  isDeleted: z.boolean().optional(),
});
const taskSchema = z.object({
  id: z.string().min(1),
  subjectId: z.string().nullable().optional(),
  title: z.string().trim().min(1).max(300),
  description: z.string().max(2000).nullable().optional(),
  scheduledDate: date,
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  estimatedDurationMinutes: z.number().int().min(1).max(1440).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH']),
  status: z.enum(['PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']),
  createdAt: z.string().datetime({ offset: true }).optional(),
  updatedAt: z.string().datetime({ offset: true }),
  completedAt: z.string().datetime({ offset: true }).nullable().optional(),
  studyPlanId: z.string().nullable().optional(),
  source: z.enum(['MANUAL', 'AI_GENERATED']),
  isDeleted: z.boolean().optional(),
});

const pushSchema = z.object({
  items: z.array(z.object({
    outboxId: z.string().min(1).max(200),
    entityType: z.enum(['MOOD', 'JOURNAL', 'STUDY_TASK']),
    entityId: z.string().min(1).max(200),
    operation: z.enum(['CREATE', 'UPDATE', 'DELETE']),
    payloadJson: z.string().max(100_000),
    clientUpdatedAt: z.number().int().nonnegative(),
  })).max(500),
});

const configurations = {
  MOOD: {
    model: MoodCheckIn,
    schema: moodSchema,
    fields: ['mood', 'intensity', 'note', 'localDate', 'isDeleted'],
    fallbackQuery: (payload) => ({ localDate: payload.localDate }),
  },
  JOURNAL: { model: JournalEntry, schema: journalSchema, fields: ['date', 'prompt', 'content', 'mood', 'isDeleted'] },
  STUDY_TASK: {
    model: StudyTask,
    schema: taskSchema,
    fields: ['subjectId', 'title', 'description', 'scheduledDate', 'startTime', 'estimatedDurationMinutes', 'priority', 'status', 'completedAt', 'studyPlanId', 'source', 'isDeleted'],
  },
};

function toEntity(payload, fields, syncId) {
  const entity = { syncId };
  for (const field of fields) {
    if (payload[field] !== undefined) entity[field] = payload[field];
  }
  if (entity.completedAt) entity.completedAt = new Date(entity.completedAt);
  entity.createdAt = payload.createdAt ? new Date(payload.createdAt) : new Date(payload.updatedAt);
  entity.updatedAt = new Date(payload.updatedAt);
  return entity;
}

async function applyItem(userId, item) {
  const config = configurations[item.entityType];
  const rawPayload = JSON.parse(item.payloadJson);
  const payload = config.schema.parse(rawPayload);
  if (payload.id !== item.entityId) throw new Error('entityId must match payload id.');

  const entity = toEntity(payload, config.fields, item.entityId);
  entity.isDeleted = item.operation === 'DELETE' || payload.isDeleted === true;

  let existing = await config.model.findOne({ userId, syncId: item.entityId });
  if (!existing && config.fallbackQuery) existing = await config.model.findOne({ userId, ...config.fallbackQuery(payload) });
  const incomingUpdatedAt = entity.updatedAt ?? new Date(item.clientUpdatedAt);
  if (existing && existing.updatedAt > incomingUpdatedAt) return;

  if (existing) {
    delete entity.createdAt;
    const result = await config.model.updateOne(
      { _id: existing._id, userId, updatedAt: { $lte: incomingUpdatedAt } },
      { $set: entity },
      { runValidators: true, timestamps: false }
    );
    if (result.matchedCount === 0) return;
  } else {
    entity.userId = userId;
    try {
      await new config.model(entity).save({ timestamps: false });
    } catch (err) {
      if (err?.code !== 11000) throw err;
      const latest = await config.model.findOne({ userId, syncId: item.entityId })
        ?? (config.fallbackQuery ? await config.model.findOne({ userId, ...config.fallbackQuery(payload) }) : null);
      if (latest && latest.updatedAt <= incomingUpdatedAt) {
        const update = { ...entity };
        delete update.createdAt;
        await config.model.updateOne(
          { _id: latest._id, userId, updatedAt: { $lte: incomingUpdatedAt } },
          { $set: update },
          { runValidators: true, timestamps: false }
        );
      }
    }
  }
}

function serialize(record) {
  const value = record.toObject ? record.toObject() : record;
  const { _id, syncId, userId, __v, ...fields } = value;
  return { id: syncId ?? String(_id), ...fields };
}

const router = Router();
router.use(authMiddleware);
router.post('/push', validateBody(pushSchema), async (req, res, next) => {
  try {
    const syncedIds = [];
    const failed = [];
    for (const item of req.body.items) {
      try {
        await applyItem(req.user.id, item);
        syncedIds.push(item.outboxId);
      } catch (err) {
        failed.push({ outboxId: item.outboxId, reason: err?.issues?.map((issue) => issue.message).join('; ') || err.message || 'Unable to sync item.' });
      }
    }
    res.json({ syncedIds, failed, serverTimestamp: Date.now() });
  } catch (err) {
    next(err);
  }
});

router.get('/pull', async (req, res, next) => {
  try {
    const since = req.query.since === undefined ? 0 : Number(req.query.since);
    if (!Number.isSafeInteger(since) || since < 0) {
      return res.status(400).json({ status: 400, code: 'BAD_REQUEST', message: 'since must be a non-negative epoch millisecond value.' });
    }
    const updatedAt = { $gt: new Date(since) };
    const [moods, journals, studyTasks] = await Promise.all([
      MoodCheckIn.find({ userId: req.user.id, updatedAt }).sort({ updatedAt: 1 }),
      JournalEntry.find({ userId: req.user.id, updatedAt }).sort({ updatedAt: 1 }),
      StudyTask.find({ userId: req.user.id, updatedAt }).sort({ updatedAt: 1 }),
    ]);
    res.json({
      serverTimestamp: Date.now(),
      moods: moods.map(serialize),
      journals: journals.map(serialize),
      studyTasks: studyTasks.map(serialize),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
