import postgres from 'postgres';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { config } from '../src/config';
import { sendMailResult } from '../src/lib/email';

const { defaultPool } = vi.hoisted(() => {
  const pool = Object.assign(
    vi.fn(() => {
      throw new Error('Unexpected second connection');
    }),
    {
      begin: vi.fn(() => {
        throw new Error('Unexpected nested pool reservation');
      }),
    },
  );
  return { defaultPool: pool };
});
vi.mock('../src/db', () => ({ sql: defaultPool }));
const single = postgres(config.databaseUrl, { max: 1 });
afterAll(async () => {
  await single.end();
});

describe('transactional outbox email transport', () => {
  it('reserves and records mail on the supplied connection without acquiring another pool connection', async () => {
    const original = { ...config.email };
    const to = `outbox-connection-${Date.now()}@arrivio.test`;
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal('fetch', fetchMock);
    Object.assign(config.email, {
      provider: 'resend',
      resendApiKey: 'test-key',
      quietHours: '',
      dailyLimit: 20,
    });
    try {
      const result = await single.begin(async (tx) => {
        const sent = await sendMailResult(
          { to, subject: 'Test', html: '<p>Test</p>', idempotencyKey: 'outbox-test-1' },
          tx,
        );
        expect(await tx`select 1 as alive`).toHaveLength(1);
        return sent;
      });
      expect(result).toEqual({ status: 'sent' });
      expect(defaultPool).not.toHaveBeenCalled();
      expect(defaultPool.begin).not.toHaveBeenCalled();
      expect(fetchMock).toHaveBeenCalledWith(
        'https://api.resend.com/emails',
        expect.objectContaining({
          headers: expect.objectContaining({ 'Idempotency-Key': 'outbox-test-1' }),
        }),
      );
      const [attempt] = await single`select sent from email_log where to_address = ${to}`;
      expect(attempt.sent).toBe(true);
    } finally {
      Object.assign(config.email, original);
      vi.unstubAllGlobals();
      await single`delete from email_log where to_address = ${to}`;
    }
  });
});
