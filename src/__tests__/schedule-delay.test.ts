import {
  DELAY_MAJOR_MS,
  DELAY_MINOR_MS,
  delayLevel,
  forecastSlotDelays,
  type ScheduleBooking,
} from '@/lib/schedule-delay';

const MIN = 60_000;
const DUR = 20 * MIN;
/** Fixed day so every assertion is deterministic. */
const at = (h: number, m = 0) => Date.UTC(2026, 10, 2, h, m);

const waiting = (h: number, m = 0, position = 1): ScheduleBooking => ({
  slotStartMs: at(h, m),
  status: 'waiting',
  position,
  serviceStartMs: null,
});

const inProgress = (
  slotH: number,
  slotM: number,
  startedH: number,
  startedM: number,
  position = 1,
): ScheduleBooking => ({
  slotStartMs: at(slotH, slotM),
  status: 'in_progress',
  position,
  serviceStartMs: at(startedH, startedM),
});

const delays = (input: {
  nowMs: number;
  capacity?: number;
  slotsMs: number[];
  bookings: ScheduleBooking[];
  slotDurationMs?: number;
}) =>
  forecastSlotDelays({
    nowMs: input.nowMs,
    slotDurationMs: input.slotDurationMs ?? DUR,
    capacity: input.capacity ?? 1,
    slotsMs: input.slotsMs,
    bookings: input.bookings,
  }).map((d) => d.delayMs);

describe('forecastSlotDelays', () => {
  it('reports a fully on-time schedule as zero delay', () => {
    expect(
      delays({ nowMs: at(9), slotsMs: [at(9, 20), at(9, 40), at(10)], bookings: [waiting(9, 20), waiting(9, 40)] }),
    ).toEqual([0, 0, 0]);
  });

  it('delays later slots while an active service runs behind', () => {
    // Slot 09:00 actually started 09:10 → busy until 09:30.
    const out = delays({
      nowMs: at(9, 12),
      slotsMs: [at(9, 20), at(9, 40)],
      bookings: [inProgress(9, 0, 9, 10)],
    });
    expect(out).toEqual([10 * MIN, 0]);
  });

  it('does not invent extra duration for an active service past its expected end', () => {
    // Started 08:50, 20 min expected → expected end 09:10 is already past:
    // the service can only hold a slot until now, never now + duration.
    const out = delays({
      nowMs: at(9, 12),
      slotsMs: [at(9, 20), at(9, 40)],
      bookings: [inProgress(8, 40, 8, 50)],
    });
    expect(out).toEqual([0, 0]);
  });

  it('shifts later slots behind a backlog of overdue pending bookings', () => {
    // 09:00 is overdue but still waiting; it is served from now (09:12) and
    // pushes every following booking (and the 10:00 slot) by the backlog.
    const out = delays({
      nowMs: at(9, 12),
      slotsMs: [at(10)],
      bookings: [waiting(9, 0, 1), waiting(9, 20, 2), waiting(9, 40, 3)],
    });
    expect(out).toEqual([12 * MIN]);
  });

  it('propagates a delay through subsequent slots and lets it decay', () => {
    const out = delays({
      nowMs: at(9, 12),
      slotsMs: [at(9, 20), at(9, 40), at(10)],
      bookings: [inProgress(9, 0, 9, 10), waiting(9, 20)],
    });
    expect(out).toEqual([10 * MIN, 10 * MIN, 0]);
  });

  it('serves parallel bookings simultaneously when the service is staffed twice', () => {
    const bookings = [inProgress(9, 0, 9, 10), waiting(9, 20, 1), waiting(9, 40, 2)];
    const slots = [at(10)];
    expect(delays({ nowMs: at(9, 12), capacity: 1, slotsMs: slots, bookings })).toEqual([10 * MIN]);
    expect(delays({ nowMs: at(9, 12), capacity: 2, slotsMs: slots, bookings })).toEqual([0]);
  });

  it('frees capacity when earlier bookings are completed or cancelled', () => {
    // Terminal bookings never reach the forecast; only the still-open one does.
    const out = delays({
      nowMs: at(9),
      slotsMs: [at(9, 20), at(9, 40)],
      bookings: [waiting(9, 20)],
    });
    expect(out).toEqual([0, 0]);
  });

  it('treats a missing service start as the scheduled start (no invented duration)', () => {
    const booking: ScheduleBooking = {
      slotStartMs: at(9, 0),
      status: 'in_progress',
      position: 1,
      serviceStartMs: null,
    };
    const out = delays({
      nowMs: at(9, 5),
      slotsMs: [at(9, 10), at(9, 20), at(9, 30)],
      bookings: [booking],
    });
    expect(out).toEqual([10 * MIN, 0, 0]);
  });

  it('catches up after the delay once no further bookings hold the operators', () => {
    const out = delays({
      nowMs: at(9, 12),
      slotsMs: [at(9, 20), at(9, 40), at(10)],
      bookings: [inProgress(9, 0, 9, 10)],
    });
    expect(out).toEqual([10 * MIN, 0, 0]);
  });

  it('never predicts a delay for future-dated waiting bookings', () => {
    // A future slot is on time even when its own capacity is already booked:
    // those bookings start at their slot, so a bookable slot is not delayed.
    const out = delays({
      nowMs: at(9),
      slotsMs: [at(13), at(14), at(15)],
      bookings: [waiting(13, 0, 1), waiting(14, 0, 2)],
    });
    expect(out).toEqual([0, 0, 0]);
  });

  it('returns no prediction when the data cannot support one', () => {
    expect(delays({ nowMs: at(9), capacity: 0, slotsMs: [at(9, 20)], bookings: [] })).toEqual([]);
    expect(
      delays({ nowMs: at(9), slotDurationMs: 0, slotsMs: [at(9, 20)], bookings: [] }),
    ).toEqual([]);
    expect(delays({ nowMs: at(9), slotsMs: [], bookings: [] })).toEqual([]);
  });

  it('bands delays into on-time / minor / major', () => {
    expect(delayLevel(0)).toBe('on_time');
    expect(delayLevel(DELAY_MINOR_MS - 1)).toBe('on_time');
    expect(delayLevel(DELAY_MINOR_MS)).toBe('minor');
    expect(delayLevel(DELAY_MAJOR_MS - 1)).toBe('minor');
    expect(delayLevel(DELAY_MAJOR_MS)).toBe('major');
  });
});
