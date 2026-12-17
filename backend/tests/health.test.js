import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

describe('GET /api/health', () => {
  it('returns 200 ok when database is connected', async () => {
    const app = createApp({
      dbHealthCheck: async () => ({ ok: true, status: 'connected' }),
      getKafkaStatus: () => 'connected',
    });

    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.database).toBe('connected');
    expect(res.body.kafkaConsumer).toBe('connected');
    expect(typeof res.body.uptimeSeconds).toBe('number');
    expect(res.body.timestamp).toBeTruthy();
  });

  it('returns 503 degraded when database is unavailable', async () => {
    const app = createApp({
      dbHealthCheck: async () => ({ ok: false, status: 'disconnected' }),
      getKafkaStatus: () => 'not_started',
    });

    const res = await request(app).get('/api/health');

    expect(res.status).toBe(503);
    expect(res.body.status).toBe('degraded');
    expect(res.body.database).toBe('disconnected');
  });
});
