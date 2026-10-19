import { config } from '../config';
import { sql } from '../db';
import { emailCopy, normalizeEmailLocale } from './email-copy';
import type { TransactionSql } from 'postgres';

/**
 * Transactional email (Resend). One sender for every flow: attendance
 * confirmations, booking confirmations, operator invitations, monitor
 * credentials, notification-outbox emails and lifecycle cancellations.
 *
 * Sending is best-effort and never throws: callers `void` the promise and the
 * business operation must not fail because a mail provider is down. When no
 * provider is configured (`EMAIL_PROVIDER=none` or a missing key) every send is
 * a silent no-op, so dev/CI need no Resend key.
 *
 * Every send passes one gate before the provider call:
 *   - quiet hours (`EMAIL_QUIET_HOURS`, UTC) — nothing goes out inside the
 *     window (default off);
 *   - a per-recipient rolling-24h cap (`EMAIL_DAILY_LIMIT`, 0 = off) counted
 *     from `email_log`, so an erroneous loop or a bulk fan-out cannot turn
 *     into a spam burst. Each attempt is recorded (success or failure); a
 *     missing `email_log` table fails open — mail must never break because
 *     the limiter cannot count.
 */

export function emailConfigured(): boolean {
  return config.email.provider === 'resend' && config.email.resendApiKey.length > 0;
}

export type Mail = {
  to: string | null;
  subject: string;
  html: string;
  /** Send-log kind (rate limiting / diagnostics). */
  kind?: string;
  /** Stable for retries of one immutable outbox email (provider retains it 24h). */
  idempotencyKey?: string;
};

export async function sendMail(mail: Mail): Promise<boolean> {
  return (await sendMailResult(mail)).status === 'sent';
}

export type MailResult =
  | { status: 'sent' }
  | { status: 'suppressed'; reason: 'provider_not_configured' | 'quiet_hours' | 'daily_limit' }
  | { status: 'failed'; reason: string };

/** Outboxes need the suppression reason in order to retry safely and show it to owners. */
export async function sendMailResult(
  mail: Mail,
  transaction?: TransactionSql,
): Promise<MailResult> {
  if (!emailConfigured()) return { status: 'suppressed', reason: 'provider_not_configured' };
  if (!mail.to) return { status: 'failed', reason: 'missing_recipient' };
  const to = mail.to.trim().toLowerCase();
  if (!to) return { status: 'failed', reason: 'missing_recipient' };
  if (quietHoursActive(new Date())) {
    console.warn(`Email suppressed (quiet hours): ${mail.kind ?? 'mail'}`);
    return { status: 'suppressed', reason: 'quiet_hours' };
  }
  const attempt = await reserveAttempt(to, mail.kind ?? 'generic', transaction);
  if (attempt === false) {
    console.warn(`Email suppressed (daily limit): ${mail.kind ?? 'mail'} to ${to}`);
    return { status: 'suppressed', reason: 'daily_limit' };
  }
  let sent = false;
  let reason = 'provider_unavailable';
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: `Bearer ${config.email.resendApiKey}`,
        'Content-Type': 'application/json',
        ...(mail.idempotencyKey ? { 'Idempotency-Key': mail.idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from: config.email.from,
        to: [to],
        subject: mail.subject,
        html: mail.html,
      }),
    });
    sent = response.ok;
    reason = `provider_http_${response.status}`;
    if (!response.ok) {
      console.error(`Email send failed (HTTP ${response.status})`);
    }
  } catch (error) {
    console.error('Email send failed', error);
  }
  // Best-effort: the limiter counts attempts (failures included) but a logging
  // problem must never block the send itself.
  try {
    if (attempt) {
      if (transaction) {
        await transaction.savepoint(
          (tx) => tx`update email_log set sent = ${sent} where id = ${attempt}`,
        );
      } else {
        await sql`update email_log set sent = ${sent} where id = ${attempt}`;
      }
    }
  } catch (error) {
    console.warn('email_log write failed', error);
  }
  return sent ? { status: 'sent' } : { status: 'failed', reason };
}

/**
 * Quiet hours (UTC). `spec` is "H1-H2" (24h, wraps midnight, e.g. "22-8").
 * Invalid/empty specs mean "always allowed".
 */
export function quietHoursActive(now: Date, spec = config.email.quietHours): boolean {
  const match = /^(\d{1,2})-(\d{1,2})$/.exec(spec.trim());
  if (!match) return false;
  const start = Number(match[1]);
  const end = Number(match[2]);
  if (start > 23 || end > 23 || start === end) return false;
  const hour = now.getUTCHours();
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

/** Reserve before sending, under a recipient lock, so concurrent sends count too.
 * null means logging is unavailable (fail open); false means the cap was hit. */
async function reserveAttempt(
  to: string,
  kind: string,
  transaction?: TransactionSql,
): Promise<string | false | null> {
  const limit = config.email.dailyLimit;
  const reserve = async (tx: TransactionSql): Promise<string | false> => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${`email:${to}`}, 0))`;
    if (Number.isFinite(limit) && limit > 0) {
      const rows = await tx<{ count: number }[]>`
          select count(*)::int as count from email_log
          where to_address = ${to} and created_at > now() - interval '24 hours'`;
      if (Number(rows[0]?.count ?? 0) >= limit) return false;
    }
    const [attempt] = await tx<{ id: string }[]>`
        insert into email_log (to_address, kind, sent)
        values (${to}, ${kind}, false) returning id`;
    return attempt.id;
  };
  try {
    // Outbox workers already own a connection. A nested pool reservation can
    // deadlock when concurrent workers fill the pool while waiting on a lock.
    return transaction ? await transaction.savepoint(reserve) : await sql.begin(reserve);
  } catch (error) {
    console.warn('email_log reservation failed', error);
    return null;
  }
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>'"]/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        "'": '&#39;',
        '"': '&quot;',
      })[character] ?? character,
  );
}

function link(url: string, label: string): string {
  return `<p><a href="${escapeHtml(url)}">${escapeHtml(label)}</a></p>`;
}

/** Format an instant in the entity's timezone (falls back to UTC), in the
 *  recipient's locale (falls back to en-US for anything Intl rejects). */
export function formatInZone(
  iso: string,
  timeZone: string,
  locale: string | null | undefined,
  options: Intl.DateTimeFormatOptions,
): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const lang = normalizeEmailLocale(locale);
  try {
    return new Intl.DateTimeFormat(lang, { ...options, timeZone }).format(date);
  } catch {
    try {
      return new Intl.DateTimeFormat(lang, { ...options, timeZone: 'UTC' }).format(date);
    } catch {
      return new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(date);
    }
  }
}

export type AttendanceConfirmationInput = {
  to: string | null;
  /** Recipient locale (`profiles.locale`, or the public page locale for guests). */
  locale?: string | null;
  eventName: string;
  organizationName: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  location: string;
  recoveryCode?: string;
  eventUrl: string;
};

export function attendanceConfirmationEmail(input: AttendanceConfirmationInput): Mail {
  const copy = emailCopy(input.locale);
  const date = formatInZone(input.startsAt, input.timezone, input.locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const end = formatInZone(input.endsAt, input.timezone, input.locale, {
    hour: '2-digit',
    minute: '2-digit',
  });
  const recoveryCode = input.recoveryCode ?? copy.attendanceNoCode;
  return {
    to: input.to,
    subject: copy.attendanceSubject({ event: input.eventName }),
    html: `
      <h2>${escapeHtml(copy.attendanceHeading)}</h2>
      <p><strong>${escapeHtml(input.eventName)}</strong><br>${escapeHtml(input.organizationName)}</p>
      <p>${escapeHtml(date)} – ${escapeHtml(end)}<br>${escapeHtml(input.location || copy.attendanceLocationFallback)}</p>
      <p>${escapeHtml(copy.attendanceCode)} <strong>${escapeHtml(recoveryCode)}</strong></p>
      ${link(input.eventUrl, copy.openEvent)}
    `,
  };
}

export async function sendAttendanceConfirmation(
  input: AttendanceConfirmationInput,
): Promise<void> {
  await sendMail({ ...attendanceConfirmationEmail(input), kind: 'attendance_confirmation' });
}

export type BookingConfirmationInput = {
  to: string | null;
  /** Recipient locale (`profiles.locale`). */
  locale?: string | null;
  queueName: string;
  organizationName: string | null;
  slotStart: string | null;
  ticketNumber: string | null;
  confirmationCode: string | null;
  timezone: string;
  queueUrl: string;
};

export function bookingConfirmationEmail(input: BookingConfirmationInput): Mail {
  const copy = emailCopy(input.locale);
  const when = input.slotStart
    ? formatInZone(input.slotStart, input.timezone, input.locale, {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : copy.bookingNoSlot;
  return {
    to: input.to,
    subject: copy.bookingSubject({ queue: input.queueName }),
    html: `
      <h2>${escapeHtml(copy.bookingHeading)}</h2>
      <p><strong>${escapeHtml(input.queueName)}</strong>${input.organizationName ? `<br>${escapeHtml(input.organizationName)}` : ''}</p>
      <p>${escapeHtml(copy.bookingWhen)} <strong>${escapeHtml(when)}</strong></p>
      ${input.ticketNumber ? `<p>${escapeHtml(copy.bookingTicket)} <strong>${escapeHtml(input.ticketNumber)}</strong></p>` : ''}
      ${input.confirmationCode ? `<p>${escapeHtml(copy.bookingCode)} <strong>${escapeHtml(input.confirmationCode)}</strong></p>` : ''}
      ${link(input.queueUrl, copy.openBooking)}
    `,
  };
}

export type OperatorInvitationInput = {
  to: string;
  /** Recipient locale (`profiles.locale`). */
  locale?: string | null;
  queueName: string;
  organizationName: string | null;
  invitedByName: string | null;
  inviteUrl: string;
};

export function operatorInvitationEmail(input: OperatorInvitationInput): Mail {
  const copy = emailCopy(input.locale);
  return {
    to: input.to,
    subject: copy.inviteSubject({ queue: input.queueName }),
    html: `
      <h2>${escapeHtml(copy.inviteHeading)}</h2>
      <p>${input.invitedByName ? `${escapeHtml(copy.inviteInvitedBy({ name: input.invitedByName }))}` : escapeHtml(copy.inviteInvited)} ${escapeHtml(copy.inviteToJoin)} <strong>${escapeHtml(input.queueName)}</strong>${input.organizationName ? ` (${escapeHtml(input.organizationName)})` : ''}.</p>
      ${link(input.inviteUrl, copy.openInvitation)}
      <p>${escapeHtml(copy.inviteFooter)}</p>
    `,
  };
}

export type MonitorCredentialsInput = {
  to: string | null;
  /** Recipient locale (`profiles.locale` of the queue owner). */
  locale?: string | null;
  queueName: string;
  monitorEmail: string;
  password: string;
  signInUrl: string;
};

export function monitorCredentialsEmail(input: MonitorCredentialsInput): Mail {
  const copy = emailCopy(input.locale);
  return {
    to: input.to,
    subject: copy.monitorSubject({ queue: input.queueName }),
    html: `
      <h2>${escapeHtml(copy.monitorHeading)}</h2>
      <p>${escapeHtml(copy.monitorSignInAt)} <strong>${escapeHtml(input.queueName)}</strong>:</p>
      <p>${escapeHtml(copy.monitorEmailLabel)} <strong>${escapeHtml(input.monitorEmail)}</strong><br>${escapeHtml(copy.monitorPasswordLabel)} <strong>${escapeHtml(input.password)}</strong></p>
      ${link(input.signInUrl, copy.openSignIn)}
    `,
  };
}

export type NotificationEmailInput = {
  to: string;
  /** Recipient locale (`profiles.locale`); the title/content are built in the
   *  same language by the enqueue site. */
  locale?: string | null;
  title: string | null;
  content: string;
  url?: string | null;
};

export function notificationEmail(input: NotificationEmailInput): Mail {
  const copy = emailCopy(input.locale);
  return {
    to: input.to,
    subject: input.title ?? 'Arrivio',
    html: `
      ${input.title ? `<h2>${escapeHtml(input.title)}</h2>` : ''}
      <p>${escapeHtml(input.content).replace(/\r?\n/g, '<br>')}</p>
      ${input.url ? link(input.url, copy.openArrivio) : ''}
    `,
  };
}
