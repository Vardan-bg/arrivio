import type { TransactionSql } from 'postgres';
import { sql } from '../db';

export type CrispBotControl = { enabled: boolean; revision: string };

export async function ensureCrispBotControl(website: string) {
  await sql`insert into crisp_bot_settings (website_id) values (${website}) on conflict do nothing`;
}

/** Shared locks allow concurrent chats but serialize a global pause with sends. */
export async function lockCrispBotControl(tx: TransactionSql, website: string) {
  const [control] = await tx<CrispBotControl[]>`select enabled, revision from crisp_bot_settings
    where website_id = ${website} for share`;
  return control;
}

export async function getCrispBotControl(website: string) {
  await ensureCrispBotControl(website);
  const [control] = await sql<CrispBotControl[]>`select enabled, revision from crisp_bot_settings
    where website_id = ${website}`;
  return control;
}

export async function setCrispBotsEnabled(website: string, enabled: boolean) {
  await ensureCrispBotControl(website);
  return sql.begin(async (tx) => {
    await tx`select 1 from crisp_bot_settings where website_id = ${website} for update`;
    const [control] = await tx<CrispBotControl[]>`update crisp_bot_settings set
      revision = revision + case when enabled <> ${enabled} then 1 else 0 end,
      enabled = ${enabled}, updated_at = now() where website_id = ${website}
      returning enabled, revision`;
    if (!enabled) {
      // Keep dedupe markers, but never replay questions received before/during a pause.
      // In-flight sends hold the shared workspace lock through delivery reconciliation.
      await tx`update crisp_bot_events set status = 'suppressed', payload = null, response = null
        where website_id = ${website} and status in ('pending','processing','sending')`;
    }
    return control;
  });
}
