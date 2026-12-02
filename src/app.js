import compression from 'compression';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorMiddleware } from './middleware/error.middleware.js';
import { notFoundMiddleware } from './middleware/not-found.middleware.js';
import { requestLogger } from './middleware/request-logger.middleware.js';
import apiRouter from './routes/index.js';
import internalRouter from './modules/internal/internal.routes.js';
import { formatErrorResponse } from './utils/AppError.js';

export function createApp() {
  const app = express();
  const allowedOrigins = env.FRONTEND_URL.split(',').map((o) => o.trim()).filter(Boolean);

  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
    })
  );
  app.use(
    compression({
      filter: (req, res) => {
        if (req.headers['accept'] === 'text/event-stream' || res.getHeader('Content-Type') === 'text/event-stream') {
          return false;
        }
        return compression.filter(req, res);
      },
    })
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: true, limit: '100kb' }));
  app.use(requestLogger);

  app.get('/', (_req, res) => {
    res.status(200).json({
      status: 'success',
      message: 'MindBridge Backend is running',
      version: '1.0.0',
    });
  });
  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'healthy', timestamp: new Date().toISOString() });
  });

  app.use('/api/v1/internal', internalRouter);

  app.use(
    '/api',
    rateLimit({
      windowMs: env.RATE_LIMIT_WINDOW_MS,
      max: env.RATE_LIMIT_DEFAULT_MAX,
      keyGenerator: (req) => req.user?.id ?? req.ip,
      validate: false,
      skip: () => env.NODE_ENV === 'test',
      standardHeaders: true,
      legacyHeaders: false,
      handler: (_req, res) => {
        res.status(429).json(
          formatErrorResponse(429, 'TOO_MANY_REQUESTS', 'Too many requests, please try again later.')
        );
      },
    })
  );

  app.use('/api/v1', apiRouter);
  app.use(notFoundMiddleware);
  app.use(errorMiddleware);

  return app;
}

const app = createApp();
export default app;
