import { useEffect, useState } from 'react';

import { getSlotDensity } from '@/lib/api/freed-slots';

export type WatcherRange = { start: Date; end: Date };

/**
 * How many *other* users are watching slots that overlap a range — the
 * freed-slot density count. Debounced so dragging the range handles does not
 * fire one request per render; returns null until/unless an answer arrives.
 */
export function useRangeWatchers(
  queueId: string | undefined,
  assignmentId: string | null,
  range: WatcherRange | null,
): number | null {
  const start = range?.start.getTime() ?? null;
  const end = range?.end.getTime() ?? null;
  const [result, setResult] = useState<{ start: number; end: number; applied: number } | null>(
    null,
  );

  useEffect(() => {
    if (!queueId || start === null || end === null) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const density = await getSlotDensity(queueId, assignmentId, [
          new Date(start),
          new Date(end),
        ]);
        if (!cancelled) setResult({ start, end, applied: density.applied });
      } catch {
        // density is best-effort
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [queueId, assignmentId, start, end]);

  return result && result.start === start && result.end === end ? result.applied : null;
}
