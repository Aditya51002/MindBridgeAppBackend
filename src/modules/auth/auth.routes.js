import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { validateBody } from '../../middleware/validate.middleware.js';
import { formatErrorResponse } from '../../utils/AppError.js';
import { confirmResetPassword, login, register, resetPassword } from './auth.controller.js';
import {
  confirmPasswordResetSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
} from './auth.validation.js';

const router = Router();

const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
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
router.post('/reset-password', authRateLimiter, validateBody(resetPasswordSchema), resetPassword);
router.post(
  '/reset-password/confirm',
  authRateLimiter,
  validateBody(confirmPasswordResetSchema),
  confirmResetPassword
);

export default router;
