import { formatDateTimeRange } from '@/lib/datetime';

describe('date ranges in the display timezone', () => {
  it('keeps the same-day end compact', () => {
    const text = formatDateTimeRange('2026-11-01T10:00Z', '2026-11-01T12:00Z', 'en-US');
    expect(text.match(/2026/g)).toHaveLength(1);
    expect(text).toContain('12:00 PM');
  });
  it.each([
    ['2026-11-01T23:03Z', '2026-11-02T02:03Z', 'Nov 2, 2026'],
    ['2026-11-30T23:03Z', '2026-12-01T02:03Z', 'Dec 1, 2026'],
    ['2026-12-31T23:03Z', '2027-01-01T02:03Z', 'Jan 1, 2027'],
    ['2026-11-01T10:00Z', '2026-11-05T12:00Z', 'Nov 5, 2026'],
  ])('includes the end date for %s to %s', (start, end, date) => {
    expect(formatDateTimeRange(start, end, 'en-US')).toContain(date);
  });
  it('compares local calendar days rather than UTC days', () => {
    const sameUtc = formatDateTimeRange(
      '2026-11-01T19:30Z',
      '2026-11-01T21:30Z',
      'en-US',
      'Asia/Yerevan',
    );
    expect(sameUtc).toContain('Nov 2, 2026');
    const differentUtc = formatDateTimeRange(
      '2026-11-01T23:00Z',
      '2026-11-02T01:00Z',
      'es',
      'America/New_York',
    );
    expect(differentUtc.match(/2026/g)).toHaveLength(1);
  });
  it('handles a DST transition on the same local day', () => {
    const text = formatDateTimeRange(
      '2026-11-01T05:30Z',
      '2026-11-01T06:30Z',
      'en-US',
      'America/New_York',
    );
    expect(text.match(/2026/g)).toHaveLength(1);
  });
});
