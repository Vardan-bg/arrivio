import { createHash } from 'node:crypto';

import { sql } from '../db';

import { getPublicOccurrence, type AttendanceOccurrence } from './attendance';
import { ATTENDANCE_FEATURES, queueFeatureEnabled } from './attendance-entitlements';
import { getStaffRole } from './tickets';

export type FunnelStep = 'view' | 'start';
export type FunnelSource = 'event_page' | 'embed';

export type FunnelFailure = {
  ok: false;
  code: 'not_found' | 'forbidden' | 'premium_required' | 'invalid';
  error: string;
};

export type FunnelInput = {
  step?: string;
  sessionKey?: string;
  source?: string;
  locale?: string | null;
};

/** Store one deduplicated view/start for an anonymous browser session. */
export async function recordAttendanceFunnelStep(
  occurrenceId: string,
  input: FunnelInput,
  authenticated: boolean,
): Promise<{ ok: true } | FunnelFailure> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(occurrenceId)) {
    return { ok: false, code: 'not_found', error: 'Occurrence not found.' };
  }
  if (input.step !== 'view' && input.step !== 'start') {
    return { ok: false, code: 'invalid', error: 'Step must be view or start.' };
  }
  const sessionKey = typeof input.sessionKey === 'string' ? input.sessionKey.trim() : '';
  if (sessionKey.length < 8 || sessionKey.length > 128) {
    return { ok: false, code: 'invalid', error: 'A valid session key is required.' };
  }
  const source: FunnelSource = input.source === 'embed' ? 'embed' : 'event_page';
  const locale =
    typeof input.locale === 'string' && input.locale.length <= 12 ? input.locale : null;
  const occurrence = await getPublicOccurrence(occurrenceId);
  if (!occurrence) return { ok: false, code: 'not_found', error: 'Occurrence not found.' };
  if (!(await queueFeatureEnabled(occurrence.queueId, ATTENDANCE_FEATURES.funnel))) {
    return { ok: false, code: 'premium_required', error: 'The registration funnel is a Premium feature.' };
  }
  const sessionHash = createHash('sha256').update(sessionKey, 'utf8').digest('hex');
  await sql`
    insert into attendance_funnel_events (
      occurrence_id, step, session_hash, authenticated, locale, source
    ) values (${occurrenceId}, ${input.step}, ${sessionHash}, ${authenticated}, ${locale}, ${source})
    on conflict (occurrence_id, step, session_hash) do nothing`;
  return { ok: true };
}

export type AttendanceFunnel = {
  occurrence: AttendanceOccurrence;
  counts: {
    /** Distinct browser sessions that loaded the event page. */
    views: number;
    /** Distinct browser sessions that opened the registration form. */
    starts: number;
    registrations: number;
    attended: number;
  };
  rates: {
    startRate: number;
    registrationRate: number;
    attendanceRate: number;
  };
  /** First recorded client-side event; null when nothing was recorded yet. */
  instrumentedAt: string | null;
};

export type FunnelReport = { ok: true; funnel: AttendanceFunnel } | FunnelFailure;

export async function getAttendanceFunnel(
  occurrenceId: string,
  userId: string,
): Promise<FunnelReport> {
  const occurrence = await getPublicOccurrence(occurrenceId);
  if (!occurrence) return { ok: false, code: 'not_found', error: 'Occurrence not found.' };
  const role = await getStaffRole(occurrence.queueId, userId);
  if (!role || role === 'monitor') {
    return { ok: false, code: 'forbidden', error: 'Only the event owner or an operator can read the funnel.' };
  }
  if (!(await queueFeatureEnabled(occurrence.queueId, ATTENDANCE_FEATURES.funnel))) {
    return { ok: false, code: 'premium_required', error: 'The registration funnel is a Premium feature.' };
  }
  const [events] = await sql<
    { views: number | string; starts: number | string; first_at: Date | string | null }[]
  >`
    select count(*) filter (where step = 'view')::int as views,
      count(*) filter (where step = 'start')::int as starts,
      min(created_at) as first_at
    from attendance_funnel_events where occurrence_id = ${occurrenceId}`;
  const [registrations] = await sql<
    { total: number | string; attended: number | string }[]
  >`
    select count(*)::int as total,
      count(*) filter (where attendance_status in ('checked_in', 'checked_out'))::int as attended
    from attendance_registrations where occurrence_id = ${occurrenceId}`;
  const views = Number(events?.views ?? 0);
  const starts = Number(events?.starts ?? 0);
  const registered = Number(registrations?.total ?? 0);
  const attended = Number(registrations?.attended ?? 0);
  return {
    ok: true,
    funnel: {
      occurrence,
      counts: { views, starts, registrations: registered, attended },
      rates: {
        startRate: views > 0 ? starts / views : 0,
        registrationRate: starts > 0 ? registered / starts : 0,
        attendanceRate: registered > 0 ? attended / registered : 0,
      },
      instrumentedAt: events?.first_at ? new Date(events.first_at).toISOString() : null,
    },
  };
}
