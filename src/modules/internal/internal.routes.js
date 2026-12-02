import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { Conversation, ConversationMessage } from '../../models/ai.model.js';
import { StudyPlan, StudyTask } from '../../models/planner.model.js';
import { User } from '../../models/user.model.js';
import { AppError } from '../../utils/AppError.js';
import { invalidateUserContext } from '../ai/ai.context.service.js';
import { fetchSummarySourceData } from '../ai/summary.service.js';
import capabilitiesRegistry from './capabilities.json' with { type: 'json' };

async function serviceAuth(req, res, next) {
  try {
    const serviceKey = req.headers['x-service-api-key'];
    if (!serviceKey || typeof serviceKey !== 'string') {
      throw new AppError(401, 'UNAUTHORIZED', 'Missing or invalid service API key.');
    }
    const expectedKey = env.AI_SERVICE_API_KEY || '';
    const bufKey = Buffer.from(serviceKey);
    const bufExp = Buffer.from(expectedKey);
    if (bufKey.length !== bufExp.length || !crypto.timingSafeEqual(bufKey, bufExp)) {
      throw new AppError(401, 'UNAUTHORIZED', 'Invalid service API key.');
    }

    const userId = req.headers['x-user-id'];
    if (!userId || typeof userId !== 'string' || !/^[a-f\d]{24}$/i.test(userId)) {
      throw new AppError(400, 'BAD_REQUEST', 'Missing or invalid x-user-id header.');
    }

    const userExists = await User.exists({ _id: userId });
    if (!userExists) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User does not exist.');
    }

    req.internalUserId = userId;
    next();
  } catch (err) {
    next(err);
  }
}

// Dispatch schemas and handlers
const dispatchMap = {
  'plan.get': {
    schema: z.object({}),
    requiresConfirmation: false,
    handler: async (userId) => {
      const plan = await StudyPlan.findOne({ userId, status: { $in: ['ACCEPTED', 'DRAFT', 'ACTIVE'] } }).sort({ updatedAt: -1 }).lean();
      return plan ? { id: String(plan._id), title: plan.title, status: plan.status, sessions: plan.sessions } : null;
    },
  },

  'task.create': {
    schema: z.object({
      title: z.string().trim().min(1).max(300),
      scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).default('MEDIUM'),
      description: z.string().max(2000).optional(),
    }),
    requiresConfirmation: true,
    handler: async (userId, params) => {
      const task = await StudyTask.create({
        userId,
        title: params.title,
        scheduledDate: params.scheduledDate,
        priority: params.priority,
        description: params.description ?? '',
        status: 'PENDING',
        source: 'AI_GENERATED',
      });
      invalidateUserContext(userId);
      return { id: String(task._id), title: task.title, scheduledDate: task.scheduledDate, status: task.status };
    },
  },

  'task.reschedule': {
    schema: z.object({
      taskId: z.string().min(1),
      scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }),
    requiresConfirmation: true,
    handler: async (userId, params) => {
      const task = await StudyTask.findOneAndUpdate(
        { _id: params.taskId, userId, isDeleted: false },
        { $set: { scheduledDate: params.scheduledDate, updatedAt: new Date() } },
        { new: true }
      );
      if (!task) throw new AppError(404, 'NOT_FOUND', 'Task not found.');
      invalidateUserContext(userId);
      return { id: String(task._id), title: task.title, scheduledDate: task.scheduledDate };
    },
  },

  'task.complete': {
    schema: z.object({
      taskId: z.string().min(1),
    }),
    requiresConfirmation: true,
    handler: async (userId, params) => {
      const task = await StudyTask.findOneAndUpdate(
        { _id: params.taskId, userId, isDeleted: false },
        { $set: { status: 'COMPLETED', completedAt: new Date(), completed: true, updatedAt: new Date() } },
        { new: true }
      );
      if (!task) throw new AppError(404, 'NOT_FOUND', 'Task not found.');
      invalidateUserContext(userId);
      return { id: String(task._id), title: task.title, status: task.status };
    },
  },

  'summary.source_data': {
    schema: z.object({
      target: z.string().default('today'),
      range: z.string().optional(),
    }),
    requiresConfirmation: false,
    handler: async (userId, params) => {
      return fetchSummarySourceData(userId, params.target, params.range);
    },
  },

  'study_plan.generate_draft': {
    schema: z.object({
      studentRequirements: z.string().trim().min(1).max(5000),
    }),
    requiresConfirmation: true,
    handler: async (userId, params) => {
      const plan = await StudyPlan.create({
        userId,
        title: 'Generated Study Plan',
        summary: params.studentRequirements,
        status: 'DRAFT',
        sessions: [],
      });
      invalidateUserContext(userId);
      return { planId: String(plan._id), title: plan.title, status: plan.status };
    },
  },
};

const router = Router();
router.use(serviceAuth);

router.get('/capabilities', (_req, res) => {
  res.json({ capabilities: capabilitiesRegistry });
});

router.post('/capabilities/:id/execute', async (req, res, next) => {
  try {
    const { id } = req.params;
    const dispatch = dispatchMap[id];
    if (!dispatch) {
      throw new AppError(404, 'UNKNOWN_CAPABILITY', `Unknown capability ID: ${id}`);
    }

    if (dispatch.requiresConfirmation && req.body.confirmed !== true) {
      throw new AppError(409, 'CONFIRMATION_REQUIRED', 'Confirmation required to execute this capability.');
    }

    const params = dispatch.schema.parse(req.body.parameters || req.body);
    const result = await dispatch.handler(req.internalUserId, params, req.body);
    res.json({ success: true, capabilityId: id, result });
  } catch (err) {
    next(err);
  }
});

const transcriptSchema = z.object({
  sessionId: z.string().min(1).max(200),
  mode: z.string().default('assistant'),
  turns: z.array(z.object({
    role: z.enum(['user', 'assistant']),
    text: z.string().min(1).max(10000),
    ts: z.number().optional(),
  })).default([]),
  summary: z.string().optional(),
});

router.post('/voice/transcripts', async (req, res, next) => {
  try {
    const payload = transcriptSchema.parse(req.body);
    const userId = req.internalUserId;

    // Idempotency check on sessionId
    const existing = await Conversation.findOne({ sessionId: payload.sessionId, userId });
    if (existing) {
      return res.json({ success: true, conversationId: String(existing._id), duplicated: true });
    }

    let conversation;
    try {
      conversation = await Conversation.create({
        userId,
        title: `Voice Session (${payload.mode})`,
        type: 'VOICE',
        sessionId: payload.sessionId,
      });
    } catch (err) {
      if (err?.code === 11000) {
        const dup = await Conversation.findOne({ sessionId: payload.sessionId, userId });
        return res.json({ success: true, conversationId: String(dup._id), duplicated: true });
      }
      throw err;
    }

    if (payload.turns.length > 0) {
      const messagesToInsert = payload.turns.map((turn) => ({
        conversationId: conversation._id,
        userId,
        role: turn.role,
        content: turn.text,
        status: 'COMPLETED',
        createdAt: turn.ts ? new Date(turn.ts) : new Date(),
      }));

      await ConversationMessage.insertMany(messagesToInsert);
    }

    res.status(201).json({ success: true, conversationId: String(conversation._id), messageCount: payload.turns.length });
  } catch (err) {
    next(err);
  }
});

export default router;
