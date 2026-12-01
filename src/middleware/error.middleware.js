import { ZodError } from 'zod';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { AppError, formatErrorResponse } from '../utils/AppError.js';

export function errorMiddleware(err, req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.status).json(formatErrorResponse(err.status, err.code, err.message));
  }

  if (err instanceof ZodError) {
    const message = err.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');
    return res.status(400).json(formatErrorResponse(400, 'BAD_REQUEST', message));
  }

  if (err?.code === 11000) {
    return res.status(400).json(formatErrorResponse(400, 'BAD_REQUEST', 'Resource already exists.'));
  }

  if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    return res.status(400).json(formatErrorResponse(400, 'BAD_REQUEST', 'Malformed JSON request body.'));
  }

  if (err?.status === 429) {
    return res.status(429).json(formatErrorResponse(429, 'TOO_MANY_REQUESTS', err.message || 'Too many requests.'));
  }

  logger.error({ err, method: req.method, path: req.originalUrl }, 'Unhandled error');

  const message =
    env.NODE_ENV === 'production' ? 'Internal server error.' : err?.message || 'Internal server error.';

  return res.status(500).json(formatErrorResponse(500, 'INTERNAL_SERVER_ERROR', message));
}
