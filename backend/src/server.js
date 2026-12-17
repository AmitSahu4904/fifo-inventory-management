import { createApp } from './app.js';
import { env } from './config/env.js';
import { closePool } from './config/db.js';
import { disconnectProducer } from './kafka/producer.js';
import {
  getKafkaConsumerStatus,
  startInventoryConsumer,
  stopInventoryConsumer,
} from './kafka/consumer.js';

const app = createApp({
  getKafkaStatus: getKafkaConsumerStatus,
});

let isShuttingDown = false;

async function bootConsumerWithRetry(maxAttempts = 3, delayMs = 3000) {
  for (let attempt = 1; attempt <= maxAttempts && !isShuttingDown; attempt += 1) {
    try {
      await startInventoryConsumer();
      return;
    } catch (err) {
      console.error(`Kafka consumer startup attempt ${attempt}/${maxAttempts} failed:`, err.message);
      if (attempt < maxAttempts && !isShuttingDown) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
}

const server = app.listen(env.PORT, () => {
  console.log(`Backend server listening on http://localhost:${env.PORT}`);
  if (env.RUN_CONSUMER && env.KAFKA_BROKERS) {
    bootConsumerWithRetry();
  } else {
    console.log('Kafka background consumer disabled (set RUN_CONSUMER=true and KAFKA_BROKERS to enable).');
  }
});

async function shutdown(signal) {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;
  console.log(`Received ${signal}. Shutting down gracefully...`);

  const forceTimer = setTimeout(() => process.exit(1), 5000);
  forceTimer.unref();

  await Promise.allSettled([stopInventoryConsumer(), disconnectProducer()]);

  server.closeAllConnections?.();
  server.close(async () => {
    clearTimeout(forceTimer);
    await closePool();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
