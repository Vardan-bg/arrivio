import { describe, expect, it } from 'vitest';
import {
  whatIfFixtures,
  largeOperationsDefinition,
} from '../scripts/lib/operations-what-if-data.mjs';
import {
  ms,
  simulate,
  snapshot,
  summarize,
  type OperationsTimeline,
  type StaffOverride,
} from '../src/lib/operations';

const fixtures = whatIfFixtures('2026-10-15').map((row) => ({
  ...row,
  model: row.model as OperationsTimeline,
}));
const largeRow = whatIfFixtures('2026-10-15', undefined, [largeOperationsDefinition])[0];
const large = { ...largeRow, model: largeRow.model as OperationsTimeline };
const fixture = (key: string) => fixtures.find((row) => row.key === key)!;
const at = (time: string) => ms(`2026-10-15T${time}:00+04:00`);
const estimate = (key: string, time: string, overrides: StaffOverride[] = []) => {
  const row = fixture(key);
  return simulate(
    row.model as OperationsTimeline,
    at(time),
    at(time) + 3600000,
    overrides,
    row.id,
  )!;
};

describe('local What-if fixtures', () => {
  it('keeps facts in their selected day and never overlaps an operator service or break', () => {
    const ids = new Set<string>();
    for (const row of [...fixtures, large]) {
      expect(ids.has(row.id)).toBe(false);
      ids.add(row.id);
      for (const ticket of row.tickets) {
        expect(ms(ticket.created)).toBeLessThan(ms(ticket.slot));
        expect(ms(ticket.start)).toBeGreaterThanOrEqual(ms(ticket.slot));
        expect(ms(ticket.finish)).toBeLessThanOrEqual(at('17:00'));
        expect(ids.has(ticket.userId)).toBe(false);
        ids.add(ticket.userId);
      }
      for (const operator of row.operators) {
        const sessions = row.model.sessions
          .filter((s) => s.operator_id === operator.id)
          .sort((a, b) => ms(a.started_at) - ms(b.started_at));
        for (let i = 1; i < sessions.length; i++)
          expect(ms(sessions[i - 1].ended_at!)).toBeLessThanOrEqual(ms(sessions[i].started_at));
        const shift = row.model.shifts.find((s) => s.operator_id === operator.id)!;
        for (const session of sessions)
          expect(
            row.model.availability.some(
              (a) =>
                a.shift_id === shift.id &&
                ms(a.started_at) <= ms(session.started_at) &&
                ms(a.ended_at!) >= ms(session.ended_at!),
            ),
          ).toBe(true);
      }
    }
  });

  it('reduces the surge backlog with immediate help and less with delayed help', () => {
    const row = fixture('surge');
    const change = {
      operatorId: row.operators[2].id,
      assignmentIds: [row.categories[0].id],
      available: true,
    };
    const baseline = estimate('surge', '11:00');
    const immediate = estimate('surge', '11:00', [change]);
    const delayed = estimate('surge', '11:00', [{ ...change, from: at('11:30') }]);
    expect(baseline.unknown).toBe(false);
    expect(baseline.backlogMinutes).toBeGreaterThan(0);
    expect(immediate.backlogMinutes).toBeLessThan(baseline.backlogMinutes!);
    expect(delayed.backlogMinutes).toBeGreaterThan(immediate.backlogMinutes!);
    expect(delayed.backlogMinutes).toBeLessThan(baseline.backlogMinutes!);
  });

  it('improves uneven allocation only when the helper gains the busy qualification', () => {
    const row = fixture('skills');
    const baseline = estimate('skills', '11:00');
    const unchanged = estimate('skills', '11:00', [
      { operatorId: row.operators[1].id, assignmentIds: [row.categories[1].id], available: true },
    ]);
    const changed = estimate('skills', '11:00', [
      {
        operatorId: row.operators[1].id,
        assignmentIds: row.categories.map((c) => c.id),
        available: true,
      },
    ]);
    expect(baseline.unknown).toBe(false);
    expect(unchanged.backlogMinutes).toBe(baseline.backlogMinutes);
    expect(changed.backlogMinutes).toBeLessThan(baseline.backlogMinutes!);
  });

  it('exposes zero capacity during simultaneous breaks and improves with restored availability', () => {
    const row = fixture('break');
    const state = snapshot(row.model as OperationsTimeline, at('11:00'))!;
    expect(state.operators.every((op) => op.onShift && !op.available)).toBe(true);
    const baseline = estimate('break', '11:00');
    const changed = estimate('break', '11:00', [
      { operatorId: row.operators[0].id, assignmentIds: [row.categories[0].id], available: true },
    ]);
    expect(baseline.capacityMinutes).toBe(0);
    expect(changed.backlogMinutes).toBeLessThan(baseline.backlogMinutes!);
  });

  it('keeps overrunning service unknown and recovers only after its recorded finish', () => {
    expect(estimate('overrun', '14:05').unknown).toBe(false);
    expect(estimate('overrun', '14:20')).toMatchObject({
      unknown: true,
      reason: 'ongoing_unknown',
      backlogMinutes: null,
    });
    expect(estimate('overrun', '14:50').unknown).toBe(false);
  });
  it('populates exactly ten operators and categories with shared coverage and measured work', () => {
    expect(large.operators).toHaveLength(10);
    expect(large.categories).toHaveLength(10);
    expect(large.tickets).toHaveLength(260);
    for (const op of large.operators)
      expect(large.model.eligibility.filter((e) => e.operator_id === op.id)).toHaveLength(2);
    for (const category of large.categories)
      expect(large.model.eligibility.filter((e) => e.assignment_id === category.id)).toHaveLength(
        2,
      );
    const state = snapshot(large.model, at('11:30'), large.id)!;
    expect(state.operators).toHaveLength(10);
    expect(state.assignments).toHaveLength(10);
    const totals = summarize(large.model, at('08:00'), at('17:00'), large.id)!;
    expect(totals.completed).toBe(260);
    expect(
      totals.operators.every(
        (op) => op.completedParticipations !== null && op.completedParticipations > 0,
      ),
    ).toBe(true);
    expect(totals.assignments.every((category) => category.completed > 0)).toBe(true);
    const copies = new Map<string, number>();
    for (const ticket of large.tickets) {
      const key = ticket.assignment + ticket.slot;
      copies.set(key, (copies.get(key) ?? 0) + 1);
    }
    expect(Math.max(...copies.values())).toBeLessThanOrEqual(2);
    const before = JSON.stringify(large.model);
    expect(
      simulate(large.model, at('10:00'), at('11:00'), [], large.id, { recordedArrivals: true })!
        .unknown,
    ).toBe(false);
    expect(JSON.stringify(large.model)).toBe(before);
  });
});
