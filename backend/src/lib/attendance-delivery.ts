import { randomUUID } from 'node:crypto';
import type { TransactionSql } from 'postgres';
import { config } from '../config';
import { sql } from '../db';
import { decryptSecret, encryptSecret } from './attendance-secrets';
import { attendanceMessageCopy } from './attendance-message-copy';
import {
  attendanceConfirmationEmail,
  emailConfigured,
  formatInZone,
  notificationEmail,
  sendMailResult,
  type Mail,
} from './email';
import { emailCopy, normalizeEmailLocale } from './email-copy';
import { sendPush } from './notify';
import { resolveTranslationContent } from './translations';
import { webUrl } from './urls';

type Job = {
  id: string;
  type: string;
  channel: string;
  user_id: string | null;
  attendance_occurrence_id: string;
  attendance_registration_id: string | null;
  occurrence_version: number;
  registration_version: number;
  attempts: number;
  claim_token: string;
  payload_encrypted: string | null;
  delivery_started_at: Date | null;
  data: Record<string, unknown>;
};
type Context = {
  user_id: string | null;
  email: string | null;
  locale: string | null;
  starts_at: Date;
  ends_at: Date;
  timezone: string;
  occurrence_status: string;
  occurrence_version: number;
  registration_version: number;
  rsvp_status: string;
  attendance_status: string;
  translations: unknown;
  default_locale: string | null;
  organization_translations: unknown;
  organization_default_locale: string | null;
  recovery_code_encrypted: string | null;
  manage_token_encrypted: string | null;
  announcement_subject: string | null;
  announcement_message: string | null;
  announcement_queued_at: Date | null;
  next_occurrence_id?: string | null;
  next_starts_at?: Date | string | null;
  next_ends_at?: Date | string | null;
  next_timezone?: string | null;
  next_translations?: unknown;
  next_default_locale?: string | null;
  next_organization_translations?: unknown;
  next_organization_default_locale?: string | null;
};
type Prepared = { mail: Mail; title: string; content: string };
type Outcome = 'sent' | 'failed' | 'suppressed' | 'cancelled';

export function attendanceRetryMinutes(attempt: number): number {
  return Math.min(60, 2 ** Math.max(0, attempt - 1));
}

async function loadContext(job: Job, tx: TransactionSql): Promise<Context | undefined> {
  const announcementId = typeof job.data.announcementId === 'string' ? job.data.announcementId : '';
  if (job.type === 'attendance_announcement_test' && !job.attendance_registration_id) {
    const [context] = await tx<Context[]>`select a.created_by as user_id, p.email, p.locale,
      ao.starts_at, ao.ends_at, ao.timezone, ao.status as occurrence_status, ao.message_version as occurrence_version,
      0 as registration_version, 'going'::text as rsvp_status, 'not_checked_in'::text as attendance_status,
      null::text as recovery_code_encrypted, null::text as manage_token_encrypted,
      q.translations, q.default_locale, q.organization_translations, q.organization_default_locale,
      a.subject as announcement_subject, a.message as announcement_message, a.queued_at as announcement_queued_at
      from attendance_announcements a join attendance_occurrences ao on ao.id = a.occurrence_id
      join queues_with_content q on q.id = ao.queue_id join profiles p on p.id = a.created_by
      where a.id::text = ${announcementId} and ao.id = ${job.attendance_occurrence_id}
        and a.created_by = ${job.user_id} and q.owner_id = a.created_by`;
    return context;
  }
  const nextOccurrenceId =
    typeof job.data.nextOccurrenceId === 'string' ? job.data.nextOccurrenceId : null;
  const [row] = await tx<Context[]>`
    select r.user_id, coalesce(p.email, r.guest_email) as email, coalesce(p.locale, r.guest_locale) as locale,
      ao.starts_at, ao.ends_at, ao.timezone, ao.status as occurrence_status,
      ao.message_version as occurrence_version, r.message_version as registration_version,
      r.rsvp_status, r.attendance_status, r.recovery_code_encrypted, r.manage_token_encrypted,
      q.translations, q.default_locale, q.organization_translations, q.organization_default_locale,
      a.subject as announcement_subject, a.message as announcement_message, a.queued_at as announcement_queued_at,
      nao.id as next_occurrence_id, nao.starts_at as next_starts_at, nao.ends_at as next_ends_at,
      nao.timezone as next_timezone, nq.translations as next_translations,
      nq.default_locale as next_default_locale,
      nq.organization_translations as next_organization_translations,
      nq.organization_default_locale as next_organization_default_locale
    from attendance_registrations r
    join attendance_occurrences ao on ao.id = r.occurrence_id
    join queues_with_content q on q.id = ao.queue_id
    left join profiles p on p.id = r.user_id
    left join attendance_occurrences nao on nao.id = ${nextOccurrenceId}::uuid
    left join queues_with_content nq on nq.id = nao.queue_id
    left join attendance_announcements a on a.id::text = ${announcementId} and a.occurrence_id = ao.id
    where r.id = ${job.attendance_registration_id} and ao.id = ${job.attendance_occurrence_id}`;
  return row;
}

function prepare(job: Job, ctx: Context): Prepared {
  const locale = normalizeEmailLocale(ctx.locale);
  const copy = emailCopy(locale);
  const text = attendanceMessageCopy(locale);
  const event = resolveTranslationContent(ctx.translations, locale, ctx.default_locale);
  const org = resolveTranslationContent(
    ctx.organization_translations,
    locale,
    ctx.organization_default_locale,
  );
  const eventName = event.name ?? copy.eventFallback;
  const when = (date: Date | string, zone = ctx.timezone) =>
    formatInZone(new Date(date).toISOString(), zone, locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  const recoveryCode = decryptSecret(ctx.recovery_code_encrypted);
  const token = !ctx.user_id ? decryptSecret(ctx.manage_token_encrypted) : null;
  const query = new URLSearchParams();
  if (job.attendance_registration_id && (ctx.user_id || token))
    query.set('registrationId', job.attendance_registration_id);
  if (token) query.set('manageToken', token);
  const url =
    webUrl(locale, `/events/${job.attendance_occurrence_id}`) + (query.size ? `?${query}` : '');
  const location = [event.address, event.city, event.country].filter(Boolean).join(', ');
  const state =
    ctx.rsvp_status === 'going'
      ? text.going
      : ctx.rsvp_status === 'waitlisted'
        ? text.waitlisted
        : text.maybe;
  let title: string;
  let content: string;
  if (
    job.type === 'attendance_next_event_invite' &&
    ctx.next_occurrence_id &&
    ctx.next_starts_at
  ) {
    const nextEvent = resolveTranslationContent(
      ctx.next_translations,
      locale,
      ctx.next_default_locale ?? null,
    );
    const nextOrg = resolveTranslationContent(
      ctx.next_organization_translations,
      locale,
      ctx.next_organization_default_locale ?? null,
    );
    const nextEventName = nextEvent.name ?? copy.eventFallback;
    const nextLocation = [nextEvent.address, nextEvent.city, nextEvent.country]
      .filter(Boolean)
      .join(', ');
    title = `${text.nextInvite}: ${nextEventName}`;
    content = `${text.nextInviteBody} ${nextOrg.name ? `${nextOrg.name} · ` : ''}${nextEventName} — ${when(ctx.next_starts_at, ctx.next_timezone ?? ctx.timezone)}.${nextLocation ? ` ${nextLocation}.` : ''}`;
    const url = webUrl(locale, `/events/${ctx.next_occurrence_id}`);
    return {
      title,
      content,
      mail: notificationEmail({ to: ctx.email ?? '', locale, title, content, url }),
    };
  }
  if (job.type === 'attendance_confirmation' && ctx.rsvp_status === 'going') {
    const mail = attendanceConfirmationEmail({
      to: ctx.email,
      locale,
      eventName,
      organizationName: org.name ?? '',
      startsAt: ctx.starts_at.toISOString(),
      endsAt: ctx.ends_at.toISOString(),
      timezone: ctx.timezone,
      location,
      recoveryCode: recoveryCode ?? undefined,
      eventUrl: url,
    });
    return { mail, title: mail.subject, content: `${when(ctx.starts_at)}. ${state}` };
  }
  if (['attendance_announcement', 'attendance_announcement_test'].includes(job.type)) {
    const isTest = job.type === 'attendance_announcement_test';
    title = `${isTest ? `[${text.test}] ` : ''}${ctx.announcement_subject ?? text.changed}`;
    content = `${ctx.announcement_message ?? ''}\n\n${eventName} · ${when(ctx.starts_at)}.${isTest ? `\n${text.testHint}` : ''}`;
  } else if (job.type === 'occurrence_cancelled') {
    title = copy.occurrenceCancelledTitle({ event: eventName });
    content = copy.occurrenceCancelledContent({ event: eventName, when: when(ctx.starts_at) });
  } else if (job.type === 'waitlist_promoted') {
    title = copy.promotedTitle({ event: eventName });
    content = copy.promotedContent({ event: eventName, when: when(ctx.starts_at) });
  } else if (job.type === 'occurrence_updated') {
    title = `${text.changed}: ${eventName}`;
    const previous =
      typeof job.data.previousStartsAt === 'string' ? job.data.previousStartsAt : null;
    content = `${previous ? `${text.previous}: ${when(previous, typeof job.data.previousTimezone === 'string' ? job.data.previousTimezone : ctx.timezone)}. ` : ''}${text.now}: ${when(ctx.starts_at)}. ${state}`;
  } else if (job.type === 'attendance_import_invite') {
    title = `${text.invite}: ${eventName}`;
    content = `${text.inviteBody} ${when(ctx.starts_at)}. ${state}`;
  } else {
    title =
      job.type === 'attendance_reminder'
        ? `${text.reminder}: ${eventName}`
        : `${eventName}: ${state}`;
    content = `${when(ctx.starts_at)}. ${state}`;
  }
  content += `${location ? ` ${location}.` : ''} ${text.manage}`;
  if (
    ctx.rsvp_status === 'going' &&
    !['occurrence_cancelled', 'attendance_announcement', 'attendance_announcement_test'].includes(
      job.type,
    ) &&
    recoveryCode
  )
    content += ` ${copy.attendanceCode} ${recoveryCode}`;
  return {
    title,
    content,
    mail: notificationEmail({ to: ctx.email ?? '', locale, title, content, url }),
  };
}

function valid(job: Job, ctx: Context, now: Date): boolean {
  if (job.type === 'attendance_announcement_test')
    return (
      ctx.user_id === job.user_id &&
      !!ctx.announcement_subject &&
      ctx.occurrence_status === 'active' &&
      ctx.ends_at > now &&
      job.occurrence_version === ctx.occurrence_version
    );
  if (job.registration_version !== ctx.registration_version) return false;
  if (job.type === 'occurrence_cancelled') return ctx.occurrence_status === 'cancelled';
  if (
    ctx.occurrence_status === 'cancelled' ||
    !['going', 'maybe', 'waitlisted'].includes(ctx.rsvp_status)
  )
    return false;
  if (job.type === 'attendance_next_event_invite') {
    return (
      !!ctx.next_occurrence_id &&
      !!ctx.next_starts_at &&
      new Date(ctx.next_starts_at).getTime() > now.getTime()
    );
  }
  if (job.type === 'attendance_reminder')
    return (
      job.occurrence_version === ctx.occurrence_version &&
      ctx.rsvp_status === 'going' &&
      ctx.starts_at > now &&
      ctx.attendance_status === 'not_checked_in'
    );
  if (job.type === 'attendance_announcement')
    return (
      !!ctx.announcement_queued_at &&
      job.occurrence_version === ctx.occurrence_version &&
      ctx.ends_at > now
    );
  return ctx.ends_at > now;
}

async function claim(now: Date): Promise<Job | undefined> {
  const claimToken = randomUUID();
  const [row] = await sql<Job[]>`
    update notifications n set status = 'sending', claim_token = ${claimToken}, claimed_at = ${now}
    where n.id = (
      select id from notifications where attendance_occurrence_id is not null
        and (delivery_scope = ${config.jobScope} or (${config.jobScope} = 'dev' and delivery_scope = 'default'))
        and scheduled_at <= ${now} and (next_attempt_at is null or next_attempt_at <= ${now})
        and (status in ('scheduled','suppressed') or (status = 'failed' and attempts < 8 and next_attempt_at is not null)
          or (status = 'sending' and claimed_at < ${new Date(now.getTime() - 300_000)}))
      order by scheduled_at, id for update skip locked limit 1
    ) returning n.*`;
  // jsonb read through this client can arrive as a JSON string (double-encoded
  // writes). Normalize before routing reads `data.announcementId` etc.
  if (row && typeof row.data === 'string') {
    try {
      row.data = JSON.parse(row.data) as Record<string, unknown>;
    } catch {
      row.data = {};
    }
  }
  return row;
}

async function deliver(job: Job, now: Date): Promise<Outcome> {
  // Freeze the exact provider request before any network call. Stable payload
  // plus the job id makes retries idempotent, including a lost provider response.
  if (!job.payload_encrypted) {
    const frozen = await sql.begin(async (tx) => {
      const ctx = await loadContext(job, tx);
      if (!ctx) return null;
      const result = prepare(job, ctx);
      return encryptSecret(JSON.stringify(result));
    });
    if (frozen) {
      await sql`update notifications set payload_encrypted = ${frozen} where id = ${job.id} and claim_token = ${job.claim_token}`;
      job.payload_encrypted = frozen;
    }
  }
  if (!job.delivery_started_at) {
    await sql`update notifications set delivery_started_at = ${now}
      where id = ${job.id} and claim_token = ${job.claim_token} and status = 'sending'`;
    job.delivery_started_at = now;
  }
  return sql.begin(async (tx): Promise<Outcome> => {
    // All registration mutations take this lock; the occurrence row lock also
    // orders schedule edits/cancellation. Provider calls have a 10s timeout.
    await tx`select pg_advisory_xact_lock(hashtextextended(${job.attendance_occurrence_id}, 0))`;
    await tx`select id from attendance_occurrences where id = ${job.attendance_occurrence_id} for share`;
    const [current] = await tx<
      { status: string; claim_token: string | null }[]
    >`select status, claim_token from notifications where id = ${job.id}`;
    if (!current || current.status !== 'sending' || current.claim_token !== job.claim_token)
      return 'cancelled';
    const ctx = await loadContext(job, tx);
    if (!ctx || !valid(job, ctx, now)) {
      await tx`update notifications set status = 'cancelled', sent_error = 'registration_or_occurrence_changed' where id = ${job.id}`;
      return 'cancelled';
    }
    const raw = decryptSecret(job.payload_encrypted);
    if (!raw) throw new Error('Unreadable attendance message');
    const prepared = JSON.parse(raw) as Prepared;
    if (
      job.delivery_started_at &&
      now.getTime() - new Date(job.delivery_started_at).getTime() >= 23 * 3_600_000
    ) {
      await tx`update notifications set status = 'failed', sent_error = 'retry_window_expired', next_attempt_at = null, attempts = 8 where id = ${job.id}`;
      return 'failed';
    }
    let outcome: Outcome;
    let reason: string | null = null;
    const tokens =
      job.channel === 'push' && ctx.user_id
        ? await tx<
            { token: string }[]
          >`select token from device_tokens where user_id = ${ctx.user_id}`
        : [];
    if (tokens.length > 0) {
      const errors = await Promise.all(
        tokens.map(({ token }) =>
          sendPush({
            token,
            title: prepared.title,
            body: prepared.content,
            data: job.data,
            collapseId: `attendance:${job.id}`,
            tag: `attendance:${job.id}`,
          }),
        ),
      );
      outcome = errors.every((e) => !e) ? 'sent' : 'failed';
      reason = outcome === 'failed' ? 'push_delivery_failed' : null;
    } else if (!emailConfigured()) {
      outcome = 'suppressed';
      reason = 'provider_not_configured';
    } else {
      const result = await sendMailResult(
        {
          ...prepared.mail,
          kind: job.type,
          idempotencyKey: `attendance/${job.id}`,
        },
        tx,
      );
      outcome = result.status;
      reason = result.status === 'sent' ? null : result.reason;
    }
    const attempts = job.attempts + (outcome === 'suppressed' ? 0 : 1);
    const retry =
      outcome === 'suppressed'
        ? new Date(now.getTime() + 3_600_000)
        : outcome === 'failed' && attempts < 8
          ? new Date(now.getTime() + attendanceRetryMinutes(attempts) * 60_000)
          : null;
    await tx`update notifications set status = ${outcome}, title = ${prepared.title}, content = ${prepared.content},
      sent_error = ${reason}, attempts = ${attempts}, next_attempt_at = ${retry},
      delivery_started_at = case when ${outcome} = 'suppressed' and ${job.attempts} = 0 then null else delivery_started_at end,
      dispatched_at = ${now}, sent_at = case when ${outcome} = 'sent' then ${now} else sent_at end,
      claim_token = null, claimed_at = null
      where id = ${job.id} and claim_token = ${job.claim_token}`;
    return outcome;
  });
}

/** Safe with multiple workers. No provider calls occur during enqueue/domain writes. */
export async function dispatchAttendancePending(now = new Date(), limit = 50) {
  const result = { sent: 0, failed: 0, suppressed: 0, cancelled: 0 };
  for (let i = 0; i < limit; i++) {
    const job = await claim(now);
    if (!job) break;
    try {
      result[await deliver(job, now)]++;
    } catch {
      const attempts = job.attempts + 1;
      await sql`update notifications set status = 'failed', sent_error = 'delivery_error', attempts = ${attempts},
        next_attempt_at = ${attempts < 8 ? new Date(now.getTime() + attendanceRetryMinutes(attempts) * 60_000) : null},
        claim_token = null, claimed_at = null where id = ${job.id} and claim_token = ${job.claim_token} and status = 'sending'`;
      result.failed++;
    }
  }
  return result;
}
