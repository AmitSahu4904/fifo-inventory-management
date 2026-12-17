import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { Kafka, Partitioners, logLevel } from 'kafkajs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, '.env') });

function resolveCaPem() {
  if (process.env.KAFKA_CA_CERT && process.env.KAFKA_CA_CERT.trim()) {
    return process.env.KAFKA_CA_CERT.replace(/\\n/g, '\n');
  }
  const caPath = process.env.KAFKA_CA_CERT_PATH?.trim();
  if (!caPath) {
    return null;
  }
  const resolved = path.isAbsolute(caPath) ? caPath : path.resolve(__dirname, caPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`CA certificate file not found at ${resolved}`);
  }
  return fs.readFileSync(resolved, 'utf8');
}

function createKafkaClient() {
  const brokers = (process.env.KAFKA_BROKERS || '')
    .split(',')
    .map((b) => b.trim())
    .filter(Boolean);

  if (brokers.length === 0) {
    throw new Error('KAFKA_BROKERS must be set in kafka-simulator/.env');
  }

  const useSsl = (process.env.KAFKA_SSL || 'true').toLowerCase() !== 'false';
  const caPem = useSsl ? resolveCaPem() : null;
  const ssl = useSsl ? (caPem ? { rejectUnauthorized: true, ca: [caPem] } : true) : false;

  const mechanism = (process.env.KAFKA_SASL_MECHANISM || '').trim().toLowerCase();
  const sasl =
    mechanism && process.env.KAFKA_USERNAME && process.env.KAFKA_PASSWORD
      ? {
          mechanism,
          username: process.env.KAFKA_USERNAME,
          password: process.env.KAFKA_PASSWORD,
        }
      : undefined;

  return new Kafka({
    clientId: 'fundtec-kafka-simulator-cli',
    brokers,
    ssl,
    sasl,
    logLevel: logLevel.WARN,
    connectionTimeout: 10000,
    requestTimeout: 30000,
  });
}

function buildDemoEvents() {
  const baseMs = Date.now();
  const ts = (offsetSec) => new Date(baseMs + offsetSec * 1000).toISOString();

  return [
    {
      event_id: randomUUID(),
      product_id: 'PRD001',
      product_name: 'Laptop',
      event_type: 'purchase',
      quantity: 10,
      unit_price: 100.0,
      timestamp: ts(0),
    },
    {
      event_id: randomUUID(),
      product_id: 'PRD001',
      product_name: 'Laptop',
      event_type: 'purchase',
      quantity: 20,
      unit_price: 120.0,
      timestamp: ts(1),
    },
    {
      event_id: randomUUID(),
      product_id: 'PRD001',
      product_name: 'Laptop',
      event_type: 'purchase',
      quantity: 15,
      unit_price: 150.0,
      timestamp: ts(2),
    },
    {
      event_id: randomUUID(),
      product_id: 'PRD001',
      event_type: 'sale',
      quantity: 25,
      timestamp: ts(3),
    },
    {
      event_id: randomUUID(),
      product_id: 'PRD002',
      product_name: 'Mouse',
      event_type: 'purchase',
      quantity: 15,
      unit_price: 25.5,
      timestamp: ts(4),
    },
    {
      event_id: randomUUID(),
      product_id: 'PRD002',
      event_type: 'sale',
      quantity: 6,
      timestamp: ts(5),
    },
    {
      event_id: randomUUID(),
      product_id: 'PRD003',
      product_name: 'Keyboard',
      event_type: 'purchase',
      quantity: 12,
      unit_price: 55.0,
      timestamp: ts(6),
    },
  ];
}

async function run() {
  const topic = process.env.KAFKA_TOPIC || 'inventory-events';
  const kafka = createKafkaClient();
  const producer = kafka.producer({
    createPartitioner: Partitioners.DefaultPartitioner,
  });

  const events = buildDemoEvents();
  console.log(`Connecting to Kafka brokers and publishing ${events.length} events to "${topic}"...`);

  await producer.connect();
  try {
    await producer.send({
      topic,
      messages: events.map((event) => ({
        key: event.product_id,
        value: JSON.stringify(event),
      })),
    });

    for (const event of events) {
      const priceLabel = event.unit_price ? ` @ ₹${event.unit_price}` : ' (FIFO cost)';
      console.log(
        `  -> [${event.event_type.toUpperCase()}] ${event.product_id} x ${event.quantity}${priceLabel} (${event.event_id})`
      );
    }
    console.log('Successfully published all simulated events.');
  } finally {
    await producer.disconnect();
  }
}

run().catch((err) => {
  console.error('Kafka simulator failed:', err.message);
  process.exit(1);
});
