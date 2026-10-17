import { afterEach, describe, expect, it, vi } from 'vitest';

import { checkIn, createOccurrence, rsvp } from '../src/lib/attendance';

const { sqlMock } = vi.hoisted(() => ({ sqlMock: vi.fn() }));
vi.mock('../src/db', () => ({ sql: sqlMock }));
vi.mock('../src/config', () => ({
  config: { attendanceEncryptionKey: 'unit-test-key' },
}));

const validUuid = '00000000-0000-4000-8000-000000000000';

describe('attendance validation', () => {
  afterEach(() => {
    expect(sqlMock).not.toHaveBeenCalled();
  });
  it('rejects malformed occurrence dates without touching the database', async () => {
    const result = await createOccurrence(validUuid, validUuid, {
      startsAt: 'not-a-date',
      endsAt: 'also-not-a-date',
    });

    expect(result).toEqual({ ok: false, code: 'invalid', error: 'Invalid occurrence dates' });
  });

  it('requires guest name and email for public RSVP', async () => {
    const missingName = await rsvp(validUuid, { userId: null, email: 'guest@example.com' });
    expect(missingName).toEqual({ ok: false, code: 'invalid', error: 'Guest name is required' });

    const missingEmail = await rsvp(validUuid, { userId: null, firstName: 'Guest' });
    expect(missingEmail).toEqual({ ok: false, code: 'invalid', error: 'Guest email is required' });
  });

  it('rejects malformed check-in occurrence IDs before database access', async () => {
    const result = await checkIn('not-a-uuid', validUuid, { recoveryCode: 'ABCDEFGH' });
    expect(result).toEqual({ ok: false, code: 'not_found', error: 'Occurrence not found' });
  });
});
