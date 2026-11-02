import { useEffect } from 'react';

import { trackAttendanceFunnel } from '@/lib/attendance-funnel';
import type { AttendanceFunnelSource, AttendanceFunnelStep } from '@/lib/api/attendance';

/** Records one funnel step for the current browser session; renders nothing. */
export function AttendanceFunnelTracker({
  occurrenceId,
  step,
  source = 'event_page',
  active = true,
}: {
  occurrenceId: string;
  step: AttendanceFunnelStep;
  source?: AttendanceFunnelSource;
  active?: boolean;
}) {
  useEffect(() => {
    if (!active) return;
    void trackAttendanceFunnel(occurrenceId, step, source);
  }, [occurrenceId, step, source, active]);
  return null;
}
