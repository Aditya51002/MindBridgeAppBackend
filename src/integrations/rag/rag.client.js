import { env } from '../../config/env.js';
import { ragError } from './rag.errors.js';
import {
  insightsResponseSchema,
  ragRequestSchema,
  ragResponseSchema,
  ragRetrievalRequestSchema,
  ragRetrievalResponseSchema,
  reflectionResponseSchema,
  studyPlanResponseSchema,
  summarizeResponseSchema,
  voiceSessionResponseSchema,
} from './rag.schemas.js';

class CircuitBreaker {
  constructor() {
    this.failures = 0;
    this.openUntil = 0;
    this.enabledInTest = false;
  }

  check() {
    if (env.NODE_ENV === 'test' && !this.enabledInTest) return;
    if (this.openUntil && Date.now() < this.openUntil) {
      const err = ragError(503);
      err.code = 'AI_SERVICE_UNAVAILABLE';
      err.status = 503;
      throw err;
    }
  }

  recordSuccess() {
    this.failures = 0;
    this.openUntil = 0;
  }

  recordFailure() {
    if (env.NODE_ENV === 'test' && !this.enabledInTest) return;
    this.failures += 1;
    if (this.failures >= env.AI_BREAKER_FAILURES) {
      this.openUntil = Date.now() + env.AI_BREAKER_COOLDOWN_MS;
    }
  }

  reset() {
    this.failures = 0;
    this.openUntil = 0;
  }
}

export const circuitBreaker = new CircuitBreaker();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function postRag(path, request, responseSchema, { signal } = {}) {
  const timeout = AbortSignal.timeout(env.AI_SERVICE_TIMEOUT_MS);
  const combinedSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let response;
  try {
    response = await fetch(`${env.AI_SERVICE_URL.replace(/\/$/, '')}/${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-service-api-key': env.AI_SERVICE_API_KEY,
        'x-request-id': request.requestId || 'req-' + Date.now(),
      },
      body: JSON.stringify(request),
      signal: combinedSignal,
    });
  } catch (error) {
    if (error.name === 'TimeoutError' || error.name === 'AbortError') {
      const timeoutError = ragError(408);
      timeoutError.code = 'AI_SERVICE_TIMEOUT';
      timeoutError.status = 504;
      throw timeoutError;
    }
    throw ragError(503);
  }
  if (!response.ok) throw ragError(response.status);
  let body;
  try { body = await response.json(); } catch { throw ragError(502); }
  const parsed = responseSchema.safeParse(body);
  if (!parsed.success || (request.requestId && parsed.data.requestId && parsed.data.requestId !== request.requestId)
    || (request.conversationType && parsed.data.conversationType && parsed.data.conversationType !== request.conversationType)) {
    throw ragError(502);
  }
  return parsed.data;
}

export async function postRagWithRetry(path, request, responseSchema, options = {}) {
  circuitBreaker.check();
  let attempt = 0;
  const maxRetries = options.retry === false ? 0 : (env.NODE_ENV === 'test' ? 0 : env.AI_RETRY_MAX);

  while (true) {
    try {
      const result = await postRag(path, request, responseSchema, options);
      circuitBreaker.recordSuccess();
      return result;
    } catch (error) {
      const status = error.status || error.statusCode;
      const isRetryable = [502, 503, 504, 408].includes(status)
        || error.code === 'AI_SERVICE_TIMEOUT' || error.name === 'FetchError';

      if (!isRetryable || attempt >= maxRetries) {
        circuitBreaker.recordFailure();
        throw error;
      }

      attempt += 1;
      const baseMs = env.AI_RETRY_BASE_MS;
      const delay = Math.floor(baseMs * Math.pow(2, attempt - 1) + Math.random() * 50);
      await sleep(delay);
    }
  }
}

export function askRag(payload, options = {}) {
  const request = ragRequestSchema.parse(payload);
  return postRagWithRetry('ask', request, ragResponseSchema, options);
}

export function retrieveRag(payload, options = {}) {
  const request = ragRetrievalRequestSchema.parse(payload);
  return postRagWithRetry('retrieve', request, ragRetrievalResponseSchema, options);
}

export function generateStudyPlan(payload, options = {}) {
  return postRagWithRetry('v1/study_plan', payload, studyPlanResponseSchema, options);
}

export function getInsights(payload, options = {}) {
  return postRagWithRetry('v1/insights', payload, insightsResponseSchema, options);
}

export function reflectJournal(payload, options = {}) {
  return postRagWithRetry('v1/journal_reflection', payload, reflectionResponseSchema, options);
}

export function summarize(payload, options = {}) {
  return postRagWithRetry('v1/summarize', payload, summarizeResponseSchema, options);
}

export function voiceSession(payload, options = {}) {
  return postRagWithRetry('voice/session', payload, voiceSessionResponseSchema, options);
}

export function safetyCheck(payload, options = {}) {
  return postRagWithRetry('v1/safety', payload, ragResponseSchema, options);
}
