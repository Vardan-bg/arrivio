export type DateRange = { from: string; to: string };

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

/**
 * Ranges for the home "Happening soon" segments, computed in the device's
 * local timezone (absolute instants in the returned ISO strings):
 * - today: local day
 * - weekend: this week's Saturday 00:00 → Monday 00:00 (when today is
 *   Saturday or Sunday the weekend includes today)
 * - upcoming: now → +60 days
 */
export function feedRanges(now: Date = new Date()): {
  today: DateRange;
  weekend: DateRange;
  upcoming: DateRange;
} {
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfTomorrow = addDays(startOfDay, 1);

  const day = now.getDay(); // 0 = Sunday, 6 = Saturday
  const weekendStart = day === 0 ? startOfDay : addDays(startOfDay, (6 - day + 7) % 7);
  const weekendEnd = day === 0 ? addDays(startOfDay, 1) : addDays(weekendStart, 2);

  const upcomingEnd = addDays(now, 60);

  return {
    today: { from: startOfDay.toISOString(), to: startOfTomorrow.toISOString() },
    weekend: { from: weekendStart.toISOString(), to: weekendEnd.toISOString() },
    upcoming: { from: now.toISOString(), to: upcomingEnd.toISOString() },
  };
}
