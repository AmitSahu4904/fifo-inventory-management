import { Partitioners } from 'kafkajs';
import { env } from '../config/env.js';
import { createKafkaClient } from '../config/kafka.js';

let producer = null;
let connectPromise = null;

async function getConnectedProducer() {
  if (producer) {
    return producer;
  }
  if (!connectPromise) {
    connectPromise = (async () => {
      const kafka = createKafkaClient();
      const instance = kafka.producer({
        createPartitioner: Partitioners.DefaultPartitioner,
      });
      instance.on(instance.events.DISCONNECT, () => {
        if (producer === instance) {
          producer = null;
        }
      });
      await instance.connect();
      producer = instance;
      return instance;
    })().finally(() => {
      connectPromise = null;
    });
  }
  return connectPromise;
}

/**
 * Publishes inventory events keyed by product_id to preserve per-product partition ordering.
 */
export async function publishInventoryEvents(events, topic = env.KAFKA_TOPIC) {
  if (!Array.isArray(events) || events.length === 0) {
    return { publishedCount: 0, topic };
  }

  const activeProducer = await getConnectedProducer();
  try {
    await activeProducer.send({
      topic,
      messages: events.map((event) => ({
        key: String(event.product_id),
        value: JSON.stringify(event),
      })),
    });
  } catch (err) {
    if (producer === activeProducer) {
      producer = null;
    }
    await activeProducer.disconnect().catch(() => {});
    throw err;
  }

  return { publishedCount: events.length, topic };
}

export async function disconnectProducer() {
  if (producer) {
    const active = producer;
    producer = null;
    await active.disconnect();
  }
}
