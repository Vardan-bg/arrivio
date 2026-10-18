/**
 * Pure chart math for the admin bar chart. No React, no platform APIs — the
 * component and the tests share it.
 */

export type ChartBar = {
  /** Bucket label (a date, or a range label when bucketed). */
  label: string;
  value: number;
};

/**
 * Bar heights scaled to `maxHeight` against the series maximum. A flat
 * (all-zero) series stays flat instead of exploding to full height, and the
 * largest bar always reaches `maxHeight`.
 */
export function barHeights(values: number[], maxHeight: number): number[] {
  if (values.length === 0) return [];
  const max = Math.max(...values);
  if (max <= 0) return values.map(() => 0);
  return values.map((v) => Math.round((v / max) * maxHeight));
}

/**
 * Aggregate `points` into at most `maxBars` contiguous buckets (summing
 * values), so a 90-day series still renders as readable bars on a phone.
 * Labels become `from–to` ranges when a bucket spans more than one day.
 * Never loses the total: every input point lands in exactly one bucket.
 */
export function bucketSeries(points: ChartBar[], maxBars: number): ChartBar[] {
  if (points.length <= maxBars || maxBars < 1) return points;
  const size = Math.ceil(points.length / maxBars);
  const buckets: ChartBar[] = [];
  for (let i = 0; i < points.length; i += size) {
    const slice = points.slice(i, i + size);
    const label =
      slice.length === 1
        ? slice[0].label
        : `${slice[0].label}–${slice[slice.length - 1].label}`;
    buckets.push({ label, value: slice.reduce((sum, p) => sum + p.value, 0) });
  }
  return buckets;
}
