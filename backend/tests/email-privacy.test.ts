import { afterEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => {
  const sql = vi.fn();
  (sql as unknown as { begin: ReturnType<typeof vi.fn> }).begin = vi.fn();
  return sql;
});

vi.mock('../src/db', () => ({ sql: db }));
vi.mock('../src/config', () => ({
  config: {
    email: {
      provider: 'resend',
      resendApiKey: 'test-key',
      from: 'attnd.io <noreply@attnd.io>',
      dailyLimit: 20,
      quietHours: '',
      ownerAddress: '',
      sandboxFallback: false,
    },
  },
}));

import { accountDeletedEmail, sendMailResult } from '../src/lib/email';

afterEach(() => {
  vi.unstubAllGlobals();
  db.mockClear();
  (db as unknown as { begin: ReturnType<typeof vi.fn> }).begin.mockClear();
});

describe('account deletion mail privacy', () => {
  it('marks the deletion confirmation as unlogged', () => {
    const mail = accountDeletedEmail({
      to: 'gone@example.com',
      locale: 'en',
      hadPaidSubscription: false,
    });
    expect(mail.kind).toBeUndefined();
    expect(mail.skipLog).toBe(true);
  });

  it('sends the deletion confirmation without touching email_log', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await sendMailResult(
      accountDeletedEmail({
        to: 'gone@example.com',
        locale: 'en',
        hadPaidSubscription: true,
      }),
    );

    expect(result.status).toBe('sent');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // No reservation/insert means the erased mailbox never reappears in the
    // send log (the route deletes its old rows before sending).
    expect(db).not.toHaveBeenCalled();
    expect((db as unknown as { begin: ReturnType<typeof vi.fn> }).begin).not.toHaveBeenCalled();
  });
});
