import { feedRanges } from '@/lib/discovery';

function local(y: number, m: number, d: number, h = 0, min = 0): Date {
  return new Date(y, m - 1, d, h, min);
}

describe('feedRanges', () => {
  it('on a Wednesday points the weekend at the coming Saturday', () => {
    // 2026-10-07 is a Wednesday.
    const ranges = feedRanges(local(2026, 10, 7, 12));
    expect(ranges.today).toEqual({
      from: local(2026, 10, 7).toISOString(),
      to: local(2026, 10, 8).toISOString(),
    });
    expect(ranges.weekend).toEqual({
      from: local(2026, 10, 10).toISOString(),
      to: local(2026, 10, 12).toISOString(),
    });
    expect(ranges.upcoming.from).toBe(local(2026, 10, 7, 12).toISOString());
    expect(ranges.upcoming.to).toBe(local(2026, 12, 6, 12).toISOString());
  });

  it('on a Saturday includes today and Sunday', () => {
    const ranges = feedRanges(local(2026, 10, 10, 9));
    expect(ranges.weekend).toEqual({
      from: local(2026, 10, 10).toISOString(),
      to: local(2026, 10, 12).toISOString(),
    });
  });

  it('on a Sunday includes only today', () => {
    const ranges = feedRanges(local(2026, 10, 11, 9));
    expect(ranges.weekend).toEqual({
      from: local(2026, 10, 11).toISOString(),
      to: local(2026, 10, 12).toISOString(),
    });
  });
});
