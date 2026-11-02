import { describe, expect, it } from 'vitest';

import {
  attendanceConfirmationEmail,
  bookingConfirmationEmail,
  emailConfigured,
  monitorCredentialsEmail,
  notificationEmail,
  operatorInvitationEmail,
  quietHoursActive,
  sendMail,
} from '../src/lib/email';
import { emailCopy, normalizeEmailLocale } from '../src/lib/email-copy';

/**
 * Template builders are pure — no network, no config — so they are tested
 * directly. The sender itself is exercised only in the "not configured" case
 * (tests pin EMAIL_PROVIDER=none in vitest.config.ts), proving it is a no-op
 * rather than a live Resend call.
 */

describe('email templates', () => {
  it('attendance confirmation carries the check-in code and formats in the event timezone', () => {
    const mail = attendanceConfirmationEmail({
      to: 'guest@example.com',
      eventName: 'Yoga <Class>',
      organizationName: 'Studio',
      startsAt: '2026-10-17T18:00:00.000Z',
      endsAt: '2026-10-17T19:00:00.000Z',
      timezone: 'Asia/Yerevan',
      location: 'Main hall',
      recoveryCode: '481516',
      eventUrl: 'https://attnd.io/attendance/abc',
    });
    expect(mail.to).toBe('guest@example.com');
    expect(mail.subject).toContain('Yoga <Class>');
    expect(mail.html).toContain('481516');
    expect(mail.html).toContain('Yoga &lt;Class&gt;');
    expect(mail.html).toContain('https://attnd.io/attendance/abc');
    // 18:00Z is 22:00 in Yerevan (UTC+4) — the timezone argument is honoured.
    expect(mail.html).toContain('10:00 PM');
  });

  it('booking confirmation carries ticket, code and slot time', () => {
    const mail = bookingConfirmationEmail({
      to: 'user@example.com',
      queueName: 'Clinic',
      organizationName: 'Health Co',
      slotStart: '2026-10-17T09:30:00.000Z',
      ticketNumber: 'TKT-007',
      confirmationCode: '1234',
      timezone: 'UTC',
      queueUrl: 'https://attnd.io/queues/q1',
    });
    expect(mail.subject).toContain('Clinic');
    expect(mail.html).toContain('TKT-007');
    expect(mail.html).toContain('1234');
    expect(mail.html).toContain('9:30 AM');
  });

  it('booking confirmation tolerates a queue without a slot', () => {
    const mail = bookingConfirmationEmail({
      to: 'user@example.com',
      queueName: 'Clinic',
      organizationName: null,
      slotStart: null,
      ticketNumber: null,
      confirmationCode: null,
      timezone: 'UTC',
      queueUrl: 'https://attnd.io/queues/q1',
    });
    expect(mail.html).toContain('no fixed time');
  });

  it('invitation and monitor emails contain their links and credentials', () => {
    const invite = operatorInvitationEmail({
      to: 'op@example.com',
      queueName: 'Clinic',
      organizationName: null,
      invitedByName: 'Anna',
      inviteUrl: 'https://attnd.io/invitations',
    });
    expect(invite.subject).toContain('Clinic');
    expect(invite.html).toContain('Anna');
    expect(invite.html).toContain('https://attnd.io/invitations');

    const creds = monitorCredentialsEmail({
      to: 'owner@example.com',
      queueName: 'Clinic',
      monitorEmail: 'qm-1@attnd.io',
      password: 'secret123',
      signInUrl: 'https://attnd.io/monitor/q1/sign-in',
    });
    expect(creds.to).toBe('owner@example.com');
    expect(creds.html).toContain('qm-1@attnd.io');
    expect(creds.html).toContain('secret123');
  });

  it('notification email escapes user content', () => {
    const mail = notificationEmail({
      to: 'user@example.com',
      title: '<b>Heads up</b>',
      content: 'Time <script>alert(1)</script>',
      url: 'https://attnd.io/queues/q1',
    });
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('&lt;script&gt;');
  });

  it('sendMail is a silent no-op while no provider is configured', async () => {
    expect(emailConfigured()).toBe(false);
    await expect(
      sendMail({ to: 'user@example.com', subject: 'x', html: '<p>x</p>' }),
    ).resolves.toBe(false);
  });
});

describe('email copy', () => {
  it('falls back to English for unknown or missing locales', () => {
    expect(normalizeEmailLocale('EN-us')).toBe('en');
    expect(normalizeEmailLocale(null)).toBe('en');
    expect(normalizeEmailLocale('xx')).toBe('en');
    expect(emailCopy('de').attendanceHeading).toBe('Registration confirmed');
  });

  it('localizes templates by the recipient locale', () => {
    const ru = attendanceConfirmationEmail({
      to: 'guest@example.com',
      locale: 'ru',
      eventName: 'Yoga',
      organizationName: 'Studio',
      startsAt: '2026-10-17T18:00:00.000Z',
      endsAt: '2026-10-17T19:00:00.000Z',
      timezone: 'Asia/Yerevan',
      location: '',
      eventUrl: 'https://attnd.io/attendance/abc',
    });
    expect(ru.subject).toContain('Регистрация подтверждена');
    // Untranslated location falls back to the localized label.
    expect(ru.html).toContain('Место сообщит организатор');

    const es = bookingConfirmationEmail({
      to: 'user@example.com',
      locale: 'es',
      queueName: 'Clinic',
      organizationName: null,
      slotStart: null,
      ticketNumber: null,
      confirmationCode: null,
      timezone: 'UTC',
      queueUrl: 'https://attnd.io/queues/q1',
    });
    expect(es.subject).toContain('Reserva confirmada');

    const en = bookingConfirmationEmail({
      to: 'user@example.com',
      queueName: 'Clinic',
      organizationName: null,
      slotStart: null,
      ticketNumber: null,
      confirmationCode: null,
      timezone: 'UTC',
      queueUrl: 'https://attnd.io/queues/q1',
    });
    expect(en.subject).toContain('Booking confirmed');
    expect(en.html).toContain('no fixed time');
  });

  it('localizes the notification email link label', () => {
    const mail = notificationEmail({
      to: 'user@example.com',
      locale: 'hy',
      title: 'Տոմս',
      content: 'Պարունակություն',
      url: 'https://attnd.io',
    });
    expect(mail.html).toContain('Բացել attnd.io-ը');
  });

  it('keeps localized copy grammatical at count boundaries and uses localized fallbacks', () => {
    expect(emailCopy('es').reminderAhead({ count: 1 })).toBe('1 persona delante de ti');
    expect(emailCopy('es').reminderAhead({ count: 3 })).toBe('3 personas delante de ti');
    // The Armenian string once said "every hour" for "right away".
    expect(emailCopy('hy').bookingNoSlot).toBe('Անմիջապես — առանց ֆիքսված ժամի');
    expect(emailCopy('es').eventFallback).toBe('Evento');
    expect(emailCopy('ru').queueFallback).toBe('Очередь');
  });
});

describe('quiet hours gate', () => {
  const at = (utcHour: number) => new Date(Date.UTC(2026, 9, 17, utcHour, 30));

  it('is off for empty or invalid specs', () => {
    expect(quietHoursActive(at(23), '')).toBe(false);
    expect(quietHoursActive(at(23), '99')).toBe(false);
    expect(quietHoursActive(at(23), '22-22')).toBe(false);
  });

  it('wraps midnight for "22-8" (UTC)', () => {
    expect(quietHoursActive(at(23), '22-8')).toBe(true);
    expect(quietHoursActive(at(3), '22-8')).toBe(true);
    expect(quietHoursActive(at(8), '22-8')).toBe(false);
    expect(quietHoursActive(at(21), '22-8')).toBe(false);
  });

  it('handles a same-day window', () => {
    expect(quietHoursActive(at(12), '9-17')).toBe(true);
    expect(quietHoursActive(at(18), '9-17')).toBe(false);
    expect(quietHoursActive(at(9), '9-17')).toBe(true);
  });
});

describe('untrusted email locales', () => {
  it.each(['constructor', '__proto__', 'toString', 'unknown'])('falls back safely for %s', (locale) => {
    expect(normalizeEmailLocale(locale)).toBe('en');
    expect(emailCopy(locale).bookingHeading).toBe('Booking confirmed');
  });
});
