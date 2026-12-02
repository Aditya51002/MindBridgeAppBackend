import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../../config/env.js';
import { validateBody } from '../../middleware/validate.middleware.js';
import { formatErrorResponse } from '../../utils/AppError.js';
import { confirmResetPassword, login, logout, refresh, register, resetPassword } from './auth.controller.js';
import {
  confirmPasswordResetSchema,
  loginSchema,
  logoutSchema,
  refreshTokenSchema,
  registerSchema,
  resetPasswordSchema,
} from './auth.validation.js';

const router = Router();

const authRateLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_AUTH_MAX,
  keyGenerator: (req) => req.user?.id ?? req.ip,
  validate: false,
  skip: () => env.NODE_ENV === 'test',
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json(
      formatErrorResponse(429, 'TOO_MANY_REQUESTS', 'Too many authentication attempts, please try again later.')
    );
  },
});

router.post('/register', authRateLimiter, validateBody(registerSchema), register);
router.post('/login', authRateLimiter, validateBody(loginSchema), login);
router.post('/refresh', authRateLimiter, validateBody(refreshTokenSchema), refresh);
router.post('/logout', authRateLimiter, validateBody(logoutSchema), logout);
router.post('/reset-password', authRateLimiter, validateBody(resetPasswordSchema), resetPassword);
router.post(
  '/reset-password/confirm',
  authRateLimiter,
  validateBody(confirmPasswordResetSchema),
  confirmResetPassword
);

export default router;
