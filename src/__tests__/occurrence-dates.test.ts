import {
  addDays,
  buildOccurrenceInstant,
  expandRepeat,
  mergeDates,
  normalizeDates,
  parseDateParts,
  shiftDate,
  toLocalDateAndTime,
  todayString,
  MAX_REPEAT_COUNT,
} from '@/lib/occurrence-dates';

describe('occurrence date helpers', () => {
  it('walks weeks across month and year boundaries', () => {
    expect(shiftDate('2026-11-03', 'week', 1)).toBe('2026-11-10');
    expect(shiftDate('2026-03-25', 'week', 2)).toBe('2026-04-08');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('keeps the day-of-month for monthly repeats, clamped to the target month', () => {
    expect(shiftDate('2026-01-31', 'month', 1)).toBe('2026-02-28');
    expect(shiftDate('2026-01-31', 'month', 2)).toBe('2026-03-31');
    expect(shiftDate('2026-11-30', 'month', 1)).toBe('2026-12-30');
    expect(shiftDate('2026-01-15', 'month', 12)).toBe('2027-01-15');
  });

  it('clamps Feb 29 for yearly repeats', () => {
    expect(shiftDate('2028-02-29', 'year', 1)).toBe('2029-02-28');
    expect(shiftDate('2026-06-01', 'year', 3)).toBe('2029-06-01');
  });

  it('expands a recurrence from the anchor, clamped to the maximum', () => {
    expect(expandRepeat('2026-11-03', 'week', 3)).toEqual([
      '2026-11-03',
      '2026-11-10',
      '2026-11-17',
    ]);
    expect(expandRepeat('2026-11-03', 'week', 0)).toEqual(['2026-11-03']);
    expect(expandRepeat('not-a-date', 'week', 4)).toEqual([]);
    expect(expandRepeat('2026-11-03', 'week', 999)).toHaveLength(MAX_REPEAT_COUNT);
  });

  it('normalizes, merges and rejects impossible dates', () => {
    expect(normalizeDates(['2026-11-10', '2026-11-03', '2026-11-10', 'nope'])).toEqual([
      '2026-11-03',
      '2026-11-10',
    ]);
    expect(mergeDates(['2026-11-03'], ['2026-11-10', '2026-11-03'])).toEqual([
      '2026-11-03',
      '2026-11-10',
    ]);
    expect(parseDateParts('2026-02-30')).toBeNull();
    expect(parseDateParts('2026-13-01')).toBeNull();
    expect(parseDateParts('2026-02-28')).toEqual({ year: 2026, month: 2, day: 28 });
    expect(shiftDate('2026-02-30', 'week', 1)).toBeNull();
    expect(todayString(new Date(2026, 10, 3))).toBe('2026-11-03');
  });

  it('turns editor fields into an instant and back, in the local calendar', () => {
    const instant = buildOccurrenceInstant('2026-11-03', '09:30');
    expect(instant).not.toBeNull();
    const date = new Date(instant!);
    expect([
      date.getFullYear(),
      date.getMonth(),
      date.getDate(),
      date.getHours(),
      date.getMinutes(),
    ]).toEqual([2026, 10, 3, 9, 30]);
    expect(toLocalDateAndTime(instant!)).toEqual({ date: '2026-11-03', time: '09:30' });

    expect(buildOccurrenceInstant('2026-11-03', '24:00')).toBeNull();
    expect(buildOccurrenceInstant('2026-11-03', '9:5')).toBeNull();
    expect(buildOccurrenceInstant('not-a-date', '09:30')).toBeNull();
    expect(toLocalDateAndTime('not-a-date')).toEqual({ date: '', time: '' });
  });
});
