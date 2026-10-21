import {
  defaultWeeklyHours,
  readWeeklyHours,
  validCapacity,
  validClock,
  writeWeeklyHours,
} from '@/lib/queue-form';

it('does not turn closed or missing weekdays into open days on edit', () => {
  const weekly = readWeeklyHours({
    mon: { start: '10:00', end: '18:00' },
    tue: { enabled: false, start: '10:00', end: '18:00' },
    wed: { closed: true },
  });
  expect(weekly.mon).toEqual({ enabled: true, start: '10:00', end: '18:00' });
  expect(weekly.tue.enabled).toBe(false);
  expect(weekly.wed.enabled).toBe(false);
  expect(weekly.fri.enabled).toBe(false);
});

it('keeps date overrides when saving changed weekly hours', () => {
  const original = {
    mon: { start: '09:00', end: '17:00' },
    overrides: { '2026-12-25': { closed: true } },
  };
  const weekly = readWeeklyHours(original);
  weekly.mon.enabled = false;
  weekly.fri = { enabled: true, start: '22:00', end: '02:00' };
  expect(writeWeeklyHours(weekly, original)).toEqual({
    fri: { start: '22:00', end: '02:00' },
    overrides: original.overrides,
  });
  expect(original.mon).toBeDefined();
});

it('keeps an all-closed week explicit instead of reopening unrestricted hours', () => {
  const closed = readWeeklyHours({});
  const stored = writeWeeklyHours(closed);
  expect(stored.mon).toEqual({ enabled: false, start: '09:00', end: '17:00' });
  expect(Object.values(readWeeklyHours(stored)).every((day) => !day.enabled)).toBe(true);
});

it('uses weekdays as the creation default and rejects partially parsed capacities', () => {
  expect(defaultWeeklyHours().sat.enabled).toBe(false);
  for (const value of ['', '1', '25']) expect(validCapacity(value)).toBe(true);
  for (const value of ['0', '-1', '1.5', '12people', '9007199254740992'])
    expect(validCapacity(value)).toBe(false);
});

it('validates real clock values while allowing midnight as a closing boundary', () => {
  expect(validClock('23:59')).toBe(true);
  expect(validClock('24:00')).toBe(false);
  expect(validClock('24:00', true)).toBe(true);
  expect(validClock('09:99')).toBe(false);
  expect(validClock('27:00')).toBe(false);
});
