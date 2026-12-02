import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { ZodError, z } from 'zod';
import { env } from '../../config/env.js';
import { authMiddleware } from '../../middleware/auth.middleware.js';
import { validateBody } from '../../middleware/validate.middleware.js';
import { Conversation, ConversationMessage } from '../../models/ai.model.js';
import { AppError } from '../../utils/AppError.js';
import { askRag } from '../../integrations/rag/rag.client.js';
import { getPersonalContext } from './ai.context.service.js';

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
    });
  } catch {
    throw new AppError(502, 'BAD_GATEWAY', 'AI service is unavailable. Please try again later.');
  }
  if (!response.ok) {
    throw new AppError(502, 'BAD_GATEWAY', 'AI service could not complete the request. Please try again later.');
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
      title: req.body.title ?? null,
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
      title: title ?? null,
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
          if (env.AI_SERVICE_ENABLED) {
            const result = await askRag({
              requestId,
              userId: req.user.id,
              conversationId: String(conversation._id),
              message: req.body.content,
              recentMessages: history.reverse().map(({ role, content }) => ({ role, content })),
              context: personalContext,
              options: { temperature: 0.2, maxTokens: 1024 },
            });
            assistantContent = result.answer;
            sources = result.sources;
            aiMetadata = { provider: result.provider, model: result.model, promptVersion: result.promptVersion };
          } else {
            const contents = history.reverse().map((message) => ({ role: message.role === 'assistant' ? 'model' : 'user', parts: [{ text: message.content }] }));
            contents.push({ role: 'user', parts: [{ text: `${req.body.content}${Object.values(personalContext).join('\n')}` }] });
            assistantContent = await generateText(contents, { systemInstruction: 'You are MindBridge, a supportive study and wellbeing companion for students. Be warm, practical, non-judgmental, and concise. Do not diagnose. For immediate danger, encourage contacting local emergency services or a trusted person.' });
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
    const prompt = `Create a realistic study plan for a student. Return JSON with exactly this shape: {"title":"string","summary":"string","sessions":[{"temporaryId":"string","subjectId":"string or null","title":"string","description":"string","date":"YYYY-MM-DD","startTime":"HH:mm","endTime":"HH:mm","durationMinutes":60,"sessionType":"FOCUS|SHORT_BREAK|LONG_BREAK","priority":"LOW|MEDIUM|HIGH"}]}. Use only the supplied subjects when assigning subjectId. Do not invent dates earlier than today.\nStudent requirements: ${req.body.studentRequirements}\nExisting subjects: ${JSON.stringify(req.body.existingSubjects)}\nAvailability: ${req.body.availabilityContext}`;
    const raw = await generateText([{ role: 'user', parts: [{ text: prompt }] }], { json: true });
    let decoded;
    try { decoded = JSON.parse(raw); }
    catch { throw new AppError(502, 'BAD_GATEWAY', 'AI service returned an invalid study plan. Please try again.'); }
    const plan = generatedPlanSchema.parse(decoded);
    const allowedSubjectIds = new Set(req.body.existingSubjects.map((subject) => subject.id));
    if (plan.sessions.some((session) => session.subjectId != null && !allowedSubjectIds.has(session.subjectId))) {
      throw new AppError(502, 'BAD_GATEWAY', 'AI service returned a study plan with an unknown subject. Please try again.');
    }
    res.json({
      planId: randomUUID(),
      title: plan.title,
      summary: plan.summary,
      status: 'DRAFT',
      sessions: plan.sessions.map((session) => ({ ...session, temporaryId: randomUUID() })),
    });
  } catch (err) {
    if (err instanceof ZodError) return next(new AppError(502, 'BAD_GATEWAY', 'AI service returned an invalid study plan. Please try again.'));
    next(err);
  }
});

export default router;
