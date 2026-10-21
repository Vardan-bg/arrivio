export type DayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export type DayHours = { enabled: boolean; start: string; end: string };
export type WeeklyHours = Record<DayKey, DayHours>;
export const QUEUE_DAYS: DayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

export function defaultWeeklyHours(): WeeklyHours {
  return Object.fromEntries(
    QUEUE_DAYS.map((day, index) => [day, { enabled: index < 5, start: '09:00', end: '17:00' }]),
  ) as WeeklyHours;
}

/** Missing weekdays in stored schedules mean closed, not the editor's defaults. */
export function readWeeklyHours(value: unknown): WeeklyHours {
  const hours = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  return Object.fromEntries(
    QUEUE_DAYS.map((day) => {
      const span = hours[day] as
        { enabled?: boolean; closed?: boolean; start?: string; end?: string } | undefined;
      return [
        day,
        {
          enabled: !!span && span.enabled !== false && !span.closed,
          start: span?.start || '09:00',
          end: span?.end || '17:00',
        },
      ];
    }),
  ) as WeeklyHours;
}

/** Preserve date overrides and future schedule metadata when editing weekly hours. */
export function writeWeeklyHours(
  weekly: WeeklyHours,
  previous: Record<string, unknown> = {},
): Record<string, unknown> {
  const result = { ...previous };
  for (const day of QUEUE_DAYS) {
    if (weekly[day].enabled) result[day] = { start: weekly[day].start, end: weekly[day].end };
    else delete result[day];
  }
  // An empty schedule means unrestricted hours to availability readers. Keep
  // an explicit closed day when every weekday is off, so saving cannot reopen it.
  if (QUEUE_DAYS.every((day) => !weekly[day].enabled)) {
    result.mon = { enabled: false, start: weekly.mon.start, end: weekly.mon.end };
  }
  return result;
}

export function validClock(value: string, closing = false): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value) || (closing && value === '24:00');
}

export function validCapacity(value: string): boolean {
  return value.trim() === '' || (/^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)));
}
