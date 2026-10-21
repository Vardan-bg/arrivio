import { afterEach, describe, expect, it, vi } from 'vitest';
import { config } from '../src/config';
import { bookingConfirmationEmail, sendMailResult } from '../src/lib/email';
import { EMAIL_LOGO_BASE64, EMAIL_LOGO_CID } from '../src/lib/email-logo';

const { pool } = vi.hoisted(() => {
  const query = vi.fn().mockResolvedValue([{ id: 'attempt' }]);
  return { pool: Object.assign(query, { begin: vi.fn(async (fn) => fn(query)) }) };
});
vi.mock('../src/db', () => ({ sql: pool }));
const originalEmail = { ...config.email };

afterEach(() => {
  Object.assign(config.email, originalEmail);
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('code-defined email transport', () => {
  function configure() {
    Object.assign(config.email, {
      provider: 'resend',
      resendApiKey: 'fake-key',
      from: 'Arrivio <mail@example.com>',
      quietHours: '',
      dailyLimit: 0,
      sandboxFallback: false,
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200 }));
  }

  it('sends the generated HTML and text through the existing sender and idempotency key', async () => {
    configure();
    const mail = bookingConfirmationEmail({
      to: 'guest@example.com',
      queueName: 'Clinic',
      organizationName: null,
      slotStart: null,
      ticketNumber: 'T-7',
      confirmationCode: '123456',
      timezone: 'UTC',
      queueUrl: 'https://arrivio.app/en/queues/q1',
    });
    expect(await sendMailResult({ ...mail, idempotencyKey: 'booking/test-1' })).toEqual({
      status: 'sent',
    });
    const request = vi.mocked(fetch).mock.calls[0][1]!;
    expect(request.headers).toMatchObject({ 'Idempotency-Key': 'booking/test-1' });
    expect(JSON.parse(String(request.body))).toEqual({
      from: 'Arrivio <mail@example.com>',
      to: [mail.to],
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      attachments: [
        {
          filename: 'arrivio-logo.png',
          content: EMAIL_LOGO_BASE64,
          content_type: 'image/png',
          content_id: EMAIL_LOGO_CID,
        },
      ],
    });
    expect(JSON.parse(String(request.body))).not.toHaveProperty('template');
    expect(pool.begin).toHaveBeenCalledOnce();
  });

  it('embeds a small inline logo matching the displayed 38x37 box', () => {
    const png = Buffer.from(EMAIL_LOGO_BASE64, 'base64');
    expect(png.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
    const width = png.readUInt32BE(16);
    const height = png.readUInt32BE(20);
    expect(width).toBeLessThanOrEqual(200);
    expect(height).toBeLessThanOrEqual(200);
    // email-layout.ts renders it at 38x37; a very different ratio would squash the mark.
    expect(Math.abs(width / height - 38 / 37)).toBeLessThan(0.03);
    expect(png.length).toBeLessThan(32 * 1024);
  });

  it('preserves an older frozen outbox payload without adding or regenerating content', async () => {
    configure();
    const frozen = {
      to: 'guest@example.com',
      subject: 'Frozen',
      html: '<p>Original frozen HTML</p>',
      idempotencyKey: 'attendance/frozen-1',
    };
    expect(await sendMailResult(frozen)).toEqual({ status: 'sent' });
    const request = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
    expect(request.html).toBe(frozen.html);
    expect(request.subject).toBe(frozen.subject);
    expect(request).not.toHaveProperty('text');
  });
});
