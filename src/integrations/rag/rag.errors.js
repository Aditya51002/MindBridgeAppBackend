import { AppError } from '../../utils/AppError.js';

export function ragError(status) {
  if (status === 401 || status === 403) return new AppError(502, 'AI_SERVICE_AUTH_FAILED', 'AI service authentication failed.');
  if (status === 422 || status === 400) return new AppError(502, 'AI_SERVICE_INVALID_RESPONSE', 'AI service rejected the request.');
  if (status === 429) return new AppError(503, 'AI_SERVICE_RATE_LIMITED', 'AI service is busy. Please try again later.');
  return new AppError(503, 'AI_SERVICE_UNAVAILABLE', 'AI service is unavailable. Please try again later.');
}
