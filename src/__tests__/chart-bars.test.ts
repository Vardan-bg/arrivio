import { barHeights, bucketSeries } from '@/lib/chart-bars';

describe('barHeights', () => {
  it('scales to the series maximum and keeps the largest bar at full height', () => {
    expect(barHeights([0, 5, 10], 100)).toEqual([0, 50, 100]);
  });

  it('rounds to whole pixels', () => {
    const heights = barHeights([1, 2, 3], 10);
    expect(heights).toEqual([3, 7, 10]);
    expect(heights.every((h) => Number.isInteger(h))).toBe(true);
  });

  it('keeps a flat all-zero series flat instead of exploding', () => {
    expect(barHeights([0, 0, 0], 120)).toEqual([0, 0, 0]);
  });

  it('handles the empty series', () => {
    expect(barHeights([], 120)).toEqual([]);
  });
});

describe('bucketSeries', () => {
  const days = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      label: `10-${String((i % 28) + 1).padStart(2, '0')}`,
      value: i + 1,
    }));

  it('passes short series through untouched', () => {
    const points = days(10);
    expect(bucketSeries(points, 14)).toEqual(points);
  });

  it('aggregates long series into contiguous buckets that preserve the total', () => {
    const points = days(30);
    const buckets = bucketSeries(points, 10);
    expect(buckets).toHaveLength(10);
    expect(buckets.reduce((s, b) => s + b.value, 0)).toBe(
      points.reduce((s, p) => s + p.value, 0),
    );
    // Every bucket is the sum of its slice — 30 days / 10 buckets = 3 each.
    expect(buckets[0].value).toBe(1 + 2 + 3);
    expect(buckets[0].label).toBe('10-01–10-03');
  });

  it('labels single-day buckets with the day only', () => {
    const buckets = bucketSeries(days(3), 3);
    expect(buckets[0].label).toBe('10-01');
  });

  it('never returns more buckets than maxBars', () => {
    const buckets = bucketSeries(days(89), 14);
    expect(buckets.length).toBeLessThanOrEqual(14);
  });
});
