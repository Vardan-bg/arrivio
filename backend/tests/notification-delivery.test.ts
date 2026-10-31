import { afterEach, describe, expect, it, vi } from 'vitest';

import { config } from '../src/config';
import { sendMail } from '../src/lib/email';
import { dispatchNotification } from '../src/lib/notify';

const { sqlMock } = vi.hoisted(() => ({ sqlMock: vi.fn() }));
vi.mock('../src/db', () => ({ sql: sqlMock }));
vi.mock('../src/lib/email', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/email')>()),
  emailConfigured: () => true,
  sendMail: vi.fn().mockResolvedValue(true),
}));

const occurrence = {
  id: 'date-1',
  queueId: 'queue-1',
  queueName: 'Event',
  startsAt: '2026-10-18T10:00:00Z',
  timezone: 'UTC',
};

afterEach(() => vi.clearAllMocks());

describe('push delivery state', () => {
  it('marks a noop push as skipped, never sent', async () => {
    const push = config.push as { provider: string };
    const previous = push.provider;
    push.provider = 'noop';
    try {
      sqlMock.mockResolvedValueOnce([]);
      await expect(
        dispatchNotification({
          id: 'push-1',
          user_id: 'user-1',
          channel: 'push',
          title: 'Reminder',
          content: 'Your booking is soon',
          ticket_id: null,
          type: 'booking_reminder',
          data: {},
        }),
      ).resolves.toBe('skipped');
    } finally {
      push.provider = previous;
    }
  });
});

describe('lifecycle email destinations', () => {
  it.each(['occurrence_cancelled', 'waitlist_promoted'])(
    'links %s to the event date',
    async (type) => {
      sqlMock
        .mockResolvedValueOnce([{ email: 'attendee@example.com', locale: 'es' }])
        .mockResolvedValueOnce([{ default_locale: 'en' }])
        .mockResolvedValueOnce([]);
      expect(
        await dispatchNotification({
          id: 'notice-1',
          user_id: 'user-1',
          channel: 'email',
          title: 'Event',
          content: 'Changed',
          ticket_id: null,
          type,
          data: { queueId: occurrence.queueId, occurrenceId: occurrence.id },
        }),
      ).toBe('sent');
      expect(sendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          html: expect.stringContaining(`${config.appWebUrl}/en/events/date-1`),
        }),
      );
    },
  );
});
