import { describe, expect, it } from 'vitest';
import {
  attendanceConfirmationEmail,
  bookingConfirmationEmail,
  monitorCredentialsEmail,
  notificationEmail,
  operatorInvitationEmail,
} from '../src/lib/email';
import { emailCopy } from '../src/lib/email-copy';

const booking = {
  to: 'guest@example.com',
  queueName: 'Clinic <One>',
  organizationName: 'Health & Care',
  slotStart: '2026-10-17T09:30:00Z',
  ticketNumber: 'TKT-007',
  confirmationCode: '123456',
  timezone: 'Asia/Yerevan',
  queueUrl: 'https://arrivio.app/en/queues/q1?booking=1&source=email',
};
const attendance = {
  to: 'guest@example.com',
  eventName: 'Yoga <Class>',
  organizationName: 'Studio & Friends',
  startsAt: '2026-10-17T18:00:00Z',
  endsAt: '2026-10-17T19:00:00Z',
  timezone: 'Asia/Yerevan',
  location: 'Main hall\nFloor 2',
  recoveryCode: '481516',
  eventUrl: 'https://arrivio.app/en/events/e1?manageToken=private&source=email',
};
const variants = (locale: string) => [
  attendanceConfirmationEmail({ ...attendance, locale }),
  bookingConfirmationEmail({ ...booking, locale }),
  operatorInvitationEmail({
    to: 'operator@example.com',
    locale,
    queueName: booking.queueName,
    organizationName: booking.organizationName,
    invitedByName: 'Anna & Bob',
    inviteUrl: 'https://arrivio.app/en/invitations',
  }),
  monitorCredentialsEmail({
    to: 'owner@example.com',
    locale,
    queueName: booking.queueName,
    monitorEmail: 'monitor@example.com',
    password: 'one-time<&"password',
    signInUrl: 'https://arrivio.app/en/monitor/q1/sign-in',
  }),
  notificationEmail({
    to: 'guest@example.com',
    locale,
    title: '[Test] Event update',
    content: 'First paragraph.\r\n\r\nNext line <script>alert(1)</script>',
    url: attendance.eventUrl,
  }),
];

describe('styled transactional emails', () => {
  it.each(['en', 'es', 'ru', 'hy', 'ES-mx', 'unknown'])(
    'renders all five email types with localized chrome and text alternatives (%s)',
    (locale) => {
      const copy = emailCopy(locale);
      const [attendanceMail, bookingMail, invite, monitor, notification] = variants(locale);
      const headings = [
        copy.attendanceHeading,
        copy.bookingHeading,
        copy.inviteHeading,
        copy.monitorHeading,
        '[Test] Event update',
      ];
      for (const [index, mail] of [
        attendanceMail,
        bookingMail,
        invite,
        monitor,
        notification,
      ].entries()) {
        expect(mail.html).toMatch(/^<!doctype html>/);
        expect(mail.html).toContain(headings[index]);
        expect(mail.text).toContain(headings[index]);
        expect(mail.text).toContain(copy.emailFooter);
        expect(mail.html).toContain(copy.emailFooter);
        expect(mail.html).toContain(copy.emailLinkFallback.replace(/'/g, '&#39;'));
        expect(mail.html).toContain('bgcolor="#2563eb"');
        expect(mail.html).toContain('role="presentation"');
        expect(mail.html).not.toMatch(/<script\b|undefined|\{\{\{/);
        expect(mail.html).toContain('cid:arrivio-logo');
        expect(mail.text).not.toContain('<!doctype');
      }
      expect(attendanceMail.text).toContain(attendance.recoveryCode);
      expect(bookingMail.text).toContain(booking.ticketNumber);
      expect(bookingMail.text).toContain(booking.confirmationCode);
      expect(invite.text).toContain('Anna & Bob');
      expect(monitor.text).toContain('one-time<&"password');
      expect(monitor.html).toContain('one-time&lt;&amp;&quot;password');
      expect(notification.subject).toBe('[Test] Event update');
      expect(notification.html).toContain('First paragraph.<br><br>Next line &lt;script&gt;');
      expect(notification.text).toContain('First paragraph.\r\n\r\nNext line <script>');
    },
  );

  it('keeps private credentials and manage URLs out of the hidden inbox preview', () => {
    for (const mail of variants('en')) {
      const preview = mail.html.match(/<div style="display:none[^>]*>(.*?)<\/div>/s)?.[1];
      expect(preview).toBeTruthy();
      expect(preview).not.toMatch(/481516|123456|one-time|manageToken|private/);
    }
  });

  it('preserves escaping and the exact usable action URL in both formats', () => {
    const mail = bookingConfirmationEmail(booking);
    expect(mail.html).toContain('Clinic &lt;One&gt;');
    expect(mail.html).toContain('Health &amp; Care');
    expect(mail.html).toContain(`href="${booking.queueUrl.replace('&', '&amp;')}"`);
    expect(mail.text).toContain(booking.queueUrl);
    expect(mail.text).toContain('Clinic <One>');
  });

  it('omits unavailable booking codes, tickets and action links without blank placeholders', () => {
    const mail = bookingConfirmationEmail({
      ...booking,
      locale: 'es',
      slotStart: null,
      organizationName: null,
      ticketNumber: null,
      confirmationCode: null,
      queueUrl: '',
    });
    expect(mail.html).toContain(emailCopy('es').bookingNoSlot);
    expect(mail.html).not.toContain(emailCopy('es').bookingTicket);
    expect(mail.html).not.toContain(emailCopy('es').bookingCode);
    expect(mail.html).not.toContain('<a ');
    expect(mail.text).not.toContain('null');
  });

  it('uses a readable localized fallback when attendance has no code or location', () => {
    const mail = attendanceConfirmationEmail({
      ...attendance,
      locale: 'hy',
      recoveryCode: undefined,
      location: '',
    });
    expect(mail.html).toContain(emailCopy('hy').attendanceLocationFallback);
    expect(mail.html).toContain(emailCopy('hy').attendanceNoCode);
    expect(mail.html).not.toContain('font-family:Consolas');
    expect(mail.text).toContain(emailCopy('hy').attendanceNoCode);
  });

  it('handles a notification without a title or destination', () => {
    const mail = notificationEmail({
      to: 'guest@example.com',
      title: null,
      content: 'Just a message.\nSecond line.',
    });
    expect(mail.subject).toBe('Arrivio');
    expect(mail.html).toContain('Just a message.<br>Second line.');
    expect(mail.html).not.toContain('<a ');
    expect(mail.text).toContain('Just a message.\nSecond line.');
  });

  it.each([
    'javascript:alert(1)',
    'data:text/html,test',
    '//evil.example',
    'https://arrivio.app/" onclick="alert(1)',
  ])('does not turn untrusted destinations into injected markup (%s)', (url) => {
    const mail = notificationEmail({
      to: 'guest@example.com',
      title: 'Notice',
      content: 'Body',
      url,
    });
    expect(mail.html).not.toMatch(/href="(?:javascript:|data:|\/\/)|" onclick="/);
    if (!url.startsWith('https:')) {
      expect(mail.html).not.toContain('<a ');
      expect(mail.text).not.toContain(url);
    }
  });

  it('shows local dates and the timezone, including overnight events and invalid-zone fallback', () => {
    const mail = attendanceConfirmationEmail({ ...attendance, endsAt: '2026-10-18T01:00:00Z' });
    expect(mail.text).toContain('Oct 17, 2026');
    expect(mail.text).toContain('Oct 18, 2026');
    expect(mail.text).toContain('GMT+4');
    const fallback = bookingConfirmationEmail({ ...booking, timezone: 'invalid/zone' });
    expect(fallback.text).toContain('9:30 AM');
    expect(fallback.text).toContain('(UTC)');
  });
});
