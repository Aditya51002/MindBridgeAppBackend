import { env } from '../../config/env.js';
import { ragError } from './rag.errors.js';
import {
  ragRequestSchema,
  ragResponseSchema,
  ragRetrievalRequestSchema,
  ragRetrievalResponseSchema,
} from './rag.schemas.js';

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
        'x-request-id': request.requestId,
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
  if (!parsed.success || parsed.data.requestId !== request.requestId
    || parsed.data.conversationType !== request.conversationType) throw ragError(502);
  return parsed.data;
}

export function askRag(payload, options = {}) {
  const request = ragRequestSchema.parse(payload);
  return postRag('ask', request, ragResponseSchema, options);
}

export function retrieveRag(payload, options = {}) {
  const request = ragRetrievalRequestSchema.parse(payload);
  return postRag('retrieve', request, ragRetrievalResponseSchema, options);
}
