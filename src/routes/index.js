import { Router } from 'express';
import { getDatabaseStatus } from '../config/database.js';
import { env } from '../config/env.js';
import authRouter from '../modules/auth/auth.routes.js';

const router = Router();

router.get('/health', (_req, res) => {
  const database = getDatabaseStatus();
  const isHealthy = database === 'connected';

  res.status(isHealthy ? 200 : 503).json({
    status: isHealthy ? 'ok' : 'degraded',
    database,
    environment: env.NODE_ENV,
    timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
  });
});

router.use('/auth', authRouter);
// Phase 3 & 4: router.use('/ai', aiRouter);

export default router;
