import { randomUUID } from 'node:crypto';
import { env } from '../../config/env.js';
import { Conversation, ConversationMessage } from '../../models/ai.model.js';
import { Assessment, MoodCheckIn } from '../../models/wellness.model.js';
import { StudyPlan, StudyTask } from '../../models/planner.model.js';
import { AppError } from '../../utils/AppError.js';
import { toDto } from '../../utils/dto.js';
import {
  askRag,
  generateStudyPlan,
  getInsights,
  retrieveRag,
  summarize,
  voiceSession,
} from '../../integrations/rag/rag.client.js';
import { generatedSessionSchema } from '../planner/planner.schemas.js';
import { contextCache, getPersonalContext } from './ai.context.service.js';
import { buildStudyPlanContext } from './study-plan-context.service.js';
import { fetchSummarySourceData } from './summary.service.js';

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

export function asMessageDto(message) {
  return toDto(message, ['conversationId', 'userId', 'role', 'content', 'createdAt', 'sources', 'aiMetadata']);
}

export async function createConversationService(userId, body) {
  const conversation = await Conversation.create({
    userId,
    title: body.title ?? (body.type === 'STUDY_PLANNER' ? 'Study Plan Session' : 'Wellness Chat'),
    type: body.type,
  });
  return toDto(conversation, ['userId', 'title', 'type', 'createdAt', 'updatedAt']);
}

export async function getConversationsService(userId, type, beforeDate, limit, hasPaging) {
  const filter = { userId };
  if (type === 'WELLNESS') filter.$or = [{ type }, { type: { $exists: false } }];
  else if (type) filter.type = type;

  if (beforeDate) filter.updatedAt = { $lt: beforeDate };

  const query = Conversation.find(filter).sort({ updatedAt: -1 }).lean();
  if (hasPaging) query.limit(limit);

  const conversations = await query;
  return conversations.map(({ _id, userId: uId, title, type: conversationType, createdAt, updatedAt }) => ({
    id: String(_id),
    userId: String(uId),
    title: title ?? (conversationType === 'STUDY_PLANNER' ? 'Study Plan Session' : 'Wellness Chat'),
    type: conversationType ?? 'WELLNESS',
    createdAt,
    updatedAt,
  }));
}

export async function getMessagesService(userId, conversationId, beforeDate, limit, hasPaging) {
  if (!/^[a-f\d]{24}$/i.test(conversationId)) throw new AppError(404, 'NOT_FOUND', 'Conversation not found.');
  const convQuery = Conversation.findOne({ _id: conversationId, userId });
  const conversation = typeof convQuery?.lean === 'function' ? await convQuery.lean() : await convQuery;
  if (!conversation) throw new AppError(404, 'NOT_FOUND', 'Conversation not found.');

  const filter = { conversationId: conversation._id, userId };
  if (beforeDate) filter.createdAt = { $lt: beforeDate };

  const query = ConversationMessage.find(filter).sort({ createdAt: 1 }).lean();
  if (hasPaging) query.limit(limit);

  const messages = await query;
  return messages.map(asMessageDto);
}

export async function processChatMessageService(userId, conversationId, body) {
  if (!/^[a-f\d]{24}$/i.test(conversationId)) throw new AppError(404, 'NOT_FOUND', 'Conversation not found.');
  const convQuery = Conversation.findOne({ _id: conversationId, userId });
  const conversation = typeof convQuery?.lean === 'function' ? await convQuery.lean() : await convQuery;
  if (!conversation) throw new AppError(404, 'NOT_FOUND', 'Conversation not found.');

  const requestId = body.requestId || randomUUID();

  const userMessageDoc = await ConversationMessage.findOne({ userId, requestId, role: 'user' });
  const priorAnswerDoc = await ConversationMessage.findOne({ userId, requestId, role: 'assistant' });

  if (userMessageDoc && (String(userMessageDoc.conversationId) !== String(conversation._id) || userMessageDoc.content !== body.content)) {
    throw new AppError(409, 'REQUEST_ID_CONFLICT', 'This request ID was already used for a different message.');
  }

  let createdThisCall = false;
  let userMessage;

  if (!userMessageDoc) {
    try {
      userMessage = await ConversationMessage.create({
        conversationId: conversation._id,
        userId,
        role: 'user',
        content: body.content,
        requestId,
        status: 'PENDING',
        processingStartedAt: new Date(),
      });
      createdThisCall = true;
    } catch (err) {
      if (!isDuplicateKey(err)) throw err;
      userMessage = await ConversationMessage.findOne({ userId, requestId, role: 'user' });
      if (!userMessage || userMessage.content !== body.content || String(userMessage.conversationId) !== String(conversation._id)) {
        throw new AppError(409, 'REQUEST_ID_CONFLICT', 'This request ID was already used for a different message.');
      }
    }
  } else {
    userMessage = await ConversationMessage.findOne({ _id: userMessageDoc._id });
  }

  if (priorAnswerDoc) {
    if (userMessage.status !== 'COMPLETED' || userMessage.generatedAnswer) await clearGeneratedResult(userMessage);
    if (typeof Conversation.updateOne === 'function') {
      await Conversation.updateOne(
        { _id: conversation._id, userId },
        { $set: { updatedAt: priorAnswerDoc.createdAt } }
      );
    } else if (conversation.save) {
      conversation.updatedAt = priorAnswerDoc.createdAt;
      await conversation.save();
    }
    return { conversationId: String(conversation._id), message: asMessageDto(priorAnswerDoc) };
  }

  if (userMessage.status === 'FAILED') {
    userMessage = await ConversationMessage.findOneAndUpdate(
      { _id: userMessage._id, status: 'FAILED', content: body.content },
      { $set: { status: 'PENDING', processingStartedAt: new Date() }, $unset: { errorCode: 1 } },
      { new: true }
    );
    if (!userMessage) throw new AppError(409, 'REQUEST_IN_PROGRESS', 'This message is already being processed.');
  } else if (!createdThisCall && userMessage.status === 'PENDING' && !userMessage.generatedAnswer) {
    throw new AppError(409, 'REQUEST_IN_PROGRESS', 'This message is already being processed.');
  }

  try {
    let assistantContent = userMessage.generatedAnswer;
    let sources = userMessage.generatedSources;
    let aiMetadata = userMessage.generatedAiMetadata;

    if (!assistantContent) {
      try {
        const [history, personalContext] = await Promise.all([
          ConversationMessage.find({
            conversationId: conversation._id,
            userId,
            _id: { $ne: userMessage._id },
            $or: [{ status: 'COMPLETED' }, { status: { $exists: false } }],
          }).sort({ createdAt: -1 }).limit(20).lean(),
          getPersonalContext(userId, body.context),
        ]);
        const conversationType = conversation.type ?? 'WELLNESS';
        const result = await askRag({
          requestId,
          userId,
          conversationId: String(conversation._id),
          conversationType,
          message: body.content,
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
          ...(result.safety?.level === 'CRISIS' ? { safety: 'CRISIS' } : {}),
        };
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

    let priorAnswer;
    try {
      priorAnswer = await ConversationMessage.create({
        conversationId: conversation._id,
        userId,
        role: 'assistant',
        content: assistantContent,
        requestId,
        status: 'COMPLETED',
        sources,
        aiMetadata,
      });
    } catch (err) {
      if (!isDuplicateKey(err)) throw err;
      priorAnswer = await ConversationMessage.findOne({ userId, requestId, role: 'assistant' });
      if (!priorAnswer) throw err;
    }

    await clearGeneratedResult(userMessage);

    if (typeof Conversation.updateOne === 'function') {
      await Conversation.updateOne(
        { _id: conversation._id, userId },
        { $set: { updatedAt: priorAnswer.createdAt } }
      );
    } else if (conversation.save) {
      conversation.updatedAt = priorAnswer.createdAt;
      await conversation.save();
    }

    return { conversationId: String(conversation._id), message: asMessageDto(priorAnswer) };
  } catch (err) {
    if (!userMessage.generatedAnswer && userMessage.status === 'PENDING') {
      userMessage.status = 'FAILED';
      userMessage.errorCode = err.code || 'MESSAGE_PERSISTENCE_FAILED';
      await userMessage.save();
    }
    throw err;
  }
}

export async function deleteConversationService(userId, conversationId) {
  if (!/^[a-f\d]{24}$/i.test(conversationId)) throw new AppError(404, 'NOT_FOUND', 'Conversation not found.');
  const convQuery = Conversation.findOne({ _id: conversationId, userId });
  const conversation = typeof convQuery?.lean === 'function' ? await convQuery.lean() : await convQuery;
  if (!conversation) throw new AppError(404, 'NOT_FOUND', 'Conversation not found.');

  await ConversationMessage.deleteMany({ conversationId: conversation._id, userId });
  await Conversation.deleteOne({ _id: conversation._id, userId });
  return { success: true };
}

export async function generateStudyPlanService(userId, body) {
  const [personalContext, retrieval] = await Promise.all([
    buildStudyPlanContext(userId, { includeJournalContext: body.includeJournalContext }),
    retrieveRag({
      requestId: randomUUID(),
      userId,
      query: [body.studentRequirements, ...body.existingSubjects.map(({ name }) => name)].join('\n').slice(0, 5000),
      conversationType: 'STUDY_PLANNER',
      limit: 5,
    }),
  ]);

  const timeZone = body.timezone || env.DEFAULT_TIMEZONE;
  let today;
  try {
    today = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  } catch {
    today = new Intl.DateTimeFormat('en-CA', { timeZone: env.DEFAULT_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  }

  const payload = {
    studentRequirements: body.studentRequirements,
    existingSubjects: body.existingSubjects,
    availabilityContext: body.availabilityContext || 'Unavailable',
    personalContext,
    educationalSources: retrieval.sources,
  };

  let plan;
  try {
    const result = await generateStudyPlan({
      requestId: randomUUID(),
      userId,
      ...payload,
    });
    plan = result;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(502, 'BAD_GATEWAY', 'AI service returned an invalid study plan. Please try again.');
  }

  const allowedSubjectIds = new Set(body.existingSubjects.map((subject) => subject.id));
  if (plan.sessions.some((session) => session.subjectId != null && session.subjectId !== '' && !allowedSubjectIds.has(session.subjectId))) {
    throw new AppError(502, 'BAD_GATEWAY', 'AI service returned a study plan with an unknown subject. Please try again.');
  }
  if (plan.sessions.some((session) => session.date < today)) {
    throw new AppError(502, 'BAD_GATEWAY', 'AI service returned a study plan with a past session date. Please try again.');
  }

  const sessions = plan.sessions.map((session) => ({
    ...session,
    temporaryId: session.temporaryId || randomUUID(),
    subjectId: session.subjectId ?? '',
    description: session.description ?? '',
  }));

  const savedPlan = await StudyPlan.create({
    userId,
    title: plan.title,
    summary: plan.summary,
    status: 'DRAFT',
    sessions,
    educationalSources: retrieval.sources,
  });

  return {
    planId: String(savedPlan._id),
    title: plan.title,
    summary: plan.summary,
    status: 'DRAFT',
    sessions,
  };
}
