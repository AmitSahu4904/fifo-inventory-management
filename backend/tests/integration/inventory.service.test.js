import { randomUUID } from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { env } from '../../src/config/env.js';
import { closePool, requirePool } from '../../src/config/db.js';
import { runMigrations } from '../../src/db/migrate.js';
import { processInventoryEvent } from '../../src/services/inventory.service.js';

const hasDb = Boolean(env.DATABASE_URL);
const RUN_PREFIX = `TEST_${randomUUID().slice(0, 8)}`;

function testProductId(suffix) {
  return `${RUN_PREFIX}_${suffix}`;
}

function testEventId(suffix) {
  return `${RUN_PREFIX}_EVT_${suffix}`;
}

describe.skipIf(!hasDb)('inventory.service (PostgreSQL integration & concurrency)', { timeout: 20000 }, () => {
  beforeAll(async () => {
    await runMigrations();
  }, 20000);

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
  }, 20000);

  it('auto-creates unknown product on purchase and processes multi-batch FIFO sale with allocations', async () => {
    const productId = testProductId('FIFO');

    const p1 = await processInventoryEvent({
      product_id: productId,
      event_type: 'purchase',
      quantity: 10,
      unit_price: 100,
      timestamp: '2025-07-12T10:00:00Z',
    });
    const p2 = await processInventoryEvent({
      product_id: productId,
      event_type: 'purchase',
      quantity: 20,
      unit_price: 120,
      timestamp: '2025-07-13T10:00:00Z',
    });
    const p3 = await processInventoryEvent({
      product_id: productId,
      event_type: 'purchase',
      quantity: 15,
      unit_price: 150,
      timestamp: '2025-07-14T10:00:00Z',
    });

    expect(p1.status).toBe('processed');
    expect(p2.status).toBe('processed');
    expect(p3.status).toBe('processed');

    const sale = await processInventoryEvent({
      product_id: productId,
      event_type: 'sale',
      quantity: 25,
      timestamp: '2025-07-15T10:00:00Z',
    });

    expect(sale.status).toBe('processed');
    expect(sale.totalCost).toBe(2800);
    expect(sale.allocations).toHaveLength(2);

    const pool = requirePool();
    const { rows: batches } = await pool.query(
      `SELECT remaining_quantity, unit_price FROM inventory_batches WHERE product_id = $1 ORDER BY purchase_timestamp ASC, id ASC`,
      [productId]
    );
    expect(batches.map((b) => b.remaining_quantity)).toEqual([0, 5, 15]);
  });

  it('consumes same-timestamp batches deterministically by id ASC', async () => {
    const productId = testProductId('SAME_TS');
    const sameTimestamp = '2025-07-12T10:00:00Z';

    await processInventoryEvent({
      product_id: productId,
      event_type: 'purchase',
      quantity: 5,
      unit_price: 50,
      timestamp: sameTimestamp,
    });
    await processInventoryEvent({
      product_id: productId,
      event_type: 'purchase',
      quantity: 5,
      unit_price: 90,
      timestamp: sameTimestamp,
    });

    const sale = await processInventoryEvent({
      product_id: productId,
      event_type: 'sale',
      quantity: 5,
      timestamp: '2025-07-13T10:00:00Z',
    });

    expect(sale.status).toBe('processed');
    expect(sale.totalCost).toBe(250);
  });

  it('rejects insufficient stock and unknown product sales without negative inventory', async () => {
    const productId = testProductId('INSUFF');

    await processInventoryEvent({
      product_id: productId,
      event_type: 'purchase',
      quantity: 10,
      unit_price: 100,
      timestamp: '2025-07-12T10:00:00Z',
    });

    const rejectedEvtId = testEventId('REJECTED_SALE');
    const rejected = await processInventoryEvent({
      event_id: rejectedEvtId,
      product_id: productId,
      event_type: 'sale',
      quantity: 15,
      timestamp: '2025-07-13T10:00:00Z',
    });

    expect(rejected.status).toBe('rejected');
    expect(rejected.reason).toContain('Insufficient inventory');

    const unknownSale = await processInventoryEvent({
      product_id: testProductId('UNKNOWN'),
      event_type: 'sale',
      quantity: 1,
      timestamp: '2025-07-13T10:00:00Z',
    });
    expect(unknownSale.status).toBe('rejected');

    const pool = requirePool();
    const { rows: batches } = await pool.query(
      `SELECT remaining_quantity FROM inventory_batches WHERE product_id = $1`,
      [productId]
    );
    expect(batches[0].remaining_quantity).toBe(10);

    const { rows: claimed } = await pool.query(
      `SELECT event_id FROM processed_events WHERE event_id = $1`,
      [rejectedEvtId]
    );
    expect(claimed).toHaveLength(0);
  });

  it('enforces idempotency when the same event_id is processed twice', async () => {
    const productId = testProductId('IDEMP');
    const eventId = testEventId('DUP_PURCHASE');

    const first = await processInventoryEvent({
      event_id: eventId,
      product_id: productId,
      event_type: 'purchase',
      quantity: 10,
      unit_price: 100,
      timestamp: '2025-07-12T10:00:00Z',
    });
    const second = await processInventoryEvent({
      event_id: eventId,
      product_id: productId,
      event_type: 'purchase',
      quantity: 10,
      unit_price: 100,
      timestamp: '2025-07-12T10:00:00Z',
    });

    expect(first.status).toBe('processed');
    expect(second.status).toBe('duplicate');

    const pool = requirePool();
    const { rows } = await pool.query(
      `SELECT COALESCE(SUM(remaining_quantity), 0)::int AS total FROM inventory_batches WHERE product_id = $1`,
      [productId]
    );
    expect(rows[0].total).toBe(10);
  });

  it('prevents overselling under concurrent sales using row locking', async () => {
    const productId = testProductId('CONCURRENT');

    await processInventoryEvent({
      product_id: productId,
      event_type: 'purchase',
      quantity: 20,
      unit_price: 100,
      timestamp: '2025-07-12T10:00:00Z',
    });

    const [r1, r2] = await Promise.all([
      processInventoryEvent({
        product_id: productId,
        event_type: 'sale',
        quantity: 15,
        timestamp: '2025-07-13T10:00:00Z',
      }),
      processInventoryEvent({
        product_id: productId,
        event_type: 'sale',
        quantity: 15,
        timestamp: '2025-07-13T10:00:01Z',
      }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual(['processed', 'rejected']);

    const pool = requirePool();
    const { rows } = await pool.query(
      `SELECT COALESCE(SUM(remaining_quantity), 0)::int AS total FROM inventory_batches WHERE product_id = $1`,
      [productId]
    );
    expect(rows[0].total).toBe(5);
  });

  it('logs schema-invalid payloads to failed_events and returns rejected without crashing', async () => {
    const productId = testProductId('INVALID_SCHEMA');
    const result = await processInventoryEvent({
      product_id: productId,
      event_type: 'purchase',
      quantity: 10,
      timestamp: '2025-07-12T10:00:00Z',
    });

    expect(result.status).toBe('rejected');
    expect(result.reason).toContain('unit_price');

    const pool = requirePool();
    const { rows } = await pool.query(
      `SELECT product_id, error_reason FROM failed_events WHERE product_id = $1`,
      [productId]
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].error_reason).toContain('unit_price');
  });
});
