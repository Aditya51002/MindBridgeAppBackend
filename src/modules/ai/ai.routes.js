import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { ZodError, z } from 'zod';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { authMiddleware } from '../../middleware/auth.middleware.js';
import { validateBody } from '../../middleware/validate.middleware.js';
import { Conversation, ConversationMessage } from '../../models/ai.model.js';
import { StudyPlan } from '../../models/planner.model.js';
import { AppError } from '../../utils/AppError.js';
import { askRag, retrieveRag } from '../../integrations/rag/rag.client.js';
import { getPersonalContext } from './ai.context.service.js';
import { buildStudyPlanContext } from './study-plan-context.service.js';

const router = Router();
const conversationTypeSchema = z.enum(['WELLNESS', 'STUDY_PLANNER']);
const conversationSchema = z.object({
  title: z.string().trim().min(1).max(200).nullable().optional(),
  type: conversationTypeSchema.default('WELLNESS'),
});
const messageSchema = z.object({
  content: z.string().trim().min(1).max(10000),
  requestId: z.string().trim().min(1).max(100).optional(),
  context: z.object({
    includeMoodSummary: z.boolean().default(false),
    includeAssessmentSummary: z.boolean().default(false),
    includeStudySummary: z.boolean().default(false),
  }).default({}),
});
const generatePlanSchema = z.object({
  studentRequirements: z.string().trim().min(1).max(5000),
  existingSubjects: z.array(z.object({ id: z.string().min(1), name: z.string().trim().min(1).max(200) })).max(100),
  availabilityContext: z.string().trim().max(5000),
  includeJournalContext: z.boolean().default(false),
});
const generatedSessionSchema = z.object({
  temporaryId: z.string().optional(),
  subjectId: z.string().nullable().optional(),
  title: z.string().trim().min(1).max(300),
  description: z.string().max(2000).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  durationMinutes: z.number().int().min(1).max(1440),
  sessionType: z.enum(['FOCUS', 'SHORT_BREAK', 'LONG_BREAK']),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH']),
});
const generatedPlanSchema = z.object({
  title: z.string().trim().min(1).max(300),
  summary: z.string().max(2000),
  sessions: z.array(generatedSessionSchema).min(1).max(100),
});

async function generateText(contents, { json = false, systemInstruction } = {}) {
  if (!env.GEMINI_API_KEY) {
    throw new AppError(503, 'SERVICE_UNAVAILABLE', 'AI service is not configured.');
  }
  let response;
  try {
    response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.AI_MODEL)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: JSON.stringify({
        contents,
        ...(systemInstruction ? { systemInstruction: { parts: [{ text: systemInstruction }] } } : {}),
        ...(json ? { generationConfig: { responseMimeType: 'application/json', temperature: 0.4 } } : {}),
      }),
      signal: AbortSignal.timeout(env.AI_SERVICE_TIMEOUT_MS),
    });
  } catch (error) {
    const errorName = error instanceof Error ? error.name : 'UnknownError';
    if (errorName === 'TimeoutError' || errorName === 'AbortError') {
      throw new AppError(504, 'AI_SERVICE_TIMEOUT', 'AI service timed out. Please try again.');
    }
    logger.warn({ model: env.AI_MODEL, errorName }, 'Gemini generation request failed');
    throw new AppError(503, 'AI_SERVICE_UNAVAILABLE', 'AI service is unavailable. Please try again later.');
  }
  if (!response.ok) {
    logger.warn({ model: env.AI_MODEL, providerStatus: response.status }, 'Gemini generation request failed');
    if (response.status === 429) {
      throw new AppError(503, 'AI_SERVICE_RATE_LIMITED', 'AI service is busy. Please try again later.');
    }
    if (response.status === 401 || response.status === 403) {
      throw new AppError(503, 'AI_SERVICE_CONFIGURATION_ERROR', 'AI service is not configured correctly. Please contact support.');
    }
    if (response.status >= 500) {
      throw new AppError(503, 'AI_SERVICE_UNAVAILABLE', 'AI service is unavailable. Please try again later.');
    }
    throw new AppError(502, 'AI_SERVICE_INVALID_RESPONSE', 'AI service could not complete the request. Please try again later.');
  }
  let result;
  try { result = await response.json(); }
  catch { throw new AppError(502, 'BAD_GATEWAY', 'AI service returned an invalid response. Please try again.'); }
  const text = result.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('').trim();
  if (!text) throw new AppError(502, 'BAD_GATEWAY', 'AI service returned an empty response. Please try again.');
  return text;
}

function asMessage(message) {
  return {
    id: String(message._id),
    conversationId: String(message.conversationId),
    userId: String(message.userId),
    role: message.role,
    content: message.content,
    createdAt: message.createdAt,
    ...(message.sources?.length ? { sources: message.sources } : {}),
  };
}

function isDuplicateKey(err) {
  return err?.code === 11000;
}

async function clearGeneratedResult(message) {
  message.generatedAnswer = undefined;
  message.generatedSources = undefined;
  message.generatedAiMetadata = undefined;
  message.errorCode = undefined;
  message.status = 'COMPLETED';
  await message.save();
}

router.use(authMiddleware);
router.post('/conversations', validateBody(conversationSchema), async (req, res, next) => {
  try {
    const conversation = await Conversation.create({
      userId: req.user.id,
      title: req.body.title ?? (req.body.type === 'STUDY_PLANNER' ? 'Study Plan Session' : 'Wellness Chat'),
      type: req.body.type,
    });
    res.status(201).json({
      id: String(conversation._id),
      userId: String(conversation.userId),
      title: conversation.title,
      type: conversation.type,
      createdAt: conversation.createdAt,
      updatedAt: conversation.updatedAt,
    });
  } catch (err) { next(err); }
});

router.get('/conversations', async (req, res, next) => {
  try {
    const type = req.query.type === undefined ? undefined : conversationTypeSchema.parse(req.query.type);
    const filter = { userId: req.user.id };
    if (type === 'WELLNESS') filter.$or = [{ type }, { type: { $exists: false } }];
    else if (type) filter.type = type;
    const conversations = await Conversation.find(filter).sort({ updatedAt: -1 }).lean();
    res.json(conversations.map(({ _id, userId, title, type: conversationType, createdAt, updatedAt }) => ({
      id: String(_id),
      userId: String(userId),
      title: title ?? (conversationType === 'STUDY_PLANNER' ? 'Study Plan Session' : 'Wellness Chat'),
      type: conversationType ?? 'WELLNESS',
      createdAt,
      updatedAt,
    })));
  } catch (err) { next(err); }
});

router.get('/conversations/:conversationId/messages', async (req, res, next) => {
  try {
    if (!/^[a-f\d]{24}$/i.test(req.params.conversationId)) throw new AppError(404, 'NOT_FOUND', 'Conversation not found.');
    const conversation = await Conversation.findOne({ _id: req.params.conversationId, userId: req.user.id });
    if (!conversation) throw new AppError(404, 'NOT_FOUND', 'Conversation not found.');
    const messages = await ConversationMessage.find({ conversationId: conversation._id, userId: req.user.id }).sort({ createdAt: 1 });
    res.json(messages.map(asMessage));
  } catch (err) { next(err); }
});

router.post('/conversations/:conversationId/messages', validateBody(messageSchema), async (req, res, next) => {
  try {
    if (!/^[a-f\d]{24}$/i.test(req.params.conversationId)) throw new AppError(404, 'NOT_FOUND', 'Conversation not found.');
    const conversation = await Conversation.findOne({ _id: req.params.conversationId, userId: req.user.id });
    if (!conversation) throw new AppError(404, 'NOT_FOUND', 'Conversation not found.');
    const requestId = req.body.requestId || randomUUID();
    let userMessage = await ConversationMessage.findOne({ userId: req.user.id, requestId, role: 'user' });
    if (userMessage && (String(userMessage.conversationId) !== String(conversation._id) || userMessage.content !== req.body.content)) {
      throw new AppError(409, 'REQUEST_ID_CONFLICT', 'This request ID was already used for a different message.');
    }
    let createdThisCall = false;
    if (!userMessage) {
      try {
        userMessage = await ConversationMessage.create({ conversationId: conversation._id, userId: req.user.id, role: 'user', content: req.body.content, requestId, status: 'PENDING', processingStartedAt: new Date() });
        createdThisCall = true;
      } catch (err) {
        if (!isDuplicateKey(err)) throw err;
        userMessage = await ConversationMessage.findOne({ userId: req.user.id, requestId, role: 'user' });
        if (!userMessage || userMessage.content !== req.body.content || String(userMessage.conversationId) !== String(conversation._id)) {
          throw new AppError(409, 'REQUEST_ID_CONFLICT', 'This request ID was already used for a different message.');
        }
      }
    }

    let priorAnswer = await ConversationMessage.findOne({ userId: req.user.id, requestId, role: 'assistant' });
    if (priorAnswer) {
      if (userMessage.status !== 'COMPLETED' || userMessage.generatedAnswer) await clearGeneratedResult(userMessage);
      if (!conversation.updatedAt || new Date(conversation.updatedAt) < new Date(priorAnswer.createdAt)) {
        conversation.updatedAt = priorAnswer.createdAt;
        await conversation.save();
      }
      return res.json({ conversationId: String(conversation._id), message: asMessage(priorAnswer) });
    }
    if (userMessage.status === 'FAILED') {
      userMessage = await ConversationMessage.findOneAndUpdate(
        { _id: userMessage._id, status: 'FAILED', content: req.body.content },
        { $set: { status: 'PENDING', processingStartedAt: new Date() }, $unset: { errorCode: 1 } },
        { new: true }
      );
      if (!userMessage) throw new AppError(409, 'REQUEST_IN_PROGRESS', 'This message is already being processed.');
    } else if (!createdThisCall && userMessage.status === 'PENDING' && !userMessage.generatedAnswer) {
      throw new AppError(409, 'REQUEST_IN_PROGRESS', 'This message is already being processed.');
    }
    try {
      conversation.updatedAt = userMessage.createdAt;
      await conversation.save();
      let assistantContent = userMessage.generatedAnswer;
      let sources = userMessage.generatedSources;
      let aiMetadata = userMessage.generatedAiMetadata;
      if (!assistantContent) {
        try {
          const [history, personalContext] = await Promise.all([
            ConversationMessage.find({ conversationId: conversation._id, userId: req.user.id, _id: { $ne: userMessage._id }, $or: [{ status: 'COMPLETED' }, { status: { $exists: false } }] }).sort({ createdAt: -1 }).limit(20).lean(),
            getPersonalContext(req.user.id, req.body.context),
          ]);
          const conversationType = conversation.type ?? 'WELLNESS';
          if (env.AI_SERVICE_ENABLED) {
            const result = await askRag({
              requestId,
              userId: req.user.id,
              conversationId: String(conversation._id),
              conversationType,
              message: req.body.content,
              recentMessages: history.reverse().map(({ role, content }) => ({ role, content })),
              context: personalContext,
              options: { temperature: 0.2, maxTokens: 1024 },
            });
            assistantContent = result.answer;
            sources = result.sources;
            aiMetadata = {
              provider: result.provider,
              model: result.model,
              promptVersion: result.promptVersion,
              conversationType,
            };
          } else {
            const contents = history.reverse().map((message) => ({ role: message.role === 'assistant' ? 'model' : 'user', parts: [{ text: message.content }] }));
            contents.push({ role: 'user', parts: [{ text: `${req.body.content}\n\nAuthorized personal context: ${JSON.stringify(personalContext)}` }] });
            const systemInstruction = conversationType === 'STUDY_PLANNER'
              ? 'You are MindBridge, a practical academic coach. Ground advice in the student’s goals, deadlines, actual study history, and realistic available time. Encourage breaks and sustainable routines, do not infer ability or diagnose from mood, and do not guarantee results.'
              : 'You are MindBridge, a warm and non-judgmental wellbeing companion. Understand the student’s concern before offering coping exercises, respect their autonomy, and do not turn every conversation into productivity advice. Never diagnose. For immediate danger, encourage local emergency services and a trusted person.';
            assistantContent = await generateText(contents, { systemInstruction });
          }
        } catch (err) {
          userMessage.status = 'FAILED';
          userMessage.errorCode = err.code || 'AI_REQUEST_FAILED';
          await userMessage.save();
          throw err;
        }
        userMessage.generatedAnswer = assistantContent;
        userMessage.generatedSources = sources;
        userMessage.generatedAiMetadata = aiMetadata;
        await userMessage.save();
      }
      try {
        priorAnswer = await ConversationMessage.create({ conversationId: conversation._id, userId: req.user.id, role: 'assistant', content: assistantContent, requestId, status: 'COMPLETED', sources, aiMetadata });
      } catch (err) {
        if (!isDuplicateKey(err)) throw err;
        priorAnswer = await ConversationMessage.findOne({ userId: req.user.id, requestId, role: 'assistant' });
        if (!priorAnswer) throw err;
      }
      await clearGeneratedResult(userMessage);
      conversation.updatedAt = priorAnswer.createdAt;
      await conversation.save();
      return res.json({ conversationId: String(conversation._id), message: asMessage(priorAnswer) });
    } catch (err) {
      if (!userMessage.generatedAnswer && userMessage.status === 'PENDING') {
        userMessage.status = 'FAILED';
        userMessage.errorCode = err.code || 'MESSAGE_PERSISTENCE_FAILED';
        await userMessage.save();
      }
      throw err;
    }
  } catch (err) {
    if (!(err instanceof AppError)) return next(new AppError(503, 'MESSAGE_PERSISTENCE_FAILED', 'Message could not be saved. Retry with the same request ID.'));
    next(err);
  }
});

router.delete('/conversations/:conversationId', async (req, res, next) => {
  try {
    if (!/^[a-f\d]{24}$/i.test(req.params.conversationId)) throw new AppError(404, 'NOT_FOUND', 'Conversation not found.');
    const conversation = await Conversation.findOneAndDelete({ _id: req.params.conversationId, userId: req.user.id });
    if (!conversation) throw new AppError(404, 'NOT_FOUND', 'Conversation not found.');
    await ConversationMessage.deleteMany({ conversationId: conversation._id, userId: req.user.id });
    res.json({ success: true });
  } catch (err) { next(err); }
});

router.post('/study-plans/generate', validateBody(generatePlanSchema), async (req, res, next) => {
  try {
    const [personalContext, retrieval] = await Promise.all([
      buildStudyPlanContext(req.user.id, { includeJournalContext: req.body.includeJournalContext }),
      env.AI_SERVICE_ENABLED
        ? retrieveRag({
          requestId: randomUUID(),
          userId: req.user.id,
          query: [req.body.studentRequirements, ...req.body.existingSubjects.map(({ name }) => name)].join('\n').slice(0, 5000),
          conversationType: 'STUDY_PLANNER',
          limit: 5,
        })
        : Promise.resolve({ sources: [] }),
    ]);
    const today = new Date().toISOString().slice(0, 10);
    const generationContext = {
      today,
      studentRequirements: req.body.studentRequirements,
      studentProvidedSubjects: req.body.existingSubjects,
      availabilityContext: req.body.availabilityContext || 'Unavailable; do not assume a daily study-hour limit.',
      personalContext,
      educationalSources: retrieval.sources.map(({ documentId, title, page, snippet }) => ({
        documentId,
        title,
        page,
        excerpt: snippet,
      })),
      educationalSourcesStatus: !env.AI_SERVICE_ENABLED
        ? 'RAG service is disabled; no approved educational material was retrieved.'
        : retrieval.sources.length
          ? 'Approved educational material retrieved.'
          : 'No suitable approved educational material was retrieved.',
    };
    const systemInstruction = 'Create an evidence-based, realistic study plan. Return only JSON with title, summary, and sessions. The summary must briefly explain significant workload adjustments and, when a completed learning profile is supplied, how its self-reported preferences shaped the plan. Treat the profile as editable preferences, not verified or permanent traits. Use available data only; never invent deadlines, preferences, subject weaknesses, or context. Respect current commitments and stated availability, make recovery time possible, and adapt workload to actual completion history. Use comfortable focus duration, productive time, learning and revision methods, and motivation preferences when they fit availability. A single negative mood entry must not automatically reduce the plan. Use mood and stress only as non-clinical context. Do not guarantee academic results. Clearly distinguish educational source evidence from personal context. If context is unavailable, state that in the summary rather than guessing.';
    const prompt = `Return JSON with exactly this shape: {"title":"string","summary":"string","sessions":[{"temporaryId":"string","subjectId":"string or null","title":"string","description":"string","date":"YYYY-MM-DD","startTime":"HH:mm","endTime":"HH:mm","durationMinutes":60,"sessionType":"FOCUS|SHORT_BREAK|LONG_BREAK","priority":"LOW|MEDIUM|HIGH"}]}. Use only supplied subject IDs. Dates must not be earlier than today. Keep the sessions realistic for the provided availability and existing commitments. If a learning profile is present, use it only as a self-reported preference and mention its influence briefly in the summary. Context: ${JSON.stringify(generationContext)}`;
    const raw = await generateText([{ role: 'user', parts: [{ text: prompt }] }], { json: true, systemInstruction });
    let decoded;
    try { decoded = JSON.parse(raw); }
    catch { throw new AppError(502, 'BAD_GATEWAY', 'AI service returned an invalid study plan. Please try again.'); }
    const plan = generatedPlanSchema.parse(decoded);
    const allowedSubjectIds = new Set(req.body.existingSubjects.map((subject) => subject.id));
    if (plan.sessions.some((session) => session.subjectId != null && !allowedSubjectIds.has(session.subjectId))) {
      throw new AppError(502, 'BAD_GATEWAY', 'AI service returned a study plan with an unknown subject. Please try again.');
    }
    if (plan.sessions.some((session) => session.date < today)) {
      throw new AppError(502, 'BAD_GATEWAY', 'AI service returned a study plan with a past session date. Please try again.');
    }
    const sessions = plan.sessions.map((session) => ({
      ...session,
      temporaryId: randomUUID(),
      subjectId: session.subjectId ?? '',
      description: session.description ?? '',
    }));
    const savedPlan = await StudyPlan.create({
      userId: req.user.id,
      title: plan.title,
      summary: plan.summary,
      status: 'DRAFT',
      sessions,
      educationalSources: retrieval.sources,
    });
    res.json({
      planId: String(savedPlan._id),
      title: plan.title,
      summary: plan.summary,
      status: 'DRAFT',
      sessions,
    });
  } catch (err) {
    if (err instanceof ZodError) return next(new AppError(502, 'BAD_GATEWAY', 'AI service returned an invalid study plan. Please try again.'));
    next(err);
  }
});

export default router;
