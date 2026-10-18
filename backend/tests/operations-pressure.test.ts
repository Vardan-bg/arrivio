import { describe, expect, it } from 'vitest';
import { operatorPressure } from '../src/lib/operations-pressure';
import { type OperationsTimeline, type TicketEvent } from '../src/lib/operations';
const time = (clock: string) => Date.parse(`2026-10-15T${clock}:00Z`);
const iso = (clock: string) => new Date(time(clock)).toISOString();
function fixture(): OperationsTimeline {
  return {
    orgId: 'org',
    timezone: 'UTC',
    dayStart: iso('00:00'),
    dayEnd: '2026-10-16T00:00:00Z',
    now: iso('18:00'),
    coverageStart: iso('08:00'),
    config: [
      {
        kind: 'queue',
        entity_id: 'q',
        effective_from: iso('08:00'),
        effective_to: null,
        data: { slot_duration: 10, status: 'active', timezone: 'UTC' },
      },
    ],
    operators: [{ id: 'op', name: 'Operator' }],
    eligibility: [
      { operator_id: 'op', assignment_id: 'a', effective_from: iso('08:00'), effective_to: null },
    ],
    shifts: [{ id: 'shift', operator_id: 'op', started_at: iso('08:00'), ended_at: iso('18:00') }],
    availability: [{ shift_id: 'shift', started_at: iso('08:00'), ended_at: iso('18:00') }],
    sessions: [],
    events: [],
  };
}
function work(
  model: OperationsTimeline,
  id: string,
  start: string,
  end: string | null,
  outcome = 'completed',
  deadline: string | null = null,
) {
  const event: TicketEvent = {
    id: model.events.length + 1,
    ticket_id: id,
    queue_id: 'q',
    at: iso(start),
    status: 'in_progress',
    assignment_id: 'a',
    ticket_number: id,
    slot_start: null,
    slot_end: deadline ? iso(deadline) : null,
    service_start: iso(start),
    completion_time: null,
    actor_id: 'op',
    reason: null,
    baseline: false,
  };
  model.events.push(event);
  if (end)
    model.events.push({
      ...event,
      id: event.id + 1,
      status: outcome,
      at: iso(end),
      completion_time: outcome === 'completed' ? iso(end) : null,
    });
  model.sessions.push({
    id,
    ticket_id: id,
    queue_id: 'q',
    assignment_id: 'a',
    operator_id: 'op',
    started_at: iso(start),
    ended_at: end ? iso(end) : null,
    outcome: end ? outcome : null,
  });
}
const points = (model: OperationsTimeline, to = '12:00', from = '08:00') =>
  operatorPressure(model, time(from), time(to))!.find((row) => row.id === 'op')!.points;
const value = (model: OperationsTimeline, at: string) => points(model, at).at(-1)!.slots;

describe('normalized service pressure', () => {
  it('keeps excess at zero for on-time service and known idle time', () => {
    const model = fixture();
    work(model, 'normal', '09:00', '09:10');
    expect(points(model).every((point) => point.slots === 0)).toBe(true);
  });
  it('shows activity rising during on-time work and falling during recorded idle time', () => {
    const model = fixture();
    work(model, 'normal', '09:00', '09:08');
    const activity = (at: string) => points(model, at).at(-1)!.activity!;
    expect(activity('08:55')).toBe(0);
    expect(activity('09:05')).toBeGreaterThan(0.5);
    expect(activity('09:08')).toBeGreaterThan(activity('09:05'));
    expect(activity('09:10')).toBeLessThan(activity('09:08'));
    expect(activity('09:30')).toBeLessThan(0.02);
    expect(
      points(model).every((p) => p.activity != null && p.activity >= 0 && p.activity <= 1),
    ).toBe(true);
    expect(points(model).every((p) => p.slots === 0)).toBe(true);
  });
  it('rises only after the plan is exceeded and falls during known idle time', () => {
    const model = fixture();
    work(model, 'slow', '09:00', '09:20');
    expect(value(model, '09:10')).toBe(0);
    expect(value(model, '09:15')).toBe(0.5);
    expect(value(model, '09:20')).toBe(1);
    expect(value(model, '09:25')).toBe(0.5);
    expect(value(model, '09:30')).toBe(0);
  });
  it('lets faster work absorb excess, clears an on-time catch-up and starts the next anomaly afresh', () => {
    const model = fixture();
    work(model, 'slow', '09:00', '09:20');
    work(model, 'fast', '09:20', '09:25', 'completed', '09:20');
    work(model, 'catch-up', '09:25', '09:35', 'completed', '09:35');
    work(model, 'later', '09:35', '09:55');
    expect(value(model, '09:25')).toBe(0.5);
    expect(value(model, '09:35')).toBe(0);
    expect(value(model, '09:55')).toBe(1);
  });
  it('does not credit a cancelled request as successful fast processing', () => {
    const model = fixture();
    work(model, 'slow', '09:00', '09:20');
    work(model, 'cancelled', '09:20', '09:25', 'cancelled');
    expect(value(model, '09:25')).toBe(1);
    expect(value(model, '09:30')).toBe(0.5);
  });
  it('locks the plan at actual service start, even when duration changes during the request', () => {
    const model = fixture();
    work(model, 'slow', '09:00', '09:20');
    model.config[0].effective_to = iso('09:05');
    model.config.push({
      ...model.config[0],
      effective_from: iso('09:05'),
      effective_to: null,
      data: { ...model.config[0].data, slot_duration: 20 },
    });
    expect(value(model, '09:20')).toBe(1);
  });
  it('never leaks a future finish into an earlier chart', () => {
    const model = fixture();
    work(model, 'slow', '09:00', '09:20');
    const before = points(model, '09:15');
    model.sessions[0].ended_at = iso('09:50');
    model.events[1].at = iso('09:50');
    model.events[1].completion_time = iso('09:50');
    expect(points(model, '09:15')).toEqual(before);
    expect(before.at(-1)?.slots).toBe(0.5);
  });
  it('preserves excess at a range start instead of restarting the calculation there', () => {
    const model = fixture();
    work(model, 'slow', '09:00', '09:20');
    const cropped = points(model, '09:20', '09:15')[0];
    expect(cropped).toMatchObject({ at: time('09:15'), slots: 0.5 });
    expect(cropped.activity).toBeCloseTo(points(model, '09:15').at(-1)!.activity!);
  });
  it('deduplicates participant segments and measures each full shared participant on the same scale', () => {
    const model = fixture();
    work(model, 'shared', '09:00', '09:20');
    model.operators.push({ id: 'other', name: 'Other' });
    model.sessions.push(
      { ...model.sessions[0], id: 'duplicate' },
      { ...model.sessions[0], id: 'second', operator_id: 'other' },
    );
    const rows = operatorPressure(model, time('08:00'), time('09:20'))!;
    expect(rows.map((row) => row.points.at(-1)?.slots)).toEqual([1, 1]);
    expect(rows[0].points.at(-1)?.activity).toBe(rows[1].points.at(-1)?.activity);
  });
  it('shows unknown durations, partial participation and overlapping work as gaps', () => {
    const model = fixture();
    work(model, 'unknown', '09:00', '09:20');
    model.config[0].data.slot_duration = null;
    expect(value(model, '09:15')).toBeNull();
    expect(points(model, '09:15').at(-1)?.activity).toBeNull();
    model.config[0].data.slot_duration = 10;
    model.sessions[0].started_at = iso('09:05');
    expect(value(model, '09:15')).toBeNull();
    model.sessions[0].started_at = iso('09:00');
    work(model, 'overlap', '09:10', '09:30');
    expect(value(model, '09:15')).toBeNull();
  });
  it('does not mistake unrecorded participation for idle capacity', () => {
    const model = fixture();
    work(model, 'unattributed', '09:00', '09:20');
    model.sessions = [];
    expect(value(model, '09:15')).toBeNull();
  });
  it('gaps after closing for an unfinished raw service without creating an ending', () => {
    const model = fixture();
    model.config[0].data.working_hours = { thu: { start: '08:00', end: '17:00' } };
    work(model, 'ongoing', '16:40', null);
    expect(value(model, '16:55')).toBe(0.5);
    expect(value(model, '17:10')).toBeNull();
    expect(model.sessions[0].ended_at).toBeNull();
  });
  it('draws off-shift gaps and never mutates the shared history', () => {
    const model = fixture();
    work(model, 'normal', '09:00', '09:10');
    const original = JSON.stringify(model);
    model.availability[0].ended_at = iso('10:00');
    const changed = JSON.stringify(model);
    expect(value(model, '11:00')).toBeNull();
    expect(JSON.stringify(model)).toBe(changed);
    expect(JSON.parse(original).sessions).toEqual(model.sessions);
  });
  it('plots available idle time in green and breaks between split shifts even without any tickets', () => {
    const model = fixture();
    model.shifts = [
      { id: 'morning', operator_id: 'op', started_at: iso('09:00'), ended_at: iso('12:00') },
      { id: 'afternoon', operator_id: 'op', started_at: iso('13:00'), ended_at: iso('17:00') },
    ];
    model.availability = model.shifts.map((shift) => ({
      shift_id: shift.id,
      started_at: shift.started_at,
      ended_at: shift.ended_at,
    }));
    expect(value(model, '08:50')).toBeNull();
    expect(value(model, '09:10')).toBe(0);
    expect(value(model, '11:50')).toBe(0);
    expect(value(model, '12:10')).toBeNull();
    expect(value(model, '13:10')).toBe(0);
    expect(model.sessions).toEqual([]);
  });
});
