import { config } from '../config';

/**
 * Transactional email (Resend). One sender for every flow: attendance
 * confirmations, booking confirmations, operator invitations, monitor
 * credentials and notification-outbox emails.
 *
 * Sending is best-effort and never throws: callers `void` the promise and the
 * business operation must not fail because a mail provider is down. When no
 * provider is configured (`EMAIL_PROVIDER=none` or a missing key) every send is
 * a silent no-op, so dev/CI need no Resend key.
 */

export function emailConfigured(): boolean {
  return config.email.provider === 'resend' && config.email.resendApiKey.length > 0;
}

export type Mail = {
  to: string | null;
  subject: string;
  html: string;
};

export async function sendMail(mail: Mail): Promise<boolean> {
  if (!mail.to || !emailConfigured()) return false;
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.email.resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: config.email.from,
        to: [mail.to],
        subject: mail.subject,
        html: mail.html,
      }),
    });
    if (!response.ok) {
      console.error(`Email send failed (HTTP ${response.status})`);
      return false;
    }
    return true;
  } catch (error) {
    console.error('Email send failed', error);
    return false;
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

/** Format an instant in the queue's timezone (falls back to UTC). */
function formatInZone(iso: string, timeZone: string, options: Intl.DateTimeFormatOptions): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('en-US', { ...options, timeZone }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(date);
  }
}

export type AttendanceConfirmationInput = {
  to: string | null;
  eventName: string;
  organizationName: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  location: string;
  recoveryCode?: string;
  eventUrl: string;
};

export function attendanceConfirmationEmail(
  input: AttendanceConfirmationInput,
): Mail {
  const date = formatInZone(input.startsAt, input.timezone, { dateStyle: 'medium', timeStyle: 'short' });
  const end = formatInZone(input.endsAt, input.timezone, { hour: '2-digit', minute: '2-digit' });
  const recoveryCode = input.recoveryCode ?? 'Available from the event confirmation screen';
  return {
    to: input.to,
    subject: `Registration confirmed: ${input.eventName}`,
    html: `
      <h2>Registration confirmed</h2>
      <p><strong>${escapeHtml(input.eventName)}</strong><br>${escapeHtml(input.organizationName)}</p>
      <p>${escapeHtml(date)} – ${escapeHtml(end)}<br>${escapeHtml(input.location || 'Location provided by organizer')}</p>
      <p>Check-in code: <strong>${escapeHtml(recoveryCode)}</strong></p>
      ${link(input.eventUrl, 'Open event details')}
    `,
  };
}

export async function sendAttendanceConfirmation(
  input: AttendanceConfirmationInput,
): Promise<void> {
  await sendMail(attendanceConfirmationEmail(input));
}

export type BookingConfirmationInput = {
  to: string | null;
  queueName: string;
  organizationName: string | null;
  slotStart: string | null;
  ticketNumber: string | null;
  confirmationCode: string | null;
  timezone: string;
  queueUrl: string;
};

export function bookingConfirmationEmail(input: BookingConfirmationInput): Mail {
  const when = input.slotStart
    ? formatInZone(input.slotStart, input.timezone, { dateStyle: 'medium', timeStyle: 'short' })
    : 'Right away — no fixed time';
  return {
    to: input.to,
    subject: `Booking confirmed: ${input.queueName}`,
    html: `
      <h2>Booking confirmed</h2>
      <p><strong>${escapeHtml(input.queueName)}</strong>${input.organizationName ? `<br>${escapeHtml(input.organizationName)}` : ''}</p>
      <p>When: <strong>${escapeHtml(when)}</strong></p>
      ${input.ticketNumber ? `<p>Ticket: <strong>${escapeHtml(input.ticketNumber)}</strong></p>` : ''}
      ${input.confirmationCode ? `<p>Check-in code: <strong>${escapeHtml(input.confirmationCode)}</strong></p>` : ''}
      ${link(input.queueUrl, 'Open your booking')}
    `,
  };
}

export type OperatorInvitationInput = {
  to: string;
  queueName: string;
  organizationName: string | null;
  invitedByName: string | null;
  inviteUrl: string;
};

export function operatorInvitationEmail(input: OperatorInvitationInput): Mail {
  return {
    to: input.to,
    subject: `You're invited to join ${input.queueName} on Arrivio`,
    html: `
      <h2>Operator invitation</h2>
      <p>${input.invitedByName ? `${escapeHtml(input.invitedByName)} invited you` : 'You were invited'} to work in <strong>${escapeHtml(input.queueName)}</strong>${input.organizationName ? ` (${escapeHtml(input.organizationName)})` : ''}.</p>
      ${link(input.inviteUrl, 'Accept the invitation')}
      <p>If you did not expect this email, you can ignore it.</p>
    `,
  };
}

export type MonitorCredentialsInput = {
  to: string | null;
  queueName: string;
  monitorEmail: string;
  password: string;
  signInUrl: string;
};

export function monitorCredentialsEmail(input: MonitorCredentialsInput): Mail {
  return {
    to: input.to,
    subject: `Turnstile console credentials: ${input.queueName}`,
    html: `
      <h2>Turnstile console credentials</h2>
      <p>Sign in at the entrance console for <strong>${escapeHtml(input.queueName)}</strong>:</p>
      <p>Email: <strong>${escapeHtml(input.monitorEmail)}</strong><br>Password: <strong>${escapeHtml(input.password)}</strong></p>
      ${link(input.signInUrl, 'Open the sign-in page')}
    `,
  };
}

export type NotificationEmailInput = {
  to: string;
  title: string | null;
  content: string;
  url?: string | null;
};

export function notificationEmail(input: NotificationEmailInput): Mail {
  return {
    to: input.to,
    subject: input.title ?? 'Arrivio',
    html: `
      ${input.title ? `<h2>${escapeHtml(input.title)}</h2>` : ''}
      <p>${escapeHtml(input.content)}</p>
      ${input.url ? link(input.url, 'Open Arrivio') : ''}
    `,
  };
}
