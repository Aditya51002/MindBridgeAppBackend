import { AppError } from '../utils/AppError.js';
import { verifyAccessToken } from '../utils/jwt.js';

export function authMiddleware(req, _res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return next(new AppError(401, 'UNAUTHORIZED', 'Missing or malformed authorization header.'));
  }

  const token = header.slice(7).trim();
  if (!token) {
    return next(new AppError(401, 'UNAUTHORIZED', 'Missing authentication token.'));
  }

  try {
    const payload = verifyAccessToken(token);
    req.user = { id: String(payload.sub) };
    return next();
  } catch (err) {
    return next(err);
  }
}
