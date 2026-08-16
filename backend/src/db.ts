import postgres from 'postgres';

import { config } from './config';

/**
 * Direct PostgreSQL connection (Supabase-hosted is fine). Uses service-level
 * credentials, so RLS is bypassed: every route MUST enforce authorization in
 * code. Never expose this connection string to the client.
 */
export const sql = postgres(config.databaseUrl, {
  max: 10,
  prepare: true,
});
