/**
 * Live schedule-delay forecast (pure).
 *
 * Simulates one service's open bookings on a pool of `capacity` fungible
 * operators (the service's parallel capacity) and reports how far each future
 * slot is predicted to slip:
 *
 *   - an in-service booking (`in_progress`) occupies its operator until
 *     `serviceStart + slotDuration`, or only until now once that has passed —
 *     an overrun never invents extra duration, nor is it assumed finished;
 *   - waiting/called bookings take the earliest free operator, but never
 *     before their scheduled slot (booking creation time is irrelevant);
 *   - completed/cancelled bookings are absent from the input: terminal
 *     bookings free capacity;
 *   - a bookable slot S is delayed only by open bookings *before* it:
 *     `delay(S) = max(0, earliestFreeOperator(S) - S)`. A slot's own bookings
 *     never delay it (they fit its capacity; a full slot is not bookable).
 *
 * No history, no statistics, no inference about operator assignments: only the
 * actual state of the selected day's schedule. Returns [] when the inputs
 * cannot support a prediction (no capacity, no duration, no slots) so callers
 * show a neutral state instead of a made-up number.
 */

export type OpenBookingStatus = 'waiting' | 'called' | 'in_progress';

export type ScheduleBooking = {
  /** Scheduled arrival (never the booking-creation time). */
  slotStartMs: number;
  status: OpenBookingStatus;
  /** Service order among bookings that share a slot; null sorts last. */
  position: number | null;
  /** Actual service start; null when the staff did not stamp the transition. */
  serviceStartMs: number | null;
};

export type SlotDelay = { slotStartMs: number; delayMs: number };

/** Display bands: under 5 min still reads as on time, 20+ min is a major slip. */
export const DELAY_MINOR_MS = 5 * 60_000;
export const DELAY_MAJOR_MS = 20 * 60_000;

export type DelayLevel = 'on_time' | 'minor' | 'major';

export function delayLevel(delayMs: number): DelayLevel {
  if (delayMs >= DELAY_MAJOR_MS) return 'major';
  if (delayMs >= DELAY_MINOR_MS) return 'minor';
  return 'on_time';
}

export function forecastSlotDelays(input: {
  nowMs: number;
  slotDurationMs: number;
  capacity: number;
  /** Future slot starts of the selected day, in any order. */
  slotsMs: number[];
  bookings: ScheduleBooking[];
}): SlotDelay[] {
  const { nowMs, slotDurationMs, capacity, bookings } = input;
  if (capacity < 1 || slotDurationMs <= 0 || input.slotsMs.length === 0) return [];

  const slots = [...input.slotsMs].sort((a, b) => a - b);
  const ordered = [...bookings].sort(
    (a, b) =>
      a.slotStartMs - b.slotStartMs ||
      (a.position ?? Number.MAX_SAFE_INTEGER) - (b.position ?? Number.MAX_SAFE_INTEGER),
  );

  /** When each operator becomes free next; time only moves forward. */
  const operators = new Array<number>(capacity).fill(nowMs);

  let next = 0;
  return slots.map((slotMs) => {
    while (next < ordered.length && ordered[next].slotStartMs < slotMs) {
      const booking = ordered[next];
      next += 1;
      const i = operators.indexOf(Math.min(...operators));
      if (booking.status === 'in_progress') {
        const startedMs = booking.serviceStartMs ?? booking.slotStartMs;
        operators[i] = Math.max(operators[i], startedMs + slotDurationMs);
      } else {
        const startMs = Math.max(booking.slotStartMs, operators[i]);
        operators[i] = startMs + slotDurationMs;
      }
    }
    const earliestFree = Math.min(...operators);
    return { slotStartMs: slotMs, delayMs: Math.max(0, earliestFree - slotMs) };
  });
}
