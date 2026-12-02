import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { authMiddleware } from '../../middleware/auth.middleware.js';
import { validateBody } from '../../middleware/validate.middleware.js';
import { StudyTask } from '../../models/planner.model.js';
import { JournalEntry, MoodCheckIn } from '../../models/wellness.model.js';
import { invalidateUserContext } from '../ai/ai.context.service.js';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const timestamp = z.union([z.string().datetime({ offset: true }), z.number().int().nonnegative()]);

const moodSchema = z.object({
  id: z.string().min(1),
  mood: z.enum(['VERY_HAPPY', 'HAPPY', 'NEUTRAL', 'LOW', 'VERY_LOW']),
  intensity: z.number().int().min(1).max(5),
  note: z.string().max(2000).nullable().optional(),
  localDate: date,
  createdAt: timestamp.optional(),
  updatedAt: timestamp.optional(),
  isDeleted: z.boolean().optional(),
});

const journalSchema = z.object({
  id: z.string().min(1),
  date,
  prompt: z.string().trim().min(1).max(500),
  content: z.string().trim().min(1).max(10000),
  mood: z.enum(['VERY_HAPPY', 'HAPPY', 'NEUTRAL', 'LOW', 'VERY_LOW']).nullable().optional(),
  createdAt: timestamp.optional(),
  updatedAt: timestamp.optional(),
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
  createdAt: timestamp.optional(),
  updatedAt: timestamp.optional(),
  completedAt: timestamp.nullable().optional(),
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
    clientUpdatedAt: z.number().int().min(0).max(8_640_000_000_000_000),
  })).max(500),
});

const configurations = {
  MOOD: {
    model: MoodCheckIn,
    schema: moodSchema,
    fields: ['mood', 'intensity', 'note', 'localDate', 'isDeleted'],
    fallbackQuery: (payload) => ({ localDate: payload.localDate }),
  },
  JOURNAL: {
    model: JournalEntry,
    schema: journalSchema,
    fields: ['date', 'prompt', 'content', 'mood', 'isDeleted'],
  },
  STUDY_TASK: {
    model: StudyTask,
    schema: taskSchema,
    fields: ['subjectId', 'title', 'description', 'scheduledDate', 'startTime', 'estimatedDurationMinutes', 'priority', 'status', 'completedAt', 'studyPlanId', 'source', 'isDeleted'],
  },
};

function asDate(value) {
  return value instanceof Date ? value : new Date(value);
}

function toEntity(payload, fields, syncId, clientUpdatedAt) {
  const entity = { syncId, syncAt: new Date() };
  for (const field of fields) {
    if (payload[field] !== undefined) entity[field] = payload[field];
  }
  if (entity.completedAt != null) entity.completedAt = asDate(entity.completedAt);
  entity.createdAt = payload.createdAt != null ? asDate(payload.createdAt) : new Date(clientUpdatedAt);
  entity.updatedAt = asDate(payload.updatedAt ?? clientUpdatedAt);
  return entity;
}

function serialize(record) {
  const value = record.toObject ? record.toObject() : record;
  const { _id, syncId, syncAt, userId, __v, ...fields } = value;
  return { id: syncId ?? String(_id), ...fields };
}

const router = Router();
router.use(authMiddleware);

router.post('/push', validateBody(pushSchema), async (req, res, next) => {
  try {
    const userId = req.user.id;
    const syncedIds = [];
    const failed = [];

    // Group items by entityType
    const grouped = new Map(); // entityType -> Array of { item, parsedPayload, entity }
    for (const item of req.body.items) {
      try {
        const config = configurations[item.entityType];
        if (!config) throw new Error(`Unknown entityType: ${item.entityType}`);
        const rawPayload = JSON.parse(item.payloadJson);
        const payload = config.schema.parse(rawPayload);
        if (payload.id !== item.entityId) throw new Error('entityId must match payload id.');

        const entity = toEntity(payload, config.fields, item.entityId, item.clientUpdatedAt);
        entity.isDeleted = item.operation === 'DELETE' || payload.isDeleted === true;

        if (!grouped.has(item.entityType)) grouped.set(item.entityType, []);
        grouped.get(item.entityType).push({ item, payload, entity });
      } catch (err) {
        failed.push({
          outboxId: item.outboxId,
          reason: err?.issues?.map((issue) => issue.message).join('; ') || err.message || 'Unable to sync item.',
        });
      }
    }

    // Process each group in batch
    for (const [entityType, groupItems] of grouped.entries()) {
      const config = configurations[entityType];
      const syncIds = groupItems.map((g) => g.entity.syncId);

      // Find existing by syncId in one query
      const existingDocsList = await config.model.find({ userId, syncId: { $in: syncIds } }).lean();
      const existingBySyncId = new Map(existingDocsList.map((doc) => [doc.syncId, doc]));

      // For MOOD, handle fallback localDate query for misses
      const existingByLocalDate = new Map();
      if (entityType === 'MOOD') {
        const missingLocalDates = groupItems
          .filter((g) => !existingBySyncId.has(g.entity.syncId))
          .map((g) => g.payload.localDate);
        if (missingLocalDates.length > 0) {
          const fallbackDocs = await config.model.find({ userId, localDate: { $in: missingLocalDates } }).lean();
          for (const doc of fallbackDocs) {
            existingByLocalDate.set(doc.localDate, doc);
          }
        }
      }

      const bulkOps = [];
      const itemOpMap = []; // Store mapping for result tracking: { outboxId, existingDoc, entity, operationType }

      for (const { item, payload, entity } of groupItems) {
        const existing = existingBySyncId.get(entity.syncId)
          || (entityType === 'MOOD' ? existingByLocalDate.get(payload.localDate) : null);
        const incomingUpdatedAt = entity.updatedAt ?? new Date(item.clientUpdatedAt);

        if (existing && new Date(existing.updatedAt) > incomingUpdatedAt) {
          // Existing is newer, client is behind -> count as synced
          syncedIds.push(item.outboxId);
          continue;
        }

        if (existing) {
          const update = { ...entity };
          delete update.createdAt;
          bulkOps.push({
            updateOne: {
              filter: { _id: existing._id, userId, updatedAt: { $lte: incomingUpdatedAt } },
              update: { $set: update },
            },
          });
          itemOpMap.push({ outboxId: item.outboxId });
        } else {
          bulkOps.push({
            insertOne: {
              document: { ...entity, userId },
            },
          });
          itemOpMap.push({ outboxId: item.outboxId });
        }
      }

      if (bulkOps.length > 0) {
        try {
          await config.model.bulkWrite(bulkOps, { ordered: false });
          for (const opInfo of itemOpMap) {
            syncedIds.push(opInfo.outboxId);
          }
        } catch (err) {
          // If bulkWrite had writeErrors, handle per item if needed
          if (err.writeErrors) {
            const errorIndices = new Set(err.writeErrors.map((e) => e.index));
            for (let i = 0; i < itemOpMap.length; i++) {
              if (errorIndices.has(i)) {
                failed.push({
                  outboxId: itemOpMap[i].outboxId,
                  reason: 'Database write error during bulk operation.',
                });
              } else {
                syncedIds.push(itemOpMap[i].outboxId);
              }
            }
          } else {
            for (const opInfo of itemOpMap) {
              failed.push({ outboxId: opInfo.outboxId, reason: err.message || 'Bulk write failed.' });
            }
          }
        }
      }
    }

    if (syncedIds.length > 0) {
      invalidateUserContext(userId);
    }

    logger.info({ itemCount: req.body.items.length, syncedCount: syncedIds.length, failedCount: failed.length }, 'Sync push completed');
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
    const limit = Math.min(
      Math.max(1, Number(req.query.limit) || env.SYNC_PULL_MAX),
      env.SYNC_PULL_MAX
    );

    const sinceDate = new Date(since);
    const delta = { $or: [{ updatedAt: { $gt: sinceDate } }, { syncAt: { $gt: sinceDate } }] };

    const [moods, journals, studyTasks] = await Promise.all([
      MoodCheckIn.find({ userId: req.user.id, ...delta }).sort({ updatedAt: 1 }).limit(limit + 1).lean(),
      JournalEntry.find({ userId: req.user.id, ...delta }).sort({ updatedAt: 1 }).limit(limit + 1).lean(),
      StudyTask.find({ userId: req.user.id, ...delta }).sort({ updatedAt: 1 }).limit(limit + 1).lean(),
    ]);

    const totalCount = moods.length + journals.length + studyTasks.length;
    const hasMore = totalCount > limit;

    const trimmedMoods = moods.slice(0, limit);
    const trimmedJournals = journals.slice(0, limit - trimmedMoods.length);
    const trimmedTasks = studyTasks.slice(0, limit - trimmedMoods.length - trimmedJournals.length);

    let nextSince = since;
    const allFetched = [...trimmedMoods, ...trimmedJournals, ...trimmedTasks];
    for (const doc of allFetched) {
      const updatedMs = doc.updatedAt ? new Date(doc.updatedAt).getTime() : 0;
      const syncMs = doc.syncAt ? new Date(doc.syncAt).getTime() : 0;
      const maxMs = Math.max(updatedMs, syncMs);
      if (maxMs > nextSince) nextSince = maxMs;
    }

    res.json({
      serverTimestamp: Date.now(),
      nextSince,
      hasMore,
      moods: trimmedMoods.map(serialize),
      journals: trimmedJournals.map(serialize),
      studyTasks: trimmedTasks.map(serialize),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
