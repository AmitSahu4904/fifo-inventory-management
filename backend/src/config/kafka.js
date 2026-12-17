import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Kafka, logLevel } from 'kafkajs';
import { env } from './env.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, '../..');

export function resolveCaCertificate({ caCert = env.KAFKA_CA_CERT, caCertPath = env.KAFKA_CA_CERT_PATH } = {}) {
  if (caCert && caCert.trim()) {
    // Cloud platforms often store PEMs on a single line with literal \n sequences.
    return caCert.replace(/\\n/g, '\n');
  }

  if (caCertPath && caCertPath.trim()) {
    const trimmed = caCertPath.trim();
    const candidates = path.isAbsolute(trimmed)
      ? [trimmed]
      : [path.resolve(process.cwd(), trimmed), path.resolve(BACKEND_ROOT, trimmed)];

    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        return fs.readFileSync(candidate, 'utf8');
      }
    }

    throw new Error(`KAFKA_CA_CERT_PATH file not found: ${trimmed}`);
  }

  return null;
}

export function buildKafkaClientConfig(config = env) {
  const brokers = (config.KAFKA_BROKERS || '')
    .split(',')
    .map((b) => b.trim())
    .filter(Boolean);

  if (brokers.length === 0) {
    throw new Error('KAFKA_BROKERS is not configured');
  }

  let ssl = false;
  if (config.KAFKA_SSL) {
    const caPem = resolveCaCertificate({
      caCert: config.KAFKA_CA_CERT,
      caCertPath: config.KAFKA_CA_CERT_PATH,
    });
    ssl = caPem ? { rejectUnauthorized: true, ca: [caPem] } : true;
  }

  const sasl =
    config.KAFKA_SASL_MECHANISM && config.KAFKA_USERNAME && config.KAFKA_PASSWORD
      ? {
          mechanism: config.KAFKA_SASL_MECHANISM,
          username: config.KAFKA_USERNAME,
          password: config.KAFKA_PASSWORD,
        }
      : undefined;

  return {
    clientId: 'fundtec-fifo-backend',
    brokers,
    ssl,
    sasl,
    logLevel: logLevel.WARN,
    connectionTimeout: 10000,
    requestTimeout: 30000,
  };
}

export function createKafkaClient(config = env) {
  return new Kafka(buildKafkaClientConfig(config));
}
