import pg from 'pg';
import { env } from './env.js';

const { Pool } = pg;

let pool = null;

function shouldUseSsl(connectionString) {
  if (!connectionString) return false;
  if (env.NODE_ENV === 'production') return true;
  return (
    connectionString.includes('sslmode=require') ||
    connectionString.includes('neon.tech') ||
    connectionString.includes('supabase.')
  );
}

function normalizeConnectionString(connectionString) {
  if (!connectionString) return connectionString;
  // Use verify-full explicitly when sslmode=require is present without libpq compat to keep TLS verification strict and silence pg v8 deprecation warnings.
  if (
    connectionString.includes('sslmode=require') &&
    !connectionString.includes('uselibpqcompat=true')
  ) {
    return connectionString.replace('sslmode=require', 'sslmode=verify-full');
  }
  return connectionString;
}

export function getPool() {
  if (!env.DATABASE_URL) {
    return null;
  }

  if (!pool) {
    const normalizedUrl = normalizeConnectionString(env.DATABASE_URL);
    pool = new Pool({
      connectionString: normalizedUrl,
      ssl: shouldUseSsl(normalizedUrl) ? { rejectUnauthorized: true } : false,
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    });
  }

  return pool;
}

export function requirePool() {
  const activePool = getPool();
  if (!activePool) {
    throw new Error('DATABASE_URL is not configured');
  }
  return activePool;
}

/**
 * Executes a callback inside a single PostgreSQL transaction (BEGIN/COMMIT/ROLLBACK)
 * and guarantees client release even on failure.
 */
export async function withTransaction(callback) {
  const client = await requirePool().connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Preserve the original failure when rollback itself errors on a broken socket.
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function checkDbHealth() {
  const activePool = getPool();
  if (!activePool) {
    return { ok: false, status: 'not_configured' };
  }

  try {
    await activePool.query('SELECT 1');
    return { ok: true, status: 'connected' };
  } catch {
    return { ok: false, status: 'disconnected' };
  }
}

export async function closePool() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
