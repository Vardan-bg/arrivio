/**
 * How far into the future a booking queue's calendar extends. The owner picks
 * one of three horizons in the queue wizard / manage screen; the booking date
 * step renders day cells up to that many days ahead.
 */
export type CalendarHorizon = 'month' | 'quarter' | 'year';

export const CALENDAR_HORIZONS: { value: CalendarHorizon; days: number; labelKey: string }[] = [
  { value: 'month', days: 30, labelKey: 'queue.horizon.month' },
  { value: 'quarter', days: 90, labelKey: 'queue.horizon.quarter' },
  { value: 'year', days: 365, labelKey: 'queue.horizon.year' },
];

const DEFAULT_DAYS = 30;

export function horizonDays(value: string | null | undefined): number {
  return CALENDAR_HORIZONS.find((h) => h.value === value)?.days ?? DEFAULT_DAYS;
}
