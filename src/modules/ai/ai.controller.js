import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { ConversationMessage } from '../../models/ai.model.js';
import { Assessment, MoodCheckIn } from '../../models/wellness.model.js';
import { StudyTask } from '../../models/planner.model.js';
import { AppError } from '../../utils/AppError.js';
import {
  askRag,
  getInsights,
  summarize,
  voiceSession,
} from '../../integrations/rag/rag.client.js';
import { contextCache, getPersonalContext } from './ai.context.service.js';
import { fetchSummarySourceData } from './summary.service.js';
import {
  asMessageDto,
  createConversationService,
  deleteConversationService,
  generateStudyPlanService,
  getConversationsService,
  getMessagesService,
  processChatMessageService,
} from './ai.service.js';

const conversationTypeSchema = z.enum(['WELLNESS', 'STUDY_PLANNER', 'VOICE']);

export async function createConversation(req, res, next) {
  try {
    const result = await createConversationService(req.user.id, req.body);
    res.status(201).json(result);
  } catch (err) { next(err); }
}

export async function getConversations(req, res, next) {
  try {
    const type = req.query.type === undefined ? undefined : conversationTypeSchema.parse(req.query.type);
    const hasPaging = req.query.before !== undefined || req.query.limit !== undefined;
    const beforeDate = req.query.before ? new Date(req.query.before) : null;
    const limit = Math.min(
      Math.max(1, Number(req.query.limit) || env.PAGE_DEFAULT_LIMIT),
      env.PAGE_MAX_LIMIT
    );

    const result = await getConversationsService(req.user.id, type, beforeDate, limit, hasPaging);
    res.json(result);
  } catch (err) { next(err); }
}

export async function getMessages(req, res, next) {
  try {
    const hasPaging = req.query.before !== undefined || req.query.limit !== undefined;
    const beforeDate = req.query.before ? new Date(req.query.before) : null;
    const limit = Math.min(
      Math.max(1, Number(req.query.limit) || env.PAGE_DEFAULT_LIMIT),
      env.PAGE_MAX_LIMIT
    );

    const result = await getMessagesService(req.user.id, req.params.conversationId, beforeDate, limit, hasPaging);
    res.json(result);
  } catch (err) { next(err); }
}

export async function sendMessage(req, res, next) {
  try {
    const result = await processChatMessageService(req.user.id, req.params.conversationId, req.body);
    res.json(result);
  } catch (err) {
    if (!(err instanceof AppError)) return next(new AppError(503, 'MESSAGE_PERSISTENCE_FAILED', 'Message could not be saved. Retry with the same request ID.'));
    next(err);
  }
}

export async function streamMessage(req, res, next) {
  try {
    const userId = req.user.id;
    const conversationId = req.params.conversationId;
    const requestId = req.body.requestId || randomUUID();

    const messages = await getMessagesService(userId, conversationId, null, 20, true);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');

    const personalContext = await getPersonalContext(userId, req.body.context);
    const result = await askRag({
      requestId,
      userId,
      conversationId,
      conversationType: 'WELLNESS',
      message: req.body.content,
      recentMessages: messages.map(({ role, content }) => ({ role, content })),
      context: personalContext,
      options: { temperature: 0.2, maxTokens: 1024 },
    });

    res.write(`data: ${JSON.stringify({ type: 'delta', content: result.answer })}\n\n`);

    const assistantMsg = await ConversationMessage.create({
      conversationId,
      userId,
      role: 'assistant',
      content: result.answer,
      requestId,
      status: 'COMPLETED',
      sources: result.sources,
      aiMetadata: {
        provider: result.provider,
        model: result.model,
        promptVersion: result.promptVersion,
      },
    });

    res.write(`data: ${JSON.stringify({ type: 'complete', message: asMessageDto(assistantMsg) })}\n\n`);
    res.end();
  } catch (err) {
    if (!res.headersSent) next(err);
    else res.end();
  }
}

export async function deleteConversation(req, res, next) {
  try {
    const result = await deleteConversationService(req.user.id, req.params.conversationId);
    res.json(result);
  } catch (err) { next(err); }
}

export async function generateStudyPlanHandler(req, res, next) {
  try {
    const result = await generateStudyPlanService(req.user.id, req.body);
    res.json(result);
  } catch (err) { next(err); }
}

export async function getInsightsHandler(req, res, next) {
  try {
    const days = Math.min(Math.max(1, Number(req.query.days) || 7), 90);
    const userId = req.user.id;

    const cacheKey = `insights:${userId}:${days}`;
    const cached = contextCache.get(cacheKey);
    if (cached) return res.json(cached);

    const sinceDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    const [moodSeries, taskSeries, assessmentSeries] = await Promise.all([
      MoodCheckIn.aggregate([
        { $match: { userId: new ConversationMessage.base.Types.ObjectId(userId), isDeleted: false, createdAt: { $gte: sinceDate } } },
        { $project: { localDate: 1, mood: 1, intensity: 1, _id: 0 } },
      ]),
      StudyTask.aggregate([
        { $match: { userId: new ConversationMessage.base.Types.ObjectId(userId), isDeleted: false, createdAt: { $gte: sinceDate } } },
        { $project: { scheduledDate: 1, status: 1, priority: 1, _id: 0 } },
      ]),
      Assessment.aggregate([
        { $match: { userId: new ConversationMessage.base.Types.ObjectId(userId), completedAt: { $gte: sinceDate } } },
        { $project: { totalScore: 1, resultCategory: 1, completedAt: 1, _id: 0 } },
      ]),
    ]);

    const result = await getInsights({
      requestId: randomUUID(),
      userId,
      days,
      moodSeries,
      taskSeries,
      assessmentSeries,
    });

    contextCache.set(cacheKey, result);
    res.json(result);
  } catch (err) { next(err); }
}

export async function summarizeHandler(req, res, next) {
  try {
    const userId = req.user.id;
    const { target, range, style } = req.body;

    const cacheKey = `summarize:${userId}:${target}:${range || ''}:${style || ''}`;
    const cached = contextCache.get(cacheKey);
    if (cached) return res.json(cached);

    const items = await fetchSummarySourceData(userId, target, range);
    const result = await summarize({
      requestId: randomUUID(),
      userId,
      target,
      range,
      style,
      items,
    });

    contextCache.set(cacheKey, result);
    res.json(result);
  } catch (err) { next(err); }
}

export async function ingestDocumentsHandler(req, res, next) {
  try {
    const userId = req.user.id;
    const response = await fetch(`${env.AI_SERVICE_URL.replace(/\/$/, '')}/ingest`, {
      method: 'POST',
      headers: {
        'content-type': req.headers['content-type'] || 'application/json',
        'x-service-api-key': env.AI_SERVICE_API_KEY,
        'x-authenticated-user-id': userId,
      },
      body: JSON.stringify(req.body),
      signal: AbortSignal.timeout(env.AI_SERVICE_TIMEOUT_MS),
    });

    if (!response.ok) throw new AppError(response.status, 'INGEST_FAILED', 'Document ingestion failed.');
    const result = await response.json();
    res.json(result);
  } catch (err) { next(err); }
}

export async function voiceSessionHandler(req, res, next) {
  try {
    const userId = req.user.id;
    const allowedModes = env.VOICE_MODES.split(',').map((m) => m.trim());
    if (!allowedModes.includes(req.body.mode)) {
      throw new AppError(400, 'BAD_REQUEST', `Invalid voice mode. Allowed: ${env.VOICE_MODES}`);
    }

    const context = await getPersonalContext(userId, { includeMoodSummary: true, includeStudySummary: true });
    const result = await voiceSession({
      requestId: randomUUID(),
      userId,
      mode: req.body.mode,
      locale: req.body.locale,
      currentRoute: req.body.currentRoute,
      context,
    });

    res.json(result);
  } catch (err) { next(err); }
}
