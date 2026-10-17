import { describe, expect, it } from 'vitest';

import {
  attendanceConfirmationEmail,
  bookingConfirmationEmail,
  emailConfigured,
  monitorCredentialsEmail,
  notificationEmail,
  operatorInvitationEmail,
  sendMail,
} from '../src/lib/email';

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
      eventUrl: 'https://arrivio.app/attendance/abc',
    });
    expect(mail.to).toBe('guest@example.com');
    expect(mail.subject).toContain('Yoga <Class>');
    expect(mail.html).toContain('481516');
    expect(mail.html).toContain('Yoga &lt;Class&gt;');
    expect(mail.html).toContain('https://arrivio.app/attendance/abc');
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
      queueUrl: 'https://arrivio.app/queues/q1',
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
      queueUrl: 'https://arrivio.app/queues/q1',
    });
    expect(mail.html).toContain('no fixed time');
  });

  it('invitation and monitor emails contain their links and credentials', () => {
    const invite = operatorInvitationEmail({
      to: 'op@example.com',
      queueName: 'Clinic',
      organizationName: null,
      invitedByName: 'Anna',
      inviteUrl: 'https://arrivio.app/invitations',
    });
    expect(invite.subject).toContain('Clinic');
    expect(invite.html).toContain('Anna');
    expect(invite.html).toContain('https://arrivio.app/invitations');

    const creds = monitorCredentialsEmail({
      to: 'owner@example.com',
      queueName: 'Clinic',
      monitorEmail: 'qm-1@arrivio.app',
      password: 'secret123',
      signInUrl: 'https://arrivio.app/monitor/q1/sign-in',
    });
    expect(creds.to).toBe('owner@example.com');
    expect(creds.html).toContain('qm-1@arrivio.app');
    expect(creds.html).toContain('secret123');
  });

  it('notification email escapes user content', () => {
    const mail = notificationEmail({
      to: 'user@example.com',
      title: '<b>Heads up</b>',
      content: 'Time <script>alert(1)</script>',
      url: 'https://arrivio.app/queues/q1',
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
