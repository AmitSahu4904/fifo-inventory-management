import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { closePool, withTransaction } from '../config/db.js';
import { upsertAdminUser } from '../repositories/user.repo.js';
import { ensureProductExists } from '../repositories/product.repo.js';

const __filename = fileURLToPath(import.meta.url);

const DEFAULT_PRODUCTS = [
  { productId: 'PRD001', productName: 'Laptop' },
  { productId: 'PRD002', productName: 'Mouse' },
  { productId: 'PRD003', productName: 'Keyboard' },
];

/**
 * Seeds the single Admin credentials and baseline products idempotently.
 */
export async function runSeed() {
  if (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.trim().length < 6) {
    throw new Error('ADMIN_PASSWORD must be configured (at least 6 characters) before seeding.');
  }

  const passwordHash = await bcrypt.hash(env.ADMIN_PASSWORD, 10);

  await withTransaction(async (client) => {
    await upsertAdminUser(client, {
      adminId: env.ADMIN_ID,
      passwordHash,
    });

    for (const product of DEFAULT_PRODUCTS) {
      await ensureProductExists(client, product.productId, product.productName);
    }
  });

  console.log(`Seeded admin "${env.ADMIN_ID}" and ${DEFAULT_PRODUCTS.length} baseline products.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  runSeed()
    .then(() => closePool())
    .catch(async (err) => {
      console.error('Seeding failed:', err.message);
      await closePool();
      process.exit(1);
    });
}
