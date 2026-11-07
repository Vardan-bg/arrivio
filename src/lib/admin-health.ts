export const R2_FREE_STORAGE_BYTES = 10_000_000_000;

export function percentOf(value: number, total: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.min(100, Math.max(0, (value / total) * 100));
}

export function lineChartPoints(values: number[], width = 320, height = 56): string {
  const finite = values.filter(Number.isFinite);
  if (finite.length < 2 || width <= 0 || height <= 0) return '';
  const min = Math.min(...finite);
  const max = Math.max(...finite);
  const range = max - min;
  const padding = 4;
  return finite
    .map((value, index) => {
      const x = (index / (finite.length - 1)) * width;
      const y =
        range === 0 ? height / 2 : padding + (1 - (value - min) / range) * (height - padding * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

export function relativeTime(
  timestamp: string | null | undefined,
  now: number,
): { direction: 'ago' | 'in'; unit: 'minute' | 'hour' | 'day'; count: number } | null {
  if (!timestamp) return null;
  const parsed = Date.parse(timestamp);
  if (!Number.isFinite(parsed)) return null;
  const delta = Math.abs(now - parsed);
  const minutes = Math.max(1, Math.round(delta / 60_000));
  if (minutes < 60)
    return { direction: parsed <= now ? 'ago' : 'in', unit: 'minute', count: minutes };
  const hours = Math.round(minutes / 60);
  if (hours < 24) return { direction: parsed <= now ? 'ago' : 'in', unit: 'hour', count: hours };
  const days = Math.round(hours / 24);
  return { direction: parsed <= now ? 'ago' : 'in', unit: 'day', count: days };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1000 && unitIndex < units.length - 1) {
    value /= 1000;
    unitIndex += 1;
  }
  const digits = unitIndex === 0 || value >= 100 ? 0 : value >= 10 ? 1 : 2;
  const formatted = value
    .toFixed(digits)
    .replace(/(\.\d*?)0+$/, '$1')
    .replace(/\.$/, '');
  return `${formatted} ${units[unitIndex]}`;
}
