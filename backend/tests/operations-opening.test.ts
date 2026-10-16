import { expect, it } from 'vitest';
import { queueOpeningTime } from '../src/lib/operations-time';

it('uses scheduled queue-local opening on short and long DST days', () => {
  const data = {
    timezone: 'America/New_York',
    working_hours: { sun: { start: '09:00', end: '17:00' } },
  };
  expect(queueOpeningTime(data, Date.parse('2025-03-09T05:00:00Z'))).toBe(
    Date.parse('2025-03-09T13:00:00Z'),
  );
  expect(queueOpeningTime(data, Date.parse('2025-11-02T04:00:00Z'))).toBe(
    Date.parse('2025-11-02T14:00:00Z'),
  );
});
it('resolves missing and repeated opening times without shifting calendar dates', () => {
  expect(
    queueOpeningTime(
      { timezone: 'America/New_York', working_hours: { sun: { start: '02:30', end: '17:00' } } },
      Date.parse('2025-03-09T05:00:00Z'),
    ),
  ).toBe(Date.parse('2025-03-09T07:00:00Z'));
  expect(
    queueOpeningTime(
      { timezone: 'America/New_York', working_hours: { sun: { start: '01:30', end: '17:00' } } },
      Date.parse('2025-11-02T04:00:00Z'),
    ),
  ).toBe(Date.parse('2025-11-02T05:30:00Z'));
});
it('distinguishes closed and unknown schedules and honors date overrides', () => {
  const time = Date.parse('2026-10-16T00:30:00+04:00');
  expect(queueOpeningTime({ timezone: 'Asia/Yerevan' }, time)).toBeUndefined();
  expect(
    queueOpeningTime({ timezone: 'Asia/Yerevan', working_hours: { fri: { closed: true } } }, time),
  ).toBeNull();
  expect(
    queueOpeningTime(
      {
        timezone: 'Asia/Yerevan',
        working_hours: {
          fri: { closed: true },
          overrides: { '2026-10-16': { start: '10:00', end: '17:00' } },
        },
      },
      time,
    ),
  ).toBe(Date.parse('2026-10-16T10:00:00+04:00'));
});
