import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { config } from '../src/config';
import { sql } from '../src/db';
import { sendMail } from '../src/lib/email';

const originalEmail = { ...config.email };
const recipient = `email-gate-${randomUUID()}@arrivio.test`;
const mail = { to: recipient, subject: 'Test', html: '<p>Test</p>', kind: 'test_gate' };

describe('email sending gate', () => {
  beforeEach(async () => {
    Object.assign(config.email, {
      provider: 'resend',
      resendApiKey: 'fake-test-key',
      dailyLimit: 2,
      quietHours: '',
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await sql`delete from email_log where to_address = ${recipient}`;
  });

  afterEach(() => {
    Object.assign(config.email, originalEmail);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await sql`delete from email_log where to_address = ${recipient}`;
    await sql.end();
  });

  it('caps concurrent attempts across case and whitespace variants of one recipient', async () => {
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        sendMail({ ...mail, to: index % 2 ? ` ${recipient.toUpperCase()} ` : recipient }),
      ),
    );
    expect(results.filter(Boolean)).toHaveLength(2);
    expect(fetch).toHaveBeenCalledTimes(2);
    const rows = await sql`select sent from email_log where to_address = ${recipient}`;
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.sent)).toBe(true);
  });

  it('counts rejected and thrown provider attempts against the cap', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce({ ok: false, status: 429 } as Response)
      .mockRejectedValueOnce(new Error('provider unavailable'));
    expect(await sendMail(mail)).toBe(false);
    expect(await sendMail(mail)).toBe(false);
    expect(await sendMail(mail)).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(2);
    const rows = await sql`select sent from email_log where to_address = ${recipient}`;
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => !row.sent)).toBe(true);
  });

  it('ignores expired attempts and records sends with the cap disabled', async () => {
    await sql`insert into email_log (to_address, kind, sent, created_at)
      values (${recipient}, 'old', true, now() - interval '25 hours')`;
    Object.assign(config.email, { dailyLimit: 1 });
    expect(await sendMail(mail)).toBe(true);
    Object.assign(config.email, { dailyLimit: 0 });
    expect(await sendMail(mail)).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('suppresses quiet-hour sends before reserving an attempt', async () => {
    const hour = new Date().getUTCHours();
    Object.assign(config.email, { quietHours: `${hour}-${(hour + 1) % 24}` });
    expect(await sendMail(mail)).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    expect(await sql`select id from email_log where to_address = ${recipient}`).toHaveLength(0);
  });
});
