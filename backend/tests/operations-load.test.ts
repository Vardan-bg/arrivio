import { describe, expect, it } from 'vitest';
import { operatorDemand, operatorLoadColor } from '../src/lib/operations-load';
import { ms, scopeOperationsSnapshot, snapshot } from '../src/lib/operations';
import { operationsPreview } from '../../src/lib/operations-preview';

describe('current shared operator demand and clearing delay', () => {
  it('shares queued work once and adds shared directions into one operator workload', () => {
    const model = operationsPreview('2026-10-15');
    const original = JSON.stringify(model);
    const result = operatorDemand(model, ms(model.now), 'sample')!;
    expect(result.operators).toEqual([
      { id: 'alex', waitingShare: 5, plannedMinutes: 75, lateMinutes: 0, lateSlots: 0 },
      { id: 'maria', waitingShare: 9, plannedMinutes: 135, lateMinutes: 0, lateSlots: 0 },
      { id: 'sam', waitingShare: 4, plannedMinutes: 60, lateMinutes: 0, lateSlots: 0 },
    ]);
    expect(result.operators.reduce((sum, operator) => sum + operator.waitingShare!, 0)).toBe(18);
    expect(result.operators.reduce((sum, operator) => sum + operator.plannedMinutes!, 0)).toBe(
      18 * 15,
    );
    expect(JSON.stringify(model)).toBe(original);
  });
  it('excludes paused staff and future demand, retaining unstaffed demand explicitly', () => {
    const model = operationsPreview('2026-10-15');
    // Keep identifiers independent of the sample fixture's shift naming.
    const shift = model.shifts.find((row) => row.operator_id === 'alex')!;
    model.availability = [{ shift_id: shift.id, started_at: model.coverageStart, ended_at: null }];
    const future = model.events.find((row) => row.ticket_id === 'sample-6')!;
    future.slot_start = '2026-10-15T17:00:00+04:00';
    const result = operatorDemand(model, ms(model.now), 'sample')!;
    expect(result.operators.find((row) => row.id === 'alex')?.waitingShare).toBe(9);
    expect(result.operators.find((row) => row.id === 'maria')?.waitingShare).toBe(0);
    expect(result.unstaffedTickets).toBe(8);
  });
  it('drops cleared delay and starts a later anomaly from its own booked deadline', () => {
    const model = operationsPreview('2026-10-15');
    const ticket = model.events.find((row) => row.ticket_id === 'sample-6')!;
    ticket.slot_start = '2026-10-15T12:00:00+04:00';
    ticket.slot_end = '2026-10-15T12:15:00+04:00';
    const demand = (time: string) =>
      operatorDemand(model, ms(`2026-10-15T${time}:00+04:00`), 'sample')!.operators.find(
        (row) => row.id === 'alex',
      )!;
    expect(demand('13:00')).toMatchObject({ lateMinutes: 45, lateSlots: 3 });
    model.events.push({ ...ticket, id: 100, status: 'completed', at: '2026-10-15T13:10:00+04:00' });
    expect(demand('13:15')).toMatchObject({ lateMinutes: 0, lateSlots: 0 });
    const later = model.events.find((row) => row.ticket_id === 'sample-7')!;
    later.slot_start = '2026-10-15T14:00:00+04:00';
    later.slot_end = '2026-10-15T14:15:00+04:00';
    expect(demand('14:20')).toMatchObject({ lateMinutes: 5, lateSlots: 1 / 3 });
  });
  it('uses the running service historical plan and deduplicates participant segments', () => {
    const model = operationsPreview('2026-10-15');
    const ticket = model.events.find((row) => row.ticket_id === 'sample-6')!;
    model.events.push({
      ...ticket,
      id: 100,
      status: 'in_progress',
      at: '2026-10-15T15:00:00+04:00',
      service_start: '2026-10-15T15:00:00+04:00',
    });
    const session = {
      id: 'running',
      ticket_id: ticket.ticket_id,
      queue_id: 'sample',
      assignment_id: 'banking',
      operator_id: 'alex',
      started_at: '2026-10-15T15:00:00+04:00',
      ended_at: null,
      outcome: null,
    };
    model.sessions.push(
      session,
      { ...session, id: 'duplicate' },
      { ...session, id: 'shared', operator_id: 'maria' },
    );
    const current = model.config.find((row) => row.kind === 'queue')!;
    current.effective_to = '2026-10-15T15:10:00+04:00';
    model.config.push({
      ...current,
      effective_from: current.effective_to,
      effective_to: null,
      data: { ...current.data, slot_duration: 30 },
    });
    const result = operatorDemand(model, ms(model.now), 'sample')!.operators.find(
      (row) => row.id === 'alex',
    )!;
    expect(result.plannedMinutes).toBe((9 / 2) * 30 + 15);
    expect(result.lateMinutes).toBe(75); // 15:15 deadline, not a fabricated 30-minute restart
    expect(
      operatorDemand(model, ms(model.now), 'sample')!.operators.find((row) => row.id === 'maria')
        ?.plannedMinutes,
    ).toBe(270);
  });
  it('keeps missing plans, missing booking ends and unrecorded service finishes unknown', () => {
    const model = operationsPreview('2026-10-15');
    const ticket = model.events.find((row) => row.ticket_id === 'sample-6')!;
    ticket.slot_start = '2026-10-15T10:00:00+04:00';
    model.config.find((row) => row.kind === 'queue')!.data.slot_duration = null;
    const row = operatorDemand(model, ms(model.now), 'sample')!.operators.find(
      (row) => row.id === 'alex',
    )!;
    expect(row.plannedMinutes).toBeNull();
    expect(row.lateMinutes).toBeNull();
    expect(row.lateSlots).toBeNull();
    ticket.slot_start = 'unrecorded';
    expect(
      operatorDemand(model, ms(model.now), 'sample')!.operators.find(
        (operator) => operator.id === 'alex',
      )?.waitingShare,
    ).toBeNull();
  });
  it('exposes stable green-to-dark-red bands and unknown grey', () => {
    expect(operatorLoadColor(0)).toBe('#22c55e');
    expect(operatorLoadColor(3)).toBe('#7f1d1d');
    expect(operatorLoadColor(30)).toBe(operatorLoadColor(3));
    expect(operatorLoadColor(null)).toBe('#9ca3af');
  });
  it('does not turn an unfinished service into known spare capacity after read-time closing', () => {
    const model = operationsPreview('2026-10-15');
    model.config.find((row) => row.kind === 'queue')!.data.working_hours = {
      thu: { start: '09:00', end: '16:00' },
    };
    const ticket = model.events.find((row) => row.ticket_id === 'sample-6')!;
    model.events.push({
      ...ticket,
      id: 100,
      status: 'in_progress',
      at: '2026-10-15T15:00:00+04:00',
      service_start: '2026-10-15T15:00:00+04:00',
    });
    model.sessions.push({
      id: 'running',
      ticket_id: ticket.ticket_id,
      queue_id: 'sample',
      assignment_id: 'banking',
      operator_id: 'alex',
      started_at: '2026-10-15T15:00:00+04:00',
      ended_at: null,
      outcome: null,
    });
    expect(
      operatorDemand(model, ms(model.now), 'sample')!.operators.find((row) => row.id === 'alex'),
    ).toMatchObject({ plannedMinutes: null, lateMinutes: null, lateSlots: null });
  });
  it('includes other queues in one shared workload while scoping the waiting estimate', () => {
    const model = operationsPreview('2026-10-15');
    const queue = model.config.find((row) => row.kind === 'queue')!;
    model.config.push(
      { ...queue, entity_id: 'other', data: { ...queue.data, slot_duration: 20 } },
      {
        entity_id: 'other-service',
        kind: 'assignment',
        effective_from: model.coverageStart,
        effective_to: null,
        data: { queueId: 'other', name: 'Other' },
      },
    );
    model.eligibility.push({
      operator_id: 'maria',
      assignment_id: 'other-service',
      effective_from: model.coverageStart,
      effective_to: null,
    });
    model.events.push({
      ...model.events[0],
      id: 100,
      ticket_id: 'other-ticket',
      queue_id: 'other',
      assignment_id: 'other-service',
      status: 'waiting',
    });
    const maria = operatorDemand(model, ms(model.now), 'sample')!.operators.find(
      (row) => row.id === 'maria',
    )!;
    expect(maria).toMatchObject({ waitingShare: 9, plannedMinutes: 155 });
    const full = snapshot(model, ms(model.now));
    expect(operatorDemand(model, ms(model.now), 'sample', full)).toEqual(
      operatorDemand(model, ms(model.now), 'sample'),
    );
    expect(scopeOperationsSnapshot(full, 'sample', ms(model.now), ms(model.dayEnd))).toEqual(
      snapshot(model, ms(model.now), 'sample'),
    );
  });
  it('does not invent an operator when current service participation is missing', () => {
    const model = operationsPreview('2026-10-15');
    const ticket = model.events.find((row) => row.ticket_id === 'sample-6')!;
    model.events.push({
      ...ticket,
      id: 100,
      status: 'in_progress',
      at: '2026-10-15T15:00:00+04:00',
      service_start: '2026-10-15T15:00:00+04:00',
    });
    const rows = operatorDemand(model, ms(model.now), 'sample')!.operators;
    expect(rows.find((row) => row.id === 'alex')?.plannedMinutes).toBeNull();
    expect(rows.find((row) => row.id === 'maria')?.plannedMinutes).toBeNull();
    expect(rows.find((row) => row.id === 'sam')?.plannedMinutes).toBe(60);
  });
});
