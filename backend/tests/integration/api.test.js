import { randomUUID } from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { env } from '../../src/config/env.js';
import { closePool, requirePool } from '../../src/config/db.js';
import { runMigrations } from '../../src/db/migrate.js';
import { runSeed } from '../../src/db/seed.js';
import { processInventoryEvent } from '../../src/services/inventory.service.js';
import { createApp } from '../../src/app.js';

const hasIntegrationConfig = Boolean(env.DATABASE_URL && env.JWT_SECRET && env.ADMIN_PASSWORD);
const RUN_PREFIX = `APITEST_${randomUUID().slice(0, 8)}`;

describe.skipIf(!hasIntegrationConfig)('REST API integration (Auth, Products, Summary, Ledger)', { timeout: 25000 }, () => {
  const app = createApp();
  let authToken = '';
  const productId = `${RUN_PREFIX}_PRD`;

  beforeAll(async () => {
    await runMigrations();
    await runSeed();

    await processInventoryEvent({
      product_id: productId,
      product_name: 'API Test Laptop',
      event_type: 'purchase',
      quantity: 10,
      unit_price: 100,
      timestamp: '2025-07-12T10:00:00Z',
    });
    await processInventoryEvent({
      product_id: productId,
      event_type: 'purchase',
      quantity: 20,
      unit_price: 120,
      timestamp: '2025-07-13T10:00:00Z',
    });
    await processInventoryEvent({
      product_id: productId,
      event_type: 'purchase',
      quantity: 15,
      unit_price: 150,
      timestamp: '2025-07-14T10:00:00Z',
    });
    await processInventoryEvent({
      event_id: `${RUN_PREFIX}_SALE_OK`,
      product_id: productId,
      event_type: 'sale',
      quantity: 25,
      timestamp: '2025-07-15T10:00:00Z',
    });
    await processInventoryEvent({
      event_id: `${RUN_PREFIX}_SALE_FAIL`,
      product_id: productId,
      event_type: 'sale',
      quantity: 99,
      timestamp: '2025-07-16T10:00:00Z',
    });
  }, 25000);

  afterAll(async () => {
    const pool = requirePool();
    await pool.query(
      `DELETE FROM sale_batch_allocations WHERE sale_id IN (SELECT id FROM sales WHERE product_id LIKE $1)`,
      [`${RUN_PREFIX}%`]
    );
    await pool.query(`DELETE FROM sales WHERE product_id LIKE $1`, [`${RUN_PREFIX}%`]);
    await pool.query(`DELETE FROM inventory_batches WHERE product_id LIKE $1`, [`${RUN_PREFIX}%`]);
    await pool.query(`DELETE FROM products WHERE product_id LIKE $1`, [`${RUN_PREFIX}%`]);
    await pool.query(`DELETE FROM processed_events WHERE event_id LIKE $1`, [`${RUN_PREFIX}%`]);
    await pool.query(`DELETE FROM failed_events WHERE product_id LIKE $1 OR event_id LIKE $1`, [
      `${RUN_PREFIX}%`,
    ]);
    await closePool();
  }, 25000);

  it('blocks unauthenticated and tampered-token requests on all protected endpoints', async () => {
    const protectedEndpoints = [
      '/api/dashboard/summary',
      '/api/products',
      `/api/products/${productId}/stock`,
      '/api/transactions',
      '/api/events/failed',
      '/api/events/status?ids=sample-id',
    ];

    for (const url of protectedEndpoints) {
      const noAuthRes = await request(app).get(url);
      expect(noAuthRes.status).toBe(401);

      const badAuthRes = await request(app)
        .get(url)
        .set('Authorization', 'Bearer invalid.jwt.token');
      expect(badAuthRes.status).toBe(401);
    }
  });

  it('validates login payloads, rejects bad credentials, and issues JWT for valid admin', async () => {
    const malformedJsonRes = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"adminId":');
    expect(malformedJsonRes.status).toBe(400);

    const missingFieldsRes = await request(app)
      .post('/api/auth/login')
      .send({ adminId: '' });
    expect(missingFieldsRes.status).toBe(400);

    const wrongPassRes = await request(app)
      .post('/api/auth/login')
      .send({ adminId: env.ADMIN_ID, password: 'definitely-wrong-password-123' });
    expect(wrongPassRes.status).toBe(401);

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ adminId: env.ADMIN_ID, password: env.ADMIN_PASSWORD });
    expect(loginRes.status).toBe(200);
    expect(typeof loginRes.body.token).toBe('string');
    expect(loginRes.body.user).toEqual({ adminId: env.ADMIN_ID, role: 'admin' });

    authToken = loginRes.body.token;
  });

  it('returns accurate product stock overview, single-product batches, and 404 for unknown product', async () => {
    const stockRes = await request(app)
      .get(`/api/products/${productId}/stock`)
      .set('Authorization', `Bearer ${authToken}`);

    expect(stockRes.status).toBe(200);
    expect(stockRes.body).toMatchObject({
      product_id: productId,
      product_name: 'API Test Laptop',
      current_quantity: 20,
      total_inventory_cost: 2850,
      average_cost_per_unit: 142.5,
    });
    expect(stockRes.body.batches).toHaveLength(2);
    expect(stockRes.body.batches[0]).toMatchObject({ remaining_quantity: 5, unit_price: 120 });
    expect(stockRes.body.batches[1]).toMatchObject({ remaining_quantity: 15, unit_price: 150 });

    const productsRes = await request(app)
      .get('/api/products')
      .set('Authorization', `Bearer ${authToken}`);
    expect(productsRes.status).toBe(200);
    const matched = productsRes.body.products.find((p) => p.product_id === productId);
    expect(matched).toMatchObject({
      current_quantity: 20,
      total_inventory_cost: 2850,
      average_cost_per_unit: 142.5,
    });

    const notFoundRes = await request(app)
      .get('/api/products/NON_EXISTENT_999/stock')
      .set('Authorization', `Bearer ${authToken}`);
    expect(notFoundRes.status).toBe(404);
  });

  it('returns dashboard summary KPIs cleanly', async () => {
    const summaryRes = await request(app)
      .get('/api/dashboard/summary')
      .set('Authorization', `Bearer ${authToken}`);

    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.totalProducts).toBeGreaterThanOrEqual(4);
    expect(summaryRes.body.totalUnits).toBeGreaterThanOrEqual(20);
    expect(summaryRes.body.totalInventoryCost).toBeGreaterThanOrEqual(2850);
    expect(typeof summaryRes.body.averageUnitCost).toBe('number');
  });

  it('returns newest-first unified transactions ledger with FIFO allocations and validates query limits', async () => {
    const badQueryRes = await request(app)
      .get('/api/transactions?limit=-5')
      .set('Authorization', `Bearer ${authToken}`);
    expect(badQueryRes.status).toBe(400);

    const ledgerRes = await request(app)
      .get(`/api/transactions?product_id=${productId}&limit=10`)
      .set('Authorization', `Bearer ${authToken}`);

    expect(ledgerRes.status).toBe(200);
    expect(ledgerRes.body.transactions).toHaveLength(4);
    expect(ledgerRes.body.pagination).toEqual({
      limit: 10,
      offset: 0,
      total: 4,
      hasMore: false,
    });

    const pageOneRes = await request(app)
      .get(`/api/transactions?product_id=${productId}&limit=2&offset=0`)
      .set('Authorization', `Bearer ${authToken}`);
    expect(pageOneRes.status).toBe(200);
    expect(pageOneRes.body.transactions).toHaveLength(2);
    expect(pageOneRes.body.pagination).toEqual({
      limit: 2,
      offset: 0,
      total: 4,
      hasMore: true,
    });

    const pageTwoRes = await request(app)
      .get(`/api/transactions?product_id=${productId}&limit=2&offset=2`)
      .set('Authorization', `Bearer ${authToken}`);
    expect(pageTwoRes.status).toBe(200);
    expect(pageTwoRes.body.transactions).toHaveLength(2);
    expect(pageTwoRes.body.pagination).toEqual({
      limit: 2,
      offset: 2,
      total: 4,
      hasMore: false,
    });

    const [newest, ...older] = ledgerRes.body.transactions;
    expect(newest).toMatchObject({
      type: 'sale',
      batch_id: null,
      product_id: productId,
      quantity: 25,
      unit_price: null,
      total_cost: 2800,
    });
    expect(newest.allocations).toHaveLength(2);
    expect(newest.allocations[0]).toMatchObject({ quantity_consumed: 10, unit_cost: 100, total_cost: 1000 });
    expect(newest.allocations[1]).toMatchObject({ quantity_consumed: 15, unit_cost: 120, total_cost: 1800 });

    expect(older.map((tx) => tx.type)).toEqual(['purchase', 'purchase', 'purchase']);
    expect(older.map((tx) => tx.quantity)).toEqual([15, 20, 10]);
    expect(older.every((tx) => typeof tx.batch_id === 'number')).toBe(true);
  });

  it('returns recent failed events for observability', async () => {
    const failedRes = await request(app)
      .get('/api/events/failed?limit=10')
      .set('Authorization', `Bearer ${authToken}`);

    expect(failedRes.status).toBe(200);
    const match = failedRes.body.failedEvents.find((evt) => evt.product_id === productId);
    expect(match).toBeTruthy();
    expect(match.error_reason).toContain('Insufficient inventory');
  });

  it('distinguishes processed, failed, and published event lifecycle statuses', async () => {
    const badRes = await request(app)
      .get('/api/events/status')
      .set('Authorization', `Bearer ${authToken}`);
    expect(badRes.status).toBe(400);

    const pendingId = `${RUN_PREFIX}_PENDING`;
    const statusRes = await request(app)
      .get(
        `/api/events/status?ids=${RUN_PREFIX}_SALE_OK,${RUN_PREFIX}_SALE_FAIL,${pendingId}`
      )
      .set('Authorization', `Bearer ${authToken}`);

    expect(statusRes.status).toBe(200);
    expect(statusRes.body.statuses).toHaveLength(3);

    const byId = new Map(statusRes.body.statuses.map((s) => [s.event_id, s]));
    expect(byId.get(`${RUN_PREFIX}_SALE_OK`)).toMatchObject({
      status: 'processed',
      event_type: 'sale',
      product_id: productId,
    });
    expect(byId.get(`${RUN_PREFIX}_SALE_FAIL`)).toMatchObject({
      status: 'failed',
      event_type: 'sale',
      product_id: productId,
    });
    expect(byId.get(`${RUN_PREFIX}_SALE_FAIL`).error_reason).toContain('Insufficient inventory');
    expect(byId.get(pendingId)).toEqual({
      event_id: pendingId,
      status: 'published',
    });
  });
});
