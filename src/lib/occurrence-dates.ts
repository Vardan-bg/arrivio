/**
 * Pure date arithmetic behind the attendance schedule editor. Dates are plain
 * `YYYY-MM-DD` strings in the device's local calendar (the same convention the
 * create wizard already uses when it turns a date + time into an instant), so
 * adding a week or a month never drifts across a DST change.
 */

export type RepeatUnit = 'week' | 'month' | 'year';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** The most dates one recurrence burst may generate. */
export const MAX_REPEAT_COUNT = 52;

function isRealDate(year: number, monthIndex: number, day: number): boolean {
  const date = new Date(year, monthIndex, day);
  return (
    date.getFullYear() === year && date.getMonth() === monthIndex && date.getDate() === day
  );
}

export function parseDateParts(
  value: string,
): { year: number; month: number; day: number } | null {
  if (!DATE_RE.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  if (!isRealDate(year, month - 1, day)) return null;
  return { year, month, day };
}

export function toDateString(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

/** Today in the same local convention (`now` injectable for tests). */
export function todayString(now: Date = new Date()): string {
  return toDateString(now);
}

export function addDays(anchor: string, days: number): string | null {
  const parts = parseDateParts(anchor);
  if (!parts) return null;
  return toDateString(new Date(parts.year, parts.month - 1, parts.day + days));
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

/**
 * The date `steps` units after `anchor`. Monthly/yearly recurrence keeps the
 * anchor's day-of-month, clamped to the target month (Jan 31 -> Feb 28),
 * which is what "same day next month" means to a person.
 */
export function shiftDate(anchor: string, unit: RepeatUnit, steps: number): string | null {
  const parts = parseDateParts(anchor);
  if (!parts) return null;
  if (unit === 'week') return addDays(anchor, steps * 7);
  const totalMonths = parts.month - 1 + (unit === 'year' ? steps * 12 : steps);
  const year = parts.year + Math.floor(totalMonths / 12);
  const monthIndex = ((totalMonths % 12) + 12) % 12;
  const day = Math.min(parts.day, daysInMonth(year, monthIndex));
  return toDateString(new Date(year, monthIndex, day));
}

/** `count` dates from `anchor` (the anchor included), clamped to the max. */
export function expandRepeat(anchor: string, unit: RepeatUnit, count: number): string[] {
  if (!parseDateParts(anchor)) return [];
  const total = Math.min(Math.max(Math.trunc(count), 1), MAX_REPEAT_COUNT);
  const dates: string[] = [];
  for (let step = 0; step < total; step += 1) {
    const date = shiftDate(anchor, unit, step);
    if (!date) break;
    dates.push(date);
  }
  return dates;
}

/** Drop invalid/duplicate dates and sort ascending. */
export function normalizeDates(dates: string[]): string[] {
  return [...new Set(dates.filter((date) => parseDateParts(date) !== null))].sort();
}

export function mergeDates(existing: string[], added: string[]): string[] {
  return normalizeDates([...existing, ...added]);
}

/**
 * `date` + `HH:MM` in the device's local calendar -> ISO instant. This is the
 * one place the editor's two fields become a scheduled time (the wizard, the
 * add form and the edit form all go through it).
 */
export function buildOccurrenceInstant(date: string, time: string): string | null {
  const parts = parseDateParts(date);
  if (!parts) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return new Date(parts.year, parts.month - 1, parts.day, hours, minutes, 0, 0).toISOString();
}

/** An instant -> the editor's local `date` and `HH:MM` fields. */
export function toLocalDateAndTime(value: string | Date): { date: string; time: string } {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return { date: '', time: '' };
  return {
    date: toDateString(date),
    time: `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`,
  };
}
