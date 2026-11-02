import { sql } from '../db';

import {
  getPublicOccurrence,
  getRegistration,
  type AttendanceOccurrence,
  type AttendanceRegistration,
} from './attendance';
import { ATTENDANCE_FEATURES, queueFeatureEnabled } from './attendance-entitlements';
import { getStaffRole } from './tickets';

/** Version recorded with every future-event consent grant. */
export const FEEDBACK_CONSENT_VERSION = 'attendance-future-events-v1';

export type AttendanceFeedback = {
  rating: number;
  comment: string | null;
  optInFuture: boolean;
  consentAt: string | null;
  consentPolicyVersion: string | null;
  consentUpdatedAt: string;
  updatedAt: string;
};

export type FeedbackFailureCode =
  | 'not_found'
  | 'forbidden'
  | 'premium_required'
  | 'not_eligible'
  | 'invalid'
  | 'no_next_event';

type Failure = { ok: false; code: FeedbackFailureCode; error: string };

type FeedbackRow = {
  rating: number | string;
  comment: string | null;
  opt_in_future: boolean;
  consent_at: Date | string | null;
  consent_policy_version: string | null;
  consent_updated_at: Date | string;
  updated_at: Date | string;
};

function mapFeedback(row: FeedbackRow): AttendanceFeedback {
  return {
    rating: Number(row.rating),
    comment: row.comment,
    optInFuture: row.opt_in_future,
    consentAt: row.consent_at ? new Date(row.consent_at).toISOString() : null,
    consentPolicyVersion: row.consent_policy_version,
    consentUpdatedAt: new Date(row.consent_updated_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function eligible(occurrence: AttendanceOccurrence, registration: AttendanceRegistration): boolean {
  return (
    occurrence.status !== 'cancelled' &&
    new Date(occurrence.endsAt).getTime() <= Date.now() &&
    registration.rsvpStatus !== 'cancelled' &&
    (registration.attendanceStatus === 'checked_in' ||
      registration.attendanceStatus === 'checked_out')
  );
}

export type FeedbackAccessResult =
  | {
      ok: true;
      occurrence: AttendanceOccurrence;
      registration: AttendanceRegistration;
      feedback: AttendanceFeedback | null;
      eligible: boolean;
    }
  | Failure;

export async function getRegistrationFeedback(
  registrationId: string,
  userId: string | null,
  manageToken?: string,
  locale?: string | null,
): Promise<FeedbackAccessResult> {
  const access = await getRegistration(registrationId, userId, manageToken, locale);
  if (!access.ok) return { ok: false, code: access.code, error: access.error };
  if (!(await queueFeatureEnabled(access.occurrence.queueId, ATTENDANCE_FEATURES.feedback))) {
    return {
      ok: true,
      occurrence: access.occurrence,
      registration: access.registration,
      feedback: null,
      eligible: false,
    };
  }
  const [row] = await sql<FeedbackRow[]>`
    select rating, comment, opt_in_future, consent_at, consent_policy_version,
      consent_updated_at, updated_at
    from attendance_feedback where registration_id = ${registrationId}`;
  return {
    ok: true,
    occurrence: access.occurrence,
    registration: access.registration,
    feedback: row ? mapFeedback(row) : null,
    eligible: eligible(access.occurrence, access.registration),
  };
}

export type FeedbackInput = {
  rating: number;
  comment?: string | null;
  optInFuture?: boolean;
};

export type SubmitFeedbackResult =
  | { ok: true; feedback: AttendanceFeedback; eligible: true }
  | Failure;

export async function submitRegistrationFeedback(
  registrationId: string,
  userId: string | null,
  manageToken: string | undefined,
  input: FeedbackInput,
): Promise<SubmitFeedbackResult> {
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
    return { ok: false, code: 'invalid', error: 'Rating must be a whole number from 1 to 5.' };
  }
  const comment = input.comment?.trim() ?? '';
  if (comment.length > 1000) {
    return { ok: false, code: 'invalid', error: 'The comment is longer than 1000 characters.' };
  }
  const optInFuture = input.optInFuture === true;
  const access = await getRegistration(registrationId, userId, manageToken);
  if (!access.ok) return { ok: false, code: access.code, error: access.error };
  if (!(await queueFeatureEnabled(access.occurrence.queueId, ATTENDANCE_FEATURES.feedback))) {
    return { ok: false, code: 'premium_required', error: 'Feedback is a Premium feature for this event.' };
  }
  if (!eligible(access.occurrence, access.registration)) {
    return {
      ok: false,
      code: 'not_eligible',
      error: 'Feedback is available only to checked-in guests after the event ends.',
    };
  }
  const consentAt = optInFuture ? new Date() : null;
  const consentSource = userId ? 'account' : 'guest_manage';
  const [row] = await sql<FeedbackRow[]>`
    insert into attendance_feedback (
      registration_id, occurrence_id, rating, comment, opt_in_future,
      consent_at, consent_source, consent_policy_version
    ) values (
      ${registrationId}, ${access.occurrence.id}, ${input.rating}, ${comment || null},
      ${optInFuture}, ${consentAt}, ${consentSource},
      ${optInFuture ? FEEDBACK_CONSENT_VERSION : null}
    )
    on conflict (registration_id) do update set
      rating = excluded.rating,
      comment = excluded.comment,
      opt_in_future = excluded.opt_in_future,
      consent_at = excluded.consent_at,
      consent_source = excluded.consent_source,
      consent_policy_version = excluded.consent_policy_version,
      consent_updated_at = now(),
      updated_at = now()
    returning rating, comment, opt_in_future, consent_at, consent_policy_version,
      consent_updated_at, updated_at`;
  return { ok: true, feedback: mapFeedback(row), eligible: true };
}

export type FeedbackComment = {
  rating: number;
  comment: string;
  guestName: string | null;
  createdAt: string;
};

export type FeedbackSummary = {
  count: number;
  average: number;
  optInCount: number;
  distribution: Record<'1' | '2' | '3' | '4' | '5', number>;
  comments: FeedbackComment[];
};

export type FeedbackSummaryResult =
  | { ok: true; occurrence: AttendanceOccurrence; summary: FeedbackSummary }
  | Failure;

export async function getOccurrenceFeedback(
  occurrenceId: string,
  userId: string,
): Promise<FeedbackSummaryResult> {
  const occurrence = await getPublicOccurrence(occurrenceId);
  if (!occurrence) return { ok: false, code: 'not_found', error: 'Occurrence not found.' };
  const role = await getStaffRole(occurrence.queueId, userId);
  if (!role || role === 'monitor') {
    return { ok: false, code: 'forbidden', error: 'Only the event owner or an operator can read feedback.' };
  }
  if (!(await queueFeatureEnabled(occurrence.queueId, ATTENDANCE_FEATURES.feedback))) {
    return { ok: false, code: 'premium_required', error: 'Feedback is a Premium feature for this event.' };
  }
  const [aggregate] = await sql<
    {
      count: number | string;
      average: number | string | null;
      opt_in: number | string;
      r1: number | string;
      r2: number | string;
      r3: number | string;
      r4: number | string;
      r5: number | string;
    }[]
  >`
    select count(*)::int as count, avg(rating)::float as average,
      count(*) filter (where opt_in_future)::int as opt_in,
      count(*) filter (where rating = 1)::int as r1,
      count(*) filter (where rating = 2)::int as r2,
      count(*) filter (where rating = 3)::int as r3,
      count(*) filter (where rating = 4)::int as r4,
      count(*) filter (where rating = 5)::int as r5
    from attendance_feedback where occurrence_id = ${occurrenceId}`;
  const commentRows = await sql<
    {
      rating: number | string;
      comment: string;
      guest_name: string | null;
      guest_email: string | null;
      first_name: string | null;
      last_name: string | null;
      created_at: Date | string;
    }[]
  >`
    select f.rating, f.comment, r.guest_name, r.guest_email,
      p.first_name, p.last_name, f.created_at
    from attendance_feedback f
    join attendance_registrations r on r.id = f.registration_id
    left join profiles p on p.id = r.user_id
    where f.occurrence_id = ${occurrenceId} and f.comment is not null and f.comment <> ''
    order by f.created_at desc limit 100`;
  return {
    ok: true,
    occurrence,
    summary: {
      count: Number(aggregate?.count ?? 0),
      average: Number(aggregate?.average ?? 0),
      optInCount: Number(aggregate?.opt_in ?? 0),
      distribution: {
        '1': Number(aggregate?.r1 ?? 0),
        '2': Number(aggregate?.r2 ?? 0),
        '3': Number(aggregate?.r3 ?? 0),
        '4': Number(aggregate?.r4 ?? 0),
        '5': Number(aggregate?.r5 ?? 0),
      },
      comments: commentRows.map((row) => ({
        rating: Number(row.rating),
        comment: row.comment,
        guestName:
          [
            row.guest_name,
            row.first_name && row.last_name ? `${row.first_name} ${row.last_name}` : row.first_name,
          ]
            .map((value) => value?.trim())
            .filter(Boolean)
            .join(' ') ||
          row.guest_email ||
          null,
        createdAt: new Date(row.created_at).toISOString(),
      })),
    },
  };
}

/** Next active date of the same queue after the supplied occurrence starts. */
export async function getNextOccurrenceAfter(
  occurrenceId: string,
  locale?: string | null,
): Promise<AttendanceOccurrence | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(occurrenceId)) {
    return null;
  }
  const [current] = await sql<{ queue_id: string }[]>`
    select queue_id from attendance_occurrences where id = ${occurrenceId}`;
  if (!current) return null;
  const [next] = await sql<{ id: string }[]>`
    select id from attendance_occurrences
    where queue_id = ${current.queue_id} and id <> ${occurrenceId}
      and status = 'active' and starts_at > now()
    order by starts_at asc limit 1`;
  return next ? getPublicOccurrence(next.id, locale) : null;
}

export type NextEventInvitationResult =
  | {
      ok: true;
      queued: number;
      eligible: number;
      skippedNoEmail: number;
      nextOccurrenceId: string;
    }
  | Failure;

/**
 * Explicit owner action: email the guests who opted in to future events about
 * the next active date. Consent is read from attendance_feedback; a withdrawn
 * opt-in is excluded. Dedupe allows one invitation per source date and guest.
 */
export async function inviteOptedInGuestsToNextEvent(
  occurrenceId: string,
  userId: string,
): Promise<NextEventInvitationResult> {
  const occurrence = await getPublicOccurrence(occurrenceId);
  if (!occurrence) return { ok: false, code: 'not_found', error: 'Occurrence not found.' };
  const role = await getStaffRole(occurrence.queueId, userId);
  if (!role || role === 'monitor') {
    return { ok: false, code: 'forbidden', error: 'Only the event owner or an operator can send invitations.' };
  }
  if (!(await queueFeatureEnabled(occurrence.queueId, ATTENDANCE_FEATURES.nextEventInvites))) {
    return { ok: false, code: 'premium_required', error: 'Next-event invitations are a Premium feature.' };
  }
  const [next] = await sql<
    { id: string; message_version: number; delivery_scope: string }[]
  >`
    select id, message_version, delivery_scope from attendance_occurrences
    where queue_id = ${occurrence.queueId} and id <> ${occurrenceId}
      and status = 'active' and starts_at > now()
    order by starts_at asc limit 1`;
  if (!next) {
    return { ok: false, code: 'no_next_event', error: 'There is no upcoming date to invite guests to.' };
  }
  const [source] = await sql<{ message_version: number; delivery_scope: string }[]>`
    select message_version, delivery_scope from attendance_occurrences
    where id = ${occurrenceId}`;
  const [counts] = await sql<{ eligible: number | string; no_email: number | string }[]>`
    select
      count(*) filter (where coalesce(r.guest_email, p.email) is not null)::int as eligible,
      count(*) filter (where coalesce(r.guest_email, p.email) is null)::int as no_email
    from attendance_feedback f
    join attendance_registrations r on r.id = f.registration_id
    left join profiles p on p.id = r.user_id
    where f.occurrence_id = ${occurrenceId}
      and f.opt_in_future and f.consent_at is not null and f.consent_policy_version is not null`;
  const inserted = await sql<{ id: string }[]>`
    insert into notifications (
      user_id, recipient_email, recipient_locale, type, channel, dedupe_key, data,
      attendance_registration_id, attendance_occurrence_id, occurrence_version,
      registration_version, scheduled_at, status, delivery_scope
    )
    select r.user_id, coalesce(r.guest_email, p.email),
      coalesce(p.locale, r.guest_locale, 'en'), 'attendance_next_event_invite', 'email',
      'next-event-invite:' || ${occurrenceId}::text || ':' || ${next.id}::text || ':' || r.id,
      jsonb_build_object(
        'type', 'attendance_next_event_invite',
        'sourceOccurrenceId', ${occurrenceId}::text,
        'nextOccurrenceId', ${next.id}::text,
        'queueId', ${occurrence.queueId}::text
      ),
      r.id, ${occurrenceId}::uuid, ${source?.message_version ?? 0}, r.message_version, now(),
      'scheduled', ${source?.delivery_scope ?? 'default'}
    from attendance_feedback f
    join attendance_registrations r on r.id = f.registration_id
    left join profiles p on p.id = r.user_id
    where f.occurrence_id = ${occurrenceId}
      and f.opt_in_future and f.consent_at is not null and f.consent_policy_version is not null
      and coalesce(r.guest_email, p.email) is not null
    on conflict (dedupe_key) do nothing
    returning id`;
  return {
    ok: true,
    queued: inserted.length,
    eligible: Number(counts?.eligible ?? 0),
    skippedNoEmail: Number(counts?.no_email ?? 0),
    nextOccurrenceId: next.id,
  };
}
