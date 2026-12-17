import { describe, it, expect, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { env } from '../../src/config/env.js';
import { createApp } from '../../src/app.js';
import { HttpError } from '../../src/utils/httpError.js';

function createTestToken() {
  const secret = env.JWT_SECRET && env.JWT_SECRET.length >= 8 ? env.JWT_SECRET : 'test-secret-123456';
  env.JWT_SECRET = secret;
  return jwt.sign({ sub: 1, adminId: 'admin', role: 'admin' }, secret, {
    algorithm: 'HS256',
    expiresIn: '1h',
  });
}

describe('POST /api/simulator/run', () => {
  it('requires authentication and rejects missing Bearer tokens with 401', async () => {
    const app = createApp({ runSimulator: vi.fn() });
    const res = await request(app).post('/api/simulator/run').send({});
    expect(res.status).toBe(401);
  });

  it('validates simulation count bounds (5..10) and returns 202 when published', async () => {
    const token = createTestToken();
    const runSimulator = vi.fn().mockResolvedValue({
      publishedCount: 7,
      topic: 'inventory-events',
      events: [{ product_id: 'PRD001', event_type: 'purchase', quantity: 10 }],
    });
    const app = createApp({ runSimulator });

    const badCountRes = await request(app)
      .post('/api/simulator/run')
      .set('Authorization', `Bearer ${token}`)
      .send({ count: 25 });
    expect(badCountRes.status).toBe(400);

    const okRes = await request(app)
      .post('/api/simulator/run')
      .set('Authorization', `Bearer ${token}`)
      .send({ count: 7 });

    expect(okRes.status).toBe(202);
    expect(okRes.body.publishedCount).toBe(7);
    expect(runSimulator).toHaveBeenCalledWith({ count: 7 });
  });

  it('propagates 503 when Kafka broker is unavailable', async () => {
    const token = createTestToken();
    const runSimulator = vi
      .fn()
      .mockRejectedValue(new HttpError(503, 'Kafka service is currently unavailable'));
    const app = createApp({ runSimulator });

    const res = await request(app)
      .post('/api/simulator/run')
      .set('Authorization', `Bearer ${token}`)
      .send({});

    expect(res.status).toBe(503);
    expect(res.body.error).toContain('Kafka');
  });
});

describe('POST /api/events/publish', () => {
  it('requires authentication and rejects missing Bearer tokens with 401', async () => {
    const app = createApp({ publishEvent: vi.fn() });
    const res = await request(app).post('/api/events/publish').send({});
    expect(res.status).toBe(401);
  });

  it('validates payload and publishes custom purchase or sale event with auto-filled metadata', async () => {
    const token = createTestToken();
    const publishEvent = vi.fn().mockImplementation(async (event) => ({
      publishedCount: 1,
      topic: 'inventory-events',
      event,
    }));
    const app = createApp({ publishEvent });

    const invalidPurchase = await request(app)
      .post('/api/events/publish')
      .set('Authorization', `Bearer ${token}`)
      .send({ product_id: 'PRD001', event_type: 'purchase', quantity: 10 });
    expect(invalidPurchase.status).toBe(400);

    const validSale = await request(app)
      .post('/api/events/publish')
      .set('Authorization', `Bearer ${token}`)
      .send({ product_id: 'PRD001', event_type: 'sale', quantity: 5 });

    expect(validSale.status).toBe(202);
    expect(validSale.body.publishedCount).toBe(1);
    expect(validSale.body.event).toMatchObject({
      product_id: 'PRD001',
      event_type: 'sale',
      quantity: 5,
    });
    expect(typeof validSale.body.event.event_id).toBe('string');
    expect(typeof validSale.body.event.timestamp).toBe('string');
    expect(publishEvent).toHaveBeenCalledTimes(1);
  });

  it('propagates 503 when Kafka broker is unavailable', async () => {
    const token = createTestToken();
    const publishEvent = vi
      .fn()
      .mockRejectedValue(new HttpError(503, 'Kafka service is currently unavailable'));
    const app = createApp({ publishEvent });

    const res = await request(app)
      .post('/api/events/publish')
      .set('Authorization', `Bearer ${token}`)
      .send({ product_id: 'PRD001', event_type: 'sale', quantity: 2 });

    expect(res.status).toBe(503);
    expect(res.body.error).toContain('Kafka');
  });
});
