import express from 'express';
import cors from 'cors';
import { env } from './config/env.js';
import { createApiRouter } from './routes/index.js';
import { errorHandler } from './middleware/error.middleware.js';

export function createApp(deps = {}) {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    cors({
      origin: env.FRONTEND_URL.split(',')
        .map((origin) => origin.trim().replace(/\/+$/, ''))
        .filter(Boolean),
      credentials: true,
    })
  );
  app.use(express.json({ limit: '100kb' }));

  app.use('/api', createApiRouter(deps));

  app.use((_req, res) => {
    res.status(404).json({ error: 'Route not found' });
  });

  app.use(errorHandler);

  return app;
}
