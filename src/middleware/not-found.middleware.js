import { AppError } from '../utils/AppError.js';

export function notFoundMiddleware(req, _res, next) {
  next(new AppError(404, 'NOT_FOUND', `Route ${req.method} ${req.originalUrl} not found.`));
}
