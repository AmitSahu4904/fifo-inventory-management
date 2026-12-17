import { HttpError } from '../utils/httpError.js';

/**
 * Lightweight, timer-free fixed-window rate limiter with lazy expired-entry pruning.
 */
export function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  maxRequests = 20,
  message = 'Too many requests, please try again later',
} = {}) {
  const buckets = new Map();

  return function rateLimitMiddleware(req, _res, next) {
    const now = Date.now();

    if (buckets.size > 1000) {
      for (const [key, entry] of buckets.entries()) {
        if (entry.resetAt <= now) {
          buckets.delete(key);
        }
      }
    }

    const key = req.ip || 'unknown';
    const current = buckets.get(key);

    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    if (current.count >= maxRequests) {
      return next(new HttpError(429, message));
    }

    current.count += 1;
    return next();
  };
}
