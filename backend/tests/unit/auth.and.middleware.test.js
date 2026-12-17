import { describe, it, expect } from 'vitest';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { env } from '../../src/config/env.js';
import { verifyAuthToken } from '../../src/services/auth.service.js';
import { createRateLimiter } from '../../src/middleware/rateLimit.middleware.js';
import { createApp } from '../../src/app.js';

describe('auth & middleware edge cases', () => {
  it('rejects expired JWT tokens with 401 HttpError', () => {
    const secret = env.JWT_SECRET && env.JWT_SECRET.length >= 8 ? env.JWT_SECRET : 'test-secret-123456';
    const previous = env.JWT_SECRET;
    env.JWT_SECRET = secret;

    try {
      const expiredToken = jwt.sign({ sub: 1, adminId: 'admin', role: 'admin' }, secret, {
        algorithm: 'HS256',
        expiresIn: -10,
      });
      expect(() => verifyAuthToken(expiredToken)).toThrow('Invalid or expired authentication token');
    } finally {
      env.JWT_SECRET = previous;
    }
  });

  it('returns 413 for oversized JSON payloads instead of 500', async () => {
    const app = createApp({
      dbHealthCheck: async () => ({ ok: true, status: 'connected' }),
    });

    const largePayload = { adminId: 'admin', password: 'a'.repeat(150 * 1024) };
    const res = await request(app).post('/api/auth/login').send(largePayload);

    expect(res.status).toBe(413);
    expect(res.body.error).toBe('Request payload too large');
  });

  it('rate limits excessive requests with 429', () => {
    const limiter = createRateLimiter({ windowMs: 60_000, maxRequests: 2 });
    const req = { ip: '10.0.0.1' };
    const calls = [];

    for (let i = 0; i < 3; i += 1) {
      limiter(req, {}, (err) => calls.push(err || null));
    }

    expect(calls[0]).toBeNull();
    expect(calls[1]).toBeNull();
    expect(calls[2]?.statusCode).toBe(429);
  });

  it('normalizes trailing slashes on FRONTEND_URL for CORS headers', async () => {
    const previous = env.FRONTEND_URL;
    env.FRONTEND_URL = 'https://fifo-demo.vercel.app/';

    try {
      const app = createApp({
        dbHealthCheck: async () => ({ ok: true, status: 'connected' }),
      });

      const res = await request(app)
        .get('/api/health')
        .set('Origin', 'https://fifo-demo.vercel.app');

      expect(res.status).toBe(200);
      expect(res.headers['access-control-allow-origin']).toBe('https://fifo-demo.vercel.app');
    } finally {
      env.FRONTEND_URL = previous;
    }
  });
});
