import { useEffect, useState } from 'react';

/** Advance open intervals using elapsed time, never the device's wall-clock setting. */
export function useOperationsClock(
  serverNow: string | undefined,
  dayEnd: string | undefined,
  receivedAt: number,
) {
  const server = serverNow ? new Date(serverNow).getTime() : NaN;
  const [tick, setTick] = useState(() => performance.now());
  useEffect(() => {
    if (!serverNow) return;
    const timer = setInterval(() => setTick(performance.now()), 15000);
    return () => clearInterval(timer);
  }, [serverNow]);
  if (!dayEnd || !Number.isFinite(server)) return undefined;
  return Math.min(new Date(dayEnd).getTime() - 1, server + Math.max(0, tick - receivedAt));
}
