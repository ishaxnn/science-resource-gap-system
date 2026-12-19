import { Pool } from 'pg';
import fs from 'node:fs';
import { env } from '../config/env';

const isRemote = env.databaseUrl.includes('supabase.co') || env.databaseUrl.includes('sslmode=') || !env.databaseUrl.includes('localhost');
if (isRemote && env.nodeEnv === 'production' && !process.env.DATABASE_SSL_CA_PATH) {
  throw new Error('DATABASE_SSL_CA_PATH must point to the Supabase root certificate for verified production database TLS');
}
const ssl = isRemote
  ? {
      // Verify the remote server in every environment. Configure the Supabase
      // root CA with DATABASE_SSL_CA_PATH if it is not in the host trust store.
      rejectUnauthorized: true,
      ...(process.env.DATABASE_SSL_CA_PATH ? { ca: fs.readFileSync(process.env.DATABASE_SSL_CA_PATH, 'utf8') } : {}),
    }
  : undefined;
export const pool = new Pool({
  connectionString: env.databaseUrl,
  max: 20,
  ssl,
});

export async function inTransaction<T>(fn: (client: import('pg').PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
