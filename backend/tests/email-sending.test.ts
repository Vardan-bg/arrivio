import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { config } from '../src/config';
import { sql } from '../src/db';
import { routeRecipient, sendMail, sendMailResult } from '../src/lib/email';

const originalEmail = { ...config.email };
const recipient = `email-gate-${randomUUID()}@attndio.test`;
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

  it('redirects sandbox recipients to the owner and keeps the intended address in the subject', async () => {
    const owner = `email-owner-${randomUUID()}@attndio.test`;
    Object.assign(config.email, {
      from: 'attnd.io <onboarding@resend.dev>',
      ownerAddress: owner,
      sandboxFallback: true,
      dailyLimit: 0,
    });
    await sql`delete from email_log where to_address = ${owner}`;
    try {
      const result = await sendMailResult(mail);
      expect(result).toEqual({ status: 'sent', redirectedTo: owner });
      const body = JSON.parse(String(vi.mocked(fetch).mock.calls[0]?.[1]?.body));
      expect(body.to).toEqual([owner]);
      expect(body.from).toBe('attnd.io <onboarding@resend.dev>');
      expect(body.subject).toBe(`[test → ${recipient}] Test`);
      const rows = await sql`select to_address, sent from email_log where to_address = ${owner}`;
      expect(rows).toHaveLength(1);
      expect(rows[0].sent).toBe(true);
    } finally {
      await sql`delete from email_log where to_address = ${owner}`;
    }
  });

  it('does not redirect with a verified-domain sender or without an owner address', async () => {
    const owner = `email-owner-${randomUUID()}@attndio.test`;
    Object.assign(config.email, { from: 'attnd.io <noreply@attnd.io>', ownerAddress: owner });
    expect(routeRecipient(recipient)).toEqual({ to: recipient, redirectedFrom: null });

    Object.assign(config.email, { from: 'attnd.io <onboarding@resend.dev>', ownerAddress: '' });
    expect(routeRecipient(recipient)).toEqual({ to: recipient, redirectedFrom: null });

    Object.assign(config.email, { ownerAddress: owner, sandboxFallback: false });
    expect(routeRecipient(recipient)).toEqual({ to: recipient, redirectedFrom: null });
  });

  it('records the provider failure detail on the send log', async () => {
    const detail = 'You can only send testing emails to your own email address.';
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: false,
      status: 403,
      json: async () => ({ message: detail, name: 'validation_error' }),
    } as Response);
    const result = await sendMailResult(mail);
    expect(result).toEqual({ status: 'failed', reason: 'provider_http_403', detail });
    const rows = await sql`select sent, error from email_log where to_address = ${recipient}`;
    expect(rows).toHaveLength(1);
    expect(rows[0].sent).toBe(false);
    expect(rows[0].error).toBe(detail);
  });
});
