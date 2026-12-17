import { Router } from 'express';
import { createHealthController } from '../controllers/health.controller.js';
import { postLogin } from '../controllers/auth.controller.js';
import { getSummary } from '../controllers/dashboard.controller.js';
import { getProducts, getProductStock } from '../controllers/product.controller.js';
import {
  getEventStatuses,
  getFailedEvents,
  getTransactions,
} from '../controllers/transaction.controller.js';
import { createSimulatorController } from '../controllers/simulator.controller.js';
import { createEventsController } from '../controllers/events.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { createRateLimiter } from '../middleware/rateLimit.middleware.js';

export function createApiRouter(deps = {}) {
  const router = Router();
  const getHealth = createHealthController(deps);
  const postRunSimulator = createSimulatorController(deps);
  const postPublishEvent = createEventsController(deps);
  const loginLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    maxRequests: 20,
    message: 'Too many login attempts, please try again later',
  });
  const simulatorLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 20,
    message: 'Too many simulation requests, please wait a moment',
  });

  router.get('/health', getHealth);
  router.post('/auth/login', loginLimiter, postLogin);

  router.get('/dashboard/summary', requireAuth, getSummary);
  router.get('/products', requireAuth, getProducts);
  router.get('/products/:id/stock', requireAuth, getProductStock);
  router.get('/transactions', requireAuth, getTransactions);
  router.get('/events/failed', requireAuth, getFailedEvents);
  router.get('/events/status', requireAuth, getEventStatuses);
  router.post('/events/publish', requireAuth, simulatorLimiter, postPublishEvent);
  router.post('/simulator/run', requireAuth, simulatorLimiter, postRunSimulator);

  return router;
}
