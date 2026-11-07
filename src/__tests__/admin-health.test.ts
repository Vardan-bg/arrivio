import {
  formatBytes,
  lineChartPoints,
  percentOf,
  relativeTime,
  R2_FREE_STORAGE_BYTES,
} from '@/lib/admin-health';

describe('admin health metrics', () => {
  it('uses the documented decimal R2 free storage allowance and estimates remaining headroom', () => {
    expect(R2_FREE_STORAGE_BYTES).toBe(10_000_000_000);
    expect(formatBytes(2_500_000_000)).toBe('2.5 GB');
    expect(percentOf(2_500_000_000, R2_FREE_STORAGE_BYTES)).toBe(25);
  });

  it('formats byte counts at readable scales instead of rounding small values to zero', () => {
    expect(formatBytes(826_435)).toBe('826 KB');
    expect(formatBytes(29_214)).toBe('29.2 KB');
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(-1)).toBe('—');
  });

  it('bounds resource percentages and refuses invalid totals', () => {
    expect(percentOf(120, 100)).toBe(100);
    expect(percentOf(-10, 100)).toBe(0);
    expect(percentOf(10, 0)).toBe(0);
  });

  it('builds a flat or rising line chart path within the graph bounds', () => {
    expect(lineChartPoints([1])).toBe('');
    expect(lineChartPoints([4, 4])).toBe('0.0,28.0 320.0,28.0');
    expect(lineChartPoints([0, 10], 100, 40)).toBe('0.0,36.0 100.0,4.0');
  });

  it('renders backup and token timestamps as relative age', () => {
    const now = Date.parse('2026-11-07T12:00:00Z');
    expect(relativeTime('2026-11-07T11:58:00Z', now)).toEqual({
      direction: 'ago',
      unit: 'minute',
      count: 2,
    });
    expect(relativeTime('2026-11-09T12:00:00Z', now)).toEqual({
      direction: 'in',
      unit: 'day',
      count: 2,
    });
    expect(relativeTime('invalid', now)).toBeNull();
  });
});
