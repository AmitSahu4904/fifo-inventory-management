import { describe, it, expect, vi } from 'vitest';
import { handleKafkaMessage } from '../../src/kafka/consumer.js';
import { generateSimulationEvents } from '../../src/services/simulator.service.js';
import { inventoryEventSchema } from '../../src/schemas/event.schema.js';
import { buildKafkaClientConfig, resolveCaCertificate } from '../../src/config/kafka.js';

describe('kafka consumer message handler & simulator generator', () => {
  it('logs empty or malformed JSON Kafka messages and resolves cleanly to commit offset', async () => {
    const logFailedRaw = vi.fn().mockResolvedValue({});
    const processEvent = vi.fn();

    const emptyRes = await handleKafkaMessage(
      { message: { value: null } },
      { processEvent, logFailedRaw }
    );
    const badJsonRes = await handleKafkaMessage(
      { message: { value: Buffer.from('{bad-json') } },
      { processEvent, logFailedRaw }
    );

    expect(emptyRes.status).toBe('rejected');
    expect(badJsonRes.status).toBe('rejected');
    expect(logFailedRaw).toHaveBeenCalledTimes(2);
    expect(processEvent).not.toHaveBeenCalled();
  });

  it('forwards valid JSON message to processInventoryEvent', async () => {
    const payload = {
      product_id: 'PRD001',
      event_type: 'purchase',
      quantity: 10,
      unit_price: 100,
      timestamp: '2025-07-12T10:00:00Z',
    };
    const processEvent = vi.fn().mockResolvedValue({ status: 'processed' });

    const res = await handleKafkaMessage(
      { message: { value: Buffer.from(JSON.stringify(payload)) } },
      { processEvent, logFailedRaw: vi.fn() }
    );

    expect(processEvent).toHaveBeenCalledWith(payload);
    expect(res.status).toBe('processed');
  });

  it('rethrows unexpected infrastructure errors so Kafka does not commit offset', async () => {
    const payload = {
      product_id: 'PRD001',
      event_type: 'purchase',
      quantity: 10,
      unit_price: 100,
      timestamp: '2025-07-12T10:00:00Z',
    };
    const processEvent = vi.fn().mockRejectedValue(new Error('DB connection lost'));

    await expect(
      handleKafkaMessage(
        { message: { value: Buffer.from(JSON.stringify(payload)) } },
        { processEvent, logFailedRaw: vi.fn() }
      )
    ).rejects.toThrow('DB connection lost');
  });

  it('generates valid ordered simulation events across bounds where purchases precede sales per product', () => {
    for (const count of [5, 7, 10]) {
      const events = generateSimulationEvents(count);
      expect(events).toHaveLength(count);

      const stockByProduct = new Map();
      const seenEventIds = new Set();

      for (const evt of events) {
        expect(inventoryEventSchema.safeParse(evt).success).toBe(true);
        expect(seenEventIds.has(evt.event_id)).toBe(false);
        seenEventIds.add(evt.event_id);

        const current = stockByProduct.get(evt.product_id) || 0;
        if (evt.event_type === 'purchase') {
          stockByProduct.set(evt.product_id, current + evt.quantity);
        } else {
          expect(current).toBeGreaterThanOrEqual(evt.quantity);
          stockByProduct.set(evt.product_id, current - evt.quantity);
        }
      }
    }
  });

  it('normalizes escaped newlines in inline KAFKA_CA_CERT and builds SASL config', () => {
    const ca = resolveCaCertificate({
      caCert: '-----BEGIN CERTIFICATE-----\\nABC\\n-----END CERTIFICATE-----',
      caCertPath: '',
    });
    expect(ca).toBe('-----BEGIN CERTIFICATE-----\nABC\n-----END CERTIFICATE-----');

    const cfg = buildKafkaClientConfig({
      KAFKA_BROKERS: 'broker1:9092, broker2:9092',
      KAFKA_SSL: true,
      KAFKA_CA_CERT: 'inline-pem',
      KAFKA_CA_CERT_PATH: '',
      KAFKA_SASL_MECHANISM: 'scram-sha-256',
      KAFKA_USERNAME: 'avnadmin',
      KAFKA_PASSWORD: 'secret',
    });

    expect(cfg.brokers).toEqual(['broker1:9092', 'broker2:9092']);
    expect(cfg.ssl).toEqual({ rejectUnauthorized: true, ca: ['inline-pem'] });
    expect(cfg.sasl).toEqual({
      mechanism: 'scram-sha-256',
      username: 'avnadmin',
      password: 'secret',
    });
  });
});
