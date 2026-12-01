import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { ZodError, z } from 'zod';
import { env } from '../../config/env.js';
import { authMiddleware } from '../../middleware/auth.middleware.js';
import { validateBody } from '../../middleware/validate.middleware.js';
import { Conversation, ConversationMessage } from '../../models/ai.model.js';
import { Assessment, MoodCheckIn } from '../../models/wellness.model.js';
import { StudyTask } from '../../models/planner.model.js';
import { AppError } from '../../utils/AppError.js';

const router = Router();
const conversationSchema = z.object({ title: z.string().trim().min(1).max(200) });
const messageSchema = z.object({
  content: z.string().trim().min(1).max(10000),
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

async function getPersonalContext(userId, context) {
  const sections = [];
  if (context.includeMoodSummary) {
    const records = await MoodCheckIn.find({ userId, isDeleted: { $ne: true } }).sort({ localDate: -1 }).limit(7).lean();
    sections.push(`Recent mood check-ins: ${JSON.stringify(records.map(({ localDate, mood, intensity, note }) => ({ localDate, mood, intensity, note })))}`);
  }
  if (context.includeAssessmentSummary) {
    const records = await Assessment.find({ userId }).sort({ completedAt: -1 }).limit(3).lean();
    sections.push(`Recent assessments: ${JSON.stringify(records.map(({ totalScore, resultCategory, assessmentVersion, completedAt }) => ({ totalScore, resultCategory, assessmentVersion, completedAt })))}`);
  }
  if (context.includeStudySummary) {
    const records = await StudyTask.find({ userId, isDeleted: { $ne: true } }).sort({ scheduledDate: 1 }).limit(20).lean();
    sections.push(`Study tasks: ${JSON.stringify(records.map(({ title, scheduledDate, status, priority }) => ({ title, scheduledDate, status, priority })))}`);
  }
  return sections.length ? `\n\nStudent context (use sensitively and only when relevant):\n${sections.join('\n')}` : '';
}

function asMessage(message) {
  return {
    id: String(message._id),
    conversationId: String(message.conversationId),
    userId: String(message.userId),
    role: message.role,
    content: message.content,
    createdAt: message.createdAt,
  };
}

router.use(authMiddleware);
router.post('/conversations', validateBody(conversationSchema), async (req, res, next) => {
  try {
    const conversation = await Conversation.create({ userId: req.user.id, title: req.body.title });
    res.status(201).json({
      id: String(conversation._id),
      userId: String(conversation.userId),
      title: conversation.title,
      createdAt: conversation.createdAt,
      updatedAt: conversation.updatedAt,
    });
  } catch (err) { next(err); }
});

router.get('/conversations', async (req, res, next) => {
  try {
    const conversations = await Conversation.find({ userId: req.user.id }).sort({ updatedAt: -1 }).lean();
    res.json(conversations.map(({ _id, userId, title, createdAt, updatedAt }) => ({ id: String(_id), userId: String(userId), title, createdAt, updatedAt })));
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
    const [history, personalContext] = await Promise.all([
      ConversationMessage.find({ conversationId: conversation._id, userId: req.user.id }).sort({ createdAt: -1 }).limit(20).lean(),
      getPersonalContext(req.user.id, req.body.context),
    ]);
    const contents = history.reverse().map((message) => ({
      role: message.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: message.content }],
    }));
    contents.push({ role: 'user', parts: [{ text: `${req.body.content}${personalContext}` }] });
    const assistantContent = await generateText(contents, {
      systemInstruction: 'You are MindBridge, a supportive study and wellbeing companion for students. Be warm, practical, non-judgmental, and concise. Do not diagnose. For immediate danger, encourage contacting local emergency services or a trusted person.',
    });
    await ConversationMessage.create({ conversationId: conversation._id, userId: req.user.id, role: 'user', content: req.body.content });
    const assistantMessage = await ConversationMessage.create({ conversationId: conversation._id, userId: req.user.id, role: 'assistant', content: assistantContent });
    conversation.updatedAt = assistantMessage.createdAt;
    await conversation.save();
    res.json({ conversationId: String(conversation._id), message: asMessage(assistantMessage) });
  } catch (err) { next(err); }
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
