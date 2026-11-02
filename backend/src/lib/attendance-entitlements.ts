import { sql } from '../db';
import { hasFeature } from './entitlements';

/** Owner-plan feature flags introduced with the N8 attendance surface. */
export const ATTENDANCE_FEATURES = {
  import: 'attendance_import',
  feedback: 'attendance_feedback',
  funnel: 'attendance_funnel',
  nextEventInvites: 'attendance_next_event_invites',
  embed: 'attendance_embed',
} as const;

/** The plan that gates a queue's features belongs to the queue owner, not staff. */
export async function queueOwnerId(queueId: string): Promise<string | null> {
  const [row] = await sql<{ owner_id: string }[]>`
    select owner_id from queues where id = ${queueId}`;
  return row?.owner_id ?? null;
}

export async function queueFeatureEnabled(
  queueId: string,
  feature: string,
): Promise<boolean> {
  const ownerId = await queueOwnerId(queueId);
  if (!ownerId) return false;
  return hasFeature(ownerId, 'owner', feature);
}
