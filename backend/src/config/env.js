import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendEnvPath = path.resolve(__dirname, '../../.env');

if (fs.existsSync(backendEnvPath)) {
  dotenv.config({ path: backendEnvPath });
} else {
  dotenv.config();
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  FRONTEND_URL: z.string().default('http://localhost:5173'),
  DATABASE_URL: z.string().optional().default(''),
  JWT_SECRET: z.string().optional().default(''),
  ADMIN_ID: z.string().optional().default('admin'),
  ADMIN_PASSWORD: z.string().optional().default(''),
  KAFKA_BROKERS: z.string().optional().default(''),
  KAFKA_TOPIC: z.string().default('inventory-events'),
  KAFKA_GROUP_ID: z.string().default('inventory-fifo-consumer-group'),
  KAFKA_USERNAME: z.string().optional().default(''),
  KAFKA_PASSWORD: z.string().optional().default(''),
  KAFKA_SASL_MECHANISM: z.preprocess(
    (val) => (typeof val === 'string' ? val.trim().toLowerCase() : val),
    z.enum(['plain', 'scram-sha-256', 'scram-sha-512', '']).optional().default('')
  ),
  KAFKA_SSL: z
    .string()
    .optional()
    .default('true')
    .transform((val) => val.toLowerCase() !== 'false'),
  KAFKA_CA_CERT: z.string().optional().default(''),
  KAFKA_CA_CERT_PATH: z.string().optional().default(''),
  RUN_CONSUMER: z
    .string()
    .optional()
    .default('false')
    .transform((val) => val.toLowerCase() === 'true'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
