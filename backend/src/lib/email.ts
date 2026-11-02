import { config } from '../config';
import { sql } from '../db';
import { emailCopy, normalizeEmailLocale } from './email-copy';
import { EMAIL_LOGO_BASE64, EMAIL_LOGO_CID } from './email-logo';
import { renderEmail } from './email-layout';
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
 *     into a spam burst. Each attempt is recorded (success or failure) unless
 *     the mail sets `skipLog` (the account-deletion confirmation, whose whole
 *     point is to erase the mailbox); a missing `email_log` table fails open —
 *     mail must never break because the limiter cannot count.
 */

export function emailConfigured(): boolean {
  return config.email.provider === 'resend' && config.email.resendApiKey.length > 0;
}

const SANDBOX_SENDER_DOMAIN = 'resend.dev';

/** `"attnd.io <a@b>"` -> `"a@b"` (lowercased). */
export function senderAddress(from: string): string {
  const match = /<([^>]+)>/.exec(from);
  return (match?.[1] ?? from).trim().toLowerCase();
}

/** Resend's unverified sandbox sender can only deliver to the project owner. */
export function isSandboxSender(from: string = config.email.from): boolean {
  return senderAddress(from).endsWith(`@${SANDBOX_SENDER_DOMAIN}`);
}

/**
 * Sandbox delivery fallback. When `EMAIL_FROM` still uses `onboarding@resend.dev`
 * (no verified domain), Resend 403s every recipient except the account owner.
 * Redirect the message to `EMAIL_OWNER_ADDRESS` instead and keep the intended
 * recipient in the subject, so dev/staging flows are testable. A real
 * (verified-domain) sender and a missing owner address are never redirected.
 */
export function routeRecipient(
  rawTo: string,
): { to: string; redirectedFrom: string | null } {
  const to = rawTo.trim().toLowerCase();
  const owner = config.email.ownerAddress.trim().toLowerCase();
  if (
    !config.email.sandboxFallback ||
    !isSandboxSender() ||
    !to ||
    !owner ||
    to === owner
  ) {
    return { to, redirectedFrom: null };
  }
  return { to: owner, redirectedFrom: to };
}

export type Mail = {
  to: string | null;
  subject: string;
  html: string;
  /** Optional for older frozen outbox payloads; new templates include both formats. */
  text?: string;
  /** Send-log kind (rate limiting / diagnostics). */
  kind?: string;
  /**
   * Never write the recipient to `email_log`. Only for mail whose purpose is to
   * erase that mailbox (account deletion): the send log must not resurrect it.
   */
  skipLog?: boolean;
  /** Stable for retries of one immutable outbox email (provider retains it 24h). */
  idempotencyKey?: string;
};

export async function sendMail(mail: Mail): Promise<boolean> {
  return (await sendMailResult(mail)).status === 'sent';
}

export type MailResult =
  | { status: 'sent'; redirectedTo?: string }
  | { status: 'suppressed'; reason: 'provider_not_configured' | 'quiet_hours' | 'daily_limit' }
  | { status: 'failed'; reason: string; detail?: string };

/** Outboxes need the suppression reason in order to retry safely and show it to owners. */
export async function sendMailResult(
  mail: Mail,
  transaction?: TransactionSql,
): Promise<MailResult> {
  if (!emailConfigured()) return { status: 'suppressed', reason: 'provider_not_configured' };
  if (!mail.to) return { status: 'failed', reason: 'missing_recipient' };
  const { to, redirectedFrom } = routeRecipient(mail.to);
  if (!to) return { status: 'failed', reason: 'missing_recipient' };
  const subject = redirectedFrom ? `[test → ${redirectedFrom}] ${mail.subject}` : mail.subject;
  if (redirectedFrom) {
    console.info(`Email redirected to the sandbox owner: ${mail.kind ?? 'mail'} (was ${redirectedFrom})`);
  }
  if (quietHoursActive(new Date())) {
    console.warn(`Email suppressed (quiet hours): ${mail.kind ?? 'mail'}`);
    return { status: 'suppressed', reason: 'quiet_hours' };
  }
  const attempt = mail.skipLog
    ? null
    : await reserveAttempt(to, mail.kind ?? 'generic', transaction);
  if (attempt === false) {
    console.warn(`Email suppressed (daily limit): ${mail.kind ?? 'mail'} to ${to}`);
    return { status: 'suppressed', reason: 'daily_limit' };
  }
  let sent = false;
  let reason = 'provider_unavailable';
  let errorDetail: string | null = null;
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
        subject,
        html: mail.html,
        text: mail.text,
        ...(mail.html.includes(`cid:${EMAIL_LOGO_CID}`)
          ? {
              attachments: [
                {
                  filename: 'attndio-logo.png',
                  content: EMAIL_LOGO_BASE64,
                  content_type: 'image/png',
                  content_id: EMAIL_LOGO_CID,
                },
              ],
            }
          : {}),
      }),
    });
    sent = response.ok;
    reason = `provider_http_${response.status}`;
    if (!response.ok) {
      errorDetail = await providerErrorDetail(response);
      console.error(
        `Email send failed (HTTP ${response.status})${errorDetail ? `: ${errorDetail}` : ''}`,
      );
    }
  } catch (error) {
    errorDetail = error instanceof Error ? error.message : String(error);
    console.error('Email send failed', error);
  }
  // Best-effort: the limiter counts attempts (failures included) but a logging
  // problem must never block the send itself.
  try {
    const error = sent ? null : (errorDetail ?? reason).slice(0, 500);
    if (attempt) {
      if (transaction) {
        await transaction.savepoint(
          (tx) => tx`update email_log set sent = ${sent}, error = ${error} where id = ${attempt}`,
        );
      } else {
        await sql`update email_log set sent = ${sent}, error = ${error} where id = ${attempt}`;
      }
    }
  } catch (error) {
    // A database that predates `email_log.error` must still record the attempt
    // itself: retry with the oldest compatible shape, then give up quietly.
    if (attempt) {
      try {
        const write = (tx: TransactionSql) =>
          tx`update email_log set sent = ${sent} where id = ${attempt}`;
        await (transaction ? transaction.savepoint(write) : sql.begin(write));
      } catch (fallbackError) {
        console.warn('email_log write failed', error, fallbackError);
      }
    }
  }
  return sent
    ? { status: 'sent', ...(redirectedFrom ? { redirectedTo: to } : {}) }
    : { status: 'failed', reason, ...(errorDetail ? { detail: errorDetail } : {}) };
}

/** Resend returns `{ message, name }`; tolerate stubs and non-JSON responses. */
async function providerErrorDetail(response: Response): Promise<string | null> {
  try {
    const payload = (await response.json()) as { message?: unknown; name?: unknown };
    if (typeof payload?.message === 'string' && payload.message) return payload.message;
    if (typeof payload?.name === 'string' && payload.name) return payload.name;
  } catch {
    // No body (or not JSON): the HTTP status is all we have.
  }
  return null;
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

/** Keep the zone visible without combining Intl's incompatible style/field options. */
function timeZoneLabel(iso: string, timeZone: string, locale?: string | null): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return (
      new Intl.DateTimeFormat(normalizeEmailLocale(locale), { timeZone, timeZoneName: 'short' })
        .formatToParts(date)
        .find((part) => part.type === 'timeZoneName')?.value ?? ''
    );
  } catch {
    return 'UTC';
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
  // Include the end date too: an event may cross midnight or span several days.
  const sameDay =
    formatInZone(input.startsAt, input.timezone, 'en', { dateStyle: 'short' }) ===
    formatInZone(input.endsAt, input.timezone, 'en', { dateStyle: 'short' });
  const endLabel = sameDay
    ? end
    : formatInZone(input.endsAt, input.timezone, input.locale, {
        dateStyle: 'medium',
        timeStyle: 'short',
      });
  const zone = timeZoneLabel(input.startsAt, input.timezone, input.locale);
  const when = `${date} – ${endLabel}${zone ? ` (${zone})` : ''}`;
  const subject = copy.attendanceSubject({ event: input.eventName });
  return {
    to: input.to,
    subject,
    ...renderEmail({
      locale: input.locale,
      heading: copy.attendanceHeading,
      preview: subject,
      details: [
        { value: input.eventName, secondary: input.organizationName },
        { label: copy.attendanceWhen, value: when },
        { label: copy.attendanceWhere, value: input.location || copy.attendanceLocationFallback },
      ],
      codes: input.recoveryCode ? [{ label: copy.attendanceCode, value: input.recoveryCode }] : [],
      note: input.recoveryCode ? undefined : copy.attendanceNoCode,
      action: { url: input.eventUrl, label: copy.openEvent },
    }),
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
  const slot = input.slotStart
    ? formatInZone(input.slotStart, input.timezone, input.locale, {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : copy.bookingNoSlot;
  const zone = input.slotStart ? timeZoneLabel(input.slotStart, input.timezone, input.locale) : '';
  const when = `${slot}${zone ? ` (${zone})` : ''}`;
  const subject = copy.bookingSubject({ queue: input.queueName });
  return {
    to: input.to,
    subject,
    ...renderEmail({
      locale: input.locale,
      heading: copy.bookingHeading,
      preview: subject,
      details: [
        { value: input.queueName, secondary: input.organizationName },
        { label: copy.bookingWhen, value: when },
        ...(input.ticketNumber ? [{ label: copy.bookingTicket, value: input.ticketNumber }] : []),
      ],
      codes: input.confirmationCode
        ? [{ label: copy.bookingCode, value: input.confirmationCode }]
        : [],
      action: { url: input.queueUrl, label: copy.openBooking },
    }),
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
  const subject = copy.inviteSubject({ queue: input.queueName });
  return {
    to: input.to,
    subject,
    ...renderEmail({
      locale: input.locale,
      heading: copy.inviteHeading,
      preview: subject,
      paragraphs: [
        `${input.invitedByName ? copy.inviteInvitedBy({ name: input.invitedByName }) : copy.inviteInvited} ${copy.inviteToJoin} ${input.queueName}${input.organizationName ? ` (${input.organizationName})` : ''}.`,
      ],
      details: [{ value: input.queueName, secondary: input.organizationName }],
      action: { url: input.inviteUrl, label: copy.openInvitation },
      note: copy.inviteFooter,
    }),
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
  const subject = copy.monitorSubject({ queue: input.queueName });
  return {
    to: input.to,
    subject,
    ...renderEmail({
      locale: input.locale,
      heading: copy.monitorHeading,
      preview: subject,
      paragraphs: [`${copy.monitorSignInAt} ${input.queueName}:`],
      details: [{ label: copy.monitorEmailLabel, value: input.monitorEmail }],
      codes: [{ label: copy.monitorPasswordLabel, value: input.password }],
      action: { url: input.signInUrl, label: copy.openSignIn },
    }),
  };
}

export type PasswordResetInput = {
  to: string | null;
  locale?: string | null;
  resetUrl: string;
};

export function passwordResetEmail(input: PasswordResetInput): Mail {
  const copy = emailCopy(input.locale);
  return {
    to: input.to,
    subject: copy.passwordResetSubject,
    ...renderEmail({
      locale: input.locale,
      heading: copy.passwordResetHeading,
      preview: copy.passwordResetSubject,
      paragraphs: [copy.passwordResetBody],
      action: { url: input.resetUrl, label: copy.resetPassword },
      note: copy.passwordResetExpiry,
    }),
  };
}

export type PasswordChangedInput = {
  to: string | null;
  locale?: string | null;
};

export function passwordChangedEmail(input: PasswordChangedInput): Mail {
  const copy = emailCopy(input.locale);
  return {
    to: input.to,
    subject: copy.passwordChangedSubject,
    ...renderEmail({
      locale: input.locale,
      heading: copy.passwordChangedHeading,
      preview: copy.passwordChangedSubject,
      paragraphs: [copy.passwordChangedBody],
      note: copy.passwordChangedIgnore,
    }),
  };
}

export type AccountDeletedInput = {
  to: string | null;
  locale?: string | null;
  hadPaidSubscription: boolean;
};

export function accountDeletedEmail(input: AccountDeletedInput): Mail {
  const copy = emailCopy(input.locale);
  return {
    to: input.to,
    subject: copy.accountDeletedSubject,
    // The mailbox is being erased; the send log must not keep it.
    skipLog: true,
    ...renderEmail({
      locale: input.locale,
      heading: copy.accountDeletedHeading,
      preview: copy.accountDeletedSubject,
      paragraphs: [
        copy.accountDeletedBody,
        ...(input.hadPaidSubscription ? [copy.accountDeletedPaid] : []),
      ],
      note: copy.accountDeletedContact,
    }),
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
    subject: input.title ?? 'attnd.io',
    ...renderEmail({
      locale: input.locale,
      heading: input.title || 'attnd.io',
      preview: input.title || 'attnd.io',
      paragraphs: [input.content],
      action: input.url ? { url: input.url, label: copy.openApp } : undefined,
    }),
  };
}
