import { env } from '../config/env.js';
import { createKafkaClient } from '../config/kafka.js';
import { processInventoryEvent, recordFailedRawEvent } from '../services/inventory.service.js';

let consumer = null;
let consumerStatus = 'not_started';
let reconnectTimer = null;
let explicitlyStopped = false;

export function getKafkaConsumerStatus() {
  return consumerStatus;
}

/**
 * Processes a single Kafka message. Malformed payloads and business rejections are
 * logged to failed_events and return normally so KafkaJS commits the offset;
 * transient DB/infra errors rethrow so offsets are never lost.
 */
export async function handleKafkaMessage(
  { message },
  {
    processEvent = processInventoryEvent,
    logFailedRaw = recordFailedRawEvent,
  } = {}
) {
  const rawText = message?.value ? message.value.toString('utf8') : '';
  if (!rawText.trim()) {
    await logFailedRaw({
      rawPayload: rawText,
      errorReason: 'Empty Kafka message payload',
    });
    return { status: 'rejected', reason: 'Empty Kafka message payload' };
  }

  let parsedPayload;
  try {
    parsedPayload = JSON.parse(rawText);
  } catch {
    await logFailedRaw({
      rawPayload: rawText,
      errorReason: 'Malformed JSON payload',
    });
    return { status: 'rejected', reason: 'Malformed JSON payload' };
  }

  return processEvent(parsedPayload);
}

export async function startInventoryConsumer({
  topic = env.KAFKA_TOPIC,
  groupId = env.KAFKA_GROUP_ID,
} = {}) {
  if (consumer) {
    return consumer;
  }

  explicitlyStopped = false;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  consumerStatus = 'connecting';
  const kafka = createKafkaClient();
  const instance = kafka.consumer({ groupId });

  instance.on(instance.events.CONNECT, () => {
    consumerStatus = 'connected';
  });
  instance.on(instance.events.GROUP_JOIN, () => {
    consumerStatus = 'connected';
  });
  instance.on(instance.events.DISCONNECT, () => {
    if (consumerStatus !== 'not_started') {
      consumerStatus = 'disconnected';
    }
  });
  instance.on(instance.events.CRASH, (event) => {
    console.error('Kafka consumer crashed:', event?.payload?.error?.message || 'Unknown crash');
    consumerStatus = 'error';

    if (!explicitlyStopped && event?.payload?.restart === false) {
      const crashed = consumer;
      consumer = null;
      crashed?.disconnect().catch(() => {});
      if (!reconnectTimer) {
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          if (!explicitlyStopped) {
            startInventoryConsumer({ topic, groupId }).catch((err) => {
              console.error('Kafka consumer auto-reconnect failed:', err.message);
            });
          }
        }, 5000);
        reconnectTimer.unref();
      }
    }
  });

  try {
    await instance.connect();
    await instance.subscribe({ topic, fromBeginning: true });

    await instance.run({
      eachMessage: async (payload) => {
        await handleKafkaMessage(payload);
      },
    });

    consumer = instance;
    consumerStatus = 'connected';
    console.log(`Kafka consumer listening on topic "${topic}" (group "${groupId}")`);
    return instance;
  } catch (err) {
    consumerStatus = 'error';
    await instance.disconnect().catch(() => {});
    throw err;
  }
}

export async function stopInventoryConsumer() {
  explicitlyStopped = true;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (consumer) {
    const active = consumer;
    consumer = null;
    await active.disconnect();
    consumerStatus = 'disconnected';
  }
}
