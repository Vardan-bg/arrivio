import { describe, expect, it } from 'vitest';
import { whatIfFixtures } from '../scripts/lib/operations-what-if-data.mjs';
import { ms, simulate, snapshot, type OperationsTimeline } from '../src/lib/operations';
import {
  historicalSuggestionPeriods,
  suggestStaffingChange,
} from '../src/lib/operations-suggestions';
import { allocationFixture } from './fixtures/operations-allocation';

const at = (time: string) => ms(`2026-10-15T${time}:00+04:00`);
function fixture(key = 'surge') {
  const row = whatIfFixtures('2026-10-15').find((r) => r.key === key)!;
  return { ...row, model: row.model as OperationsTimeline };
}
function suggest(row: ReturnType<typeof fixture>, time = '11:00') {
  return suggestStaffingChange(row.model, at(time), at(time) + 3600000, row.id);
}
function sharedFixture() {
  const row = fixture('skills');
  const [a, b] = row.categories.map((c) => c.id);
  const c = 'third';
  row.model.config.find((c) => c.kind === 'queue')!.data.slot_duration = 10;
  row.model.config.push({ ...row.model.config.find((c) => c.entity_id === b)!, entity_id: c });
  row.model.eligibility = row.operators.flatMap((o, i) =>
    (i === 0 ? [a] : i === 1 ? [a, b] : [b, c]).map((assignment_id) => ({
      operator_id: o.id,
      assignment_id,
      effective_from: row.model.coverageStart,
      effective_to: null,
    })),
  );
  const template = row.model.events[0];
  row.model.events = Array.from({ length: 20 }, (_, i) => ({
    ...template,
    id: i,
    ticket_id: `ticket-${String(i).padStart(2, '0')}`,
    status: 'waiting',
    assignment_id: i < 4 ? a : i < 8 ? b : c,
    at: new Date(at('10:00')).toISOString(),
    slot_start: new Date(at('11:00')).toISOString(),
    service_start: null,
    completion_time: null,
  }));
  row.model.sessions = [];
  return row;
}

describe('verified staffing suggestions', () => {
  it('discloses a reduced deterministic search budget for long periods', () => {
    const row = fixture();
    const result = suggestStaffingChange(row.model, at('09:00'), at('17:00'), row.id);
    expect(result.reducedSearch).toBe(true);
    expect(result.tested).toBeLessThanOrEqual(6);
  });
  it('prefills only a verified allocation improvement with fixed attendance and never mutates facts', () => {
    const row = { ...fixture(), id: 'sample', model: allocationFixture() };
    const original = JSON.stringify(row.model);
    const result = suggest(row);
    expect(result.status).toBe('suggested');
    if (result.status !== 'suggested') throw new Error('Expected suggestion');
    expect(result.kind).toBe('allocation');
    expect(result.change).not.toHaveProperty('available');
    expect(result.change.operatorId).toBe('maria');
    const before = simulate(row.model, result.from, result.to, [], row.id, {
      recordedArrivals: true,
    })!;
    const after = simulate(row.model, result.from, result.to, [result.change], row.id, {
      recordedArrivals: true,
    })!;
    expect(before.comparison!.waiting).toBe(0);
    expect(after.comparison!.waiting).toBe(0);
    expect(after.comparison!.completed).toBe(24);
    expect(after.accounting!.backupLossMinutes).toBe(0);
    expect(after.comparison!.waitingTicketMinutes).toBeLessThan(
      before.comparison!.waitingTicketMinutes,
    );
    expect(result.tested).toBeLessThanOrEqual(24);
    expect(suggest(row)).toEqual(result);
    expect(JSON.stringify(row.model)).toBe(original);
  });

  it('never recalls a paused reserve even when that would increase capacity', () => {
    expect(suggest(fixture()).status).toBe('no_improvement');
    expect(suggest(fixture('break')).status).toBe('no_improvement');
  });

  it('tests short reallocations and preserves backup as other operators leave', () => {
    const model = allocationFixture();
    const original = suggestStaffingChange(model, at('11:00'), at('12:00'), 'sample');
    expect(original.status).toBe('suggested');
    if (original.status !== 'suggested') throw new Error('Expected allocation');
    expect(original.change.to! - original.change.from!).toBeLessThanOrEqual(30 * 60000);
    // A substantial waiting improvement can have a modest balance trade-off.
    // Report it rather than claiming every useful option makes load more even.
    expect(original.assessment.workload.after.spread).toBeGreaterThan(
      original.assessment.workload.before.spread!,
    );
    expect(original.assessment.percent).toBeGreaterThan(25);
    model.availability.find((a) => a.shift_id === 'sam')!.ended_at = new Date(
      at('11:15'),
    ).toISOString();
    const manual = simulate(
      model,
      at('11:00'),
      at('12:00'),
      [{ operatorId: 'maria', assignmentIds: ['insurance'], from: at('11:00'), to: at('12:00') }],
      'sample',
      { recordedArrivals: true },
    )!;
    expect(manual.accounting!.backupLossMinutes).toBeGreaterThan(0);
    const result = suggestStaffingChange(model, at('11:00'), at('12:00'), 'sample');
    if (result.status === 'suggested')
      expect(
        simulate(model, result.from, result.to, [result.change], 'sample', {
          recordedArrivals: true,
        })!.accounting!.backupLossMinutes,
      ).toBe(0);
  });

  it('does not invent a qualification, off-shift staff or a remaining service duration', () => {
    expect(suggest(fixture('skills')).status).toBe('no_improvement');
    const row = fixture();
    row.model.shifts[2].ended_at = new Date(at('10:50')).toISOString();
    expect(suggest(row).status).toBe('no_improvement');
    expect(suggest(fixture('overrun'), '14:20').status).toBe('unknown');
  });

  it('leaves quiet days and missing configuration explicit', () => {
    const row = fixture();
    row.model.events = [];
    row.model.sessions = [];
    expect(suggest(row).status).toBe('no_demand');
    row.model.config = [];
    expect(suggest(row).status).toBe('unknown');
  });

  it('respects pause, shift and eligibility boundaries instead of extending the override', () => {
    const row = fixture();
    row.model.availability.find(
      (a) => a.shift_id === row.model.shifts[2].id && ms(a.started_at) > at('11:00'),
    )!.started_at = new Date(at('11:20')).toISOString();
    row.model.eligibility.find((e) => e.operator_id === row.operators[2].id)!.effective_to =
      new Date(at('11:10')).toISOString();
    const result = suggest(row);
    // A slower service cannot finish inside this short grant. Do not recommend
    // it by silently borrowing additional time after availability/eligibility ends.
    expect(result.status).toBe('no_improvement');
    const state = snapshot(row.model, at('11:00'))!;
    if (result.status === 'suggested')
      expect(
        result.change.assignmentIds.every((id) =>
          state.operators.find((o) => o.id === result.change.operatorId)!.assignments.includes(id),
        ),
      ).toBe(true);
  });

  it('chooses a busy recorded hour on an untouched historical day, not the empty opening', () => {
    const row = fixture();
    row.model.today = '2026-10-16';
    expect(historicalSuggestionPeriods(row.model, row.id)[0].from).toBe(at('11:00'));
    const result = suggestStaffingChange(row.model, at('09:00'), at('10:00'), row.id, {
      chooseHistoricalPeriod: true,
    });
    expect(result.status).toBe('no_improvement');
    expect(result.tested).toBeLessThanOrEqual(24);
  });

  it('does not claim an allocation improvement when matching already uses the shared pool well', () => {
    const row = sharedFixture();
    const result = suggest(row);
    expect(result.status).toBe('no_improvement');
    if (result.status === 'suggested') {
      expect(result.kind).toBe('allocation');
      expect(result.change.assignmentIds).toHaveLength(1);
      const before = simulate(row.model, result.from, result.to, [], row.id, {
        recordedArrivals: true,
      })!;
      const after = simulate(row.model, result.from, result.to, [result.change], row.id, {
        recordedArrivals: true,
      })!;
      expect(after.capacityMinutes).toBe(before.capacityMinutes);
      expect(after.comparison!.waitingTicketMinutes).toBeLessThan(
        before.comparison!.waitingTicketMinutes,
      );
    }
  });

  it('rejects a locally beneficial move that increases waiting in another shared queue', () => {
    const row = fixture('skills');
    const [a, b] = row.categories.map((c) => c.id);
    const q = row.model.config.find((c) => c.kind === 'queue')!;
    q.data.slot_duration = 10;
    row.model.config.push({
      ...q,
      entity_id: 'other',
      data: { ...q.data, queueId: 'other', slot_duration: 30 },
    });
    row.model.config.find((c) => c.entity_id === b)!.data.queueId = 'other';
    row.model.eligibility = row.model.eligibility.filter(
      (e) => e.operator_id !== row.operators[2].id,
    );
    row.model.eligibility.push({
      operator_id: row.operators[0].id,
      assignment_id: b,
      effective_from: row.model.coverageStart,
      effective_to: null,
    });
    row.model.config.push({
      kind: 'membership',
      entity_id: 'shared-member',
      effective_from: row.model.coverageStart,
      effective_to: null,
      data: { queueId: 'other', operator_id: row.operators[0].id, status: 'active' },
    });
    row.model.config.find(
      (c) => c.kind === 'membership' && c.data.operator_id === row.operators[1].id,
    )!.data.queueId = 'other';
    const template = row.model.events[0];
    row.model.events = Array.from({ length: 10 }, (_, i) => ({
      ...template,
      id: i,
      ticket_id: `t${i}`,
      status: 'waiting',
      assignment_id: i < 4 ? b : a,
      queue_id: i < 4 ? 'other' : row.id,
      at: new Date(at('10:00')).toISOString(),
      slot_start: new Date(at('11:00')).toISOString(),
      service_start: null,
      completion_time: null,
    }));
    row.model.sessions = [];
    const change = { operatorId: row.operators[0].id, assignmentIds: [a], available: true };
    const before = simulate(row.model, at('11:00'), at('12:00'), [], row.id, {
      recordedArrivals: true,
    })!.comparison!;
    const after = simulate(row.model, at('11:00'), at('12:00'), [change], row.id, {
      recordedArrivals: true,
    })!.comparison!;
    expect(after.waitingTicketMinutes).toBeLessThan(before.waitingTicketMinutes);
    expect(after.impacts.find((i) => i.queueId === 'other')!.waitingTicketMinutes).toBeGreaterThan(
      before.impacts.find((i) => i.queueId === 'other')!.waitingTicketMinutes,
    );
    expect(suggest(row).status).toBe('no_improvement');
  });
});
