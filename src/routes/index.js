import { Router } from 'express';
import { getDatabaseStatus } from '../config/database.js';
import { env } from '../config/env.js';
import aiRouter, { voiceRouter } from '../modules/ai/ai.routes.js';
import authRouter from '../modules/auth/auth.routes.js';
import moodRouter from '../modules/wellness/wellness.routes.js';
import plannerRouter from '../modules/planner/planner.routes.js';
import syncRouter from '../modules/sync/sync.routes.js';
import supportResourcesRouter from '../modules/supportResources/supportResources.routes.js';
import { learningAssessmentRouter, learningProfileRouter } from '../modules/learningProfile/learning-profile.routes.js';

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

router.get('/health/ready', async (_req, res) => {
  const database = getDatabaseStatus();
  const dbHealthy = database === 'connected';
  let aiHealthy = true;

  if (env.AI_SERVICE_ENABLED && env.AI_SERVICE_URL) {
    try {
      const response = await fetch(`${env.AI_SERVICE_URL.replace(/\/$/, '')}/health/ready`, {
        headers: env.AI_SERVICE_API_KEY ? { 'x-service-api-key': env.AI_SERVICE_API_KEY } : {},
        signal: AbortSignal.timeout(3000),
      });
      aiHealthy = response.ok;
    } catch {
      aiHealthy = false;
    }
  }

  const isReady = dbHealthy && aiHealthy;
  res.status(isReady ? 200 : 503).json({
    status: isReady ? 'ok' : 'degraded',
    database,
    aiService: aiHealthy ? 'healthy' : 'unhealthy',
    environment: env.NODE_ENV,
    timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
  });
});

router.use('/auth', authRouter);
router.use('/sync', syncRouter);
router.use('/ai', aiRouter);
router.use('/voice', voiceRouter);
router.use('/mood', moodRouter);
router.use('/assessments', moodRouter.assessmentRouter);
router.use('/learning-assessment', learningAssessmentRouter);
router.use('/learning-profile', learningProfileRouter);
router.use('/journal', moodRouter.journalRouter);
router.use('/planner', plannerRouter);
router.use('/support-resources', supportResourcesRouter);

export default router;
