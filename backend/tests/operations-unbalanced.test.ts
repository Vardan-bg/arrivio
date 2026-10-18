import { describe, expect, it } from 'vitest';
import {
  whatIfFixtures,
  largeOperationsDefinition,
} from '../scripts/lib/operations-what-if-data.mjs';
import { unbalancedDefinitions } from '../scripts/lib/operations-unbalanced-data.mjs';
import { simulate, snapshot, ms, type OperationsTimeline } from '../src/lib/operations';
import {
  suggestStaffingChange,
  verifiedStaffingImprovement,
} from '../src/lib/operations-suggestions';
const fixtures = () =>
  whatIfFixtures('2026-10-15', undefined, unbalancedDefinitions).map((row) => ({
    ...row,
    model: row.model as OperationsTimeline,
  }));
function renamed(m: OperationsTimeline, offset: number) {
  const x = structuredClone(m),
    ids = x.operators.map((o) => o.id).sort(),
    map = new Map(ids.map((id, i) => [id, `renamed-${(i + offset) % ids.length}`]));
  x.operators.reverse().forEach((o) => (o.id = map.get(o.id)!));
  x.eligibility.forEach((e) => (e.operator_id = map.get(e.operator_id)!));
  x.shifts.forEach((s) => (s.operator_id = map.get(s.operator_id)!));
  x.sessions.forEach((s) => {
    if (s.operator_id) s.operator_id = map.get(s.operator_id)!;
  });
  x.config.forEach((c) => {
    if (c.data.operator_id) c.data.operator_id = map.get(c.data.operator_id)!;
  });
  return x;
}
describe('deliberately unbalanced operational days', () => {
  it('does not turn a paused reserve into a short attendance intervention', () => {
    const row = fixtures()[0],
      from = ms('2026-10-15T11:00:00+04:00'),
      to = from + 1800000;
    const result = suggestStaffingChange(row.model, from, to, row.id);
    expect(result.status).toBe('no_improvement');
  });
  it('has non-overlapping real services, eligibility at service start, cancellations before/during service and reliable history', () => {
    for (const row of fixtures()) {
      const m = row.model;
      expect(m.events.filter((e) => e.status === 'cancelled' && !e.service_start)).toHaveLength(1);
      expect(m.events.filter((e) => e.status === 'cancelled' && e.service_start)).toHaveLength(1);
      for (const e of m.events.filter((e) => e.status === 'cancelled'))
        expect(e.actor_id).toBe(row.tickets.find((t) => t.id === e.ticket_id)!.userId);
      for (const op of m.operators) {
        const ss = m.sessions
          .filter((s) => s.operator_id === op.id)
          .sort((a, b) => ms(a.started_at) - ms(b.started_at));
        for (let i = 1; i < ss.length; i++)
          expect(ms(ss[i - 1].ended_at!)).toBeLessThanOrEqual(ms(ss[i].started_at));
        for (const s of ss) {
          expect(ms(s.ended_at!)).toBeGreaterThan(ms(s.started_at));
          expect(ms(s.ended_at!)).toBeLessThanOrEqual(ms(m.dayStart) + 17 * 3600000);
          expect(
            m.eligibility.some(
              (e) =>
                e.operator_id === op.id &&
                e.assignment_id === s.assignment_id &&
                ms(e.effective_from) <= ms(s.started_at) &&
                (!e.effective_to || ms(s.started_at) < ms(e.effective_to)),
            ),
          ).toBe(true);
        }
      }
    }
  });
  it.each([0, 1, 2])(
    'conserves resources and gives ID-independent comparisons/recommendations in scenario %s',
    (index) => {
      const row = fixtures()[index],
        m = row.model,
        from = ms(`2026-10-15T${row.at}:00+04:00`),
        to = from + 3600000;
      const original = JSON.stringify(m),
        before = simulate(m, from, to, [], row.id, { recordedArrivals: true })!;
      expect(before.unknown).toBe(false);
      const a = before.accounting!;
      expect(a.tickets).toBe(
        a.completed + a.waiting + a.inService + a.withdrawn + a.pendingOutcome,
      );
      expect(a.operatorBusyMinutes).toBeLessThanOrEqual(before.capacityMinutes! + 1e-6);
      const proposal = suggestStaffingChange(m, from, to, row.id);
      expect(proposal.tested).toBeLessThanOrEqual(24);
      for (const offset of [1, 2, 4]) {
        const remapped = renamed(m, offset),
          other = simulate(remapped, from, to, [], row.id, { recordedArrivals: true })!;
        expect(other.comparison).toEqual(before.comparison);
        expect(other.accounting).toEqual(before.accounting);
        const p = suggestStaffingChange(remapped, from, to, row.id);
        expect(p.status).toBe(proposal.status);
        if (p.status === 'suggested' && proposal.status === 'suggested')
          expect(p.assessment.sensitivity).toEqual(proposal.assessment.sensitivity);
      }
      if (proposal.status === 'suggested')
        for (const durationAssumption of ['adaptive', 'conservative'] as const) {
          const base = simulate(m, from, to, [], row.id, {
              recordedArrivals: true,
              durationAssumption,
            })!,
            changed = simulate(m, from, to, [proposal.change], row.id, {
              recordedArrivals: true,
              durationAssumption,
            })!;
          expect(changed.unknown).toBe(false);
          expect(verifiedStaffingImprovement(base.comparison!, changed.comparison!, row.id)).toBe(
            true,
          );
          expect(changed.accounting!.tickets).toBe(base.accounting!.tickets);
        }
      expect(JSON.stringify(m)).toBe(original);
    },
  );
  it('identifies a shared pool of three people, not six independent capacities', () => {
    const row = fixtures()[1],
      from = ms('2026-10-15T11:00:00+04:00');
    const r = simulate(row.model, from, from + 3600000, [], row.id, { recordedArrivals: true })!;
    expect(r.capacityMinutes).toBe(180);
    expect(r.comparison!.waiting).toBeGreaterThan(20);
    expect(suggestStaffingChange(row.model, from, from + 3600000, row.id).status).toBe(
      'no_improvement',
    );
  });
  it('rejects the reviewed fragile 10-by-10 proposal instead of optimizing tiny noise', () => {
    const row = whatIfFixtures('2026-10-15', undefined, [largeOperationsDefinition])[0],
      from = ms('2026-10-15T11:00:00+04:00');
    expect(
      suggestStaffingChange(row.model as OperationsTimeline, from, from + 3600000, row.id).status,
    ).toBe('no_improvement');
  });
  it('retains actual staffing transitions and finishes work before a short hypothetical move', () => {
    const row = fixtures()[2],
      m = row.model,
      from = ms('2026-10-15T11:20:00+04:00'),
      to = from + 3600000;
    const current = snapshot(m, from)!;
    expect(current.operators.some((o) => o.serving.length)).toBe(true);
    const op = current.operators.find((o) => o.serving.length && o.assignments.length > 1)!;
    const edit = {
      operatorId: op.id,
      assignmentIds: [op.assignments.find((id) => id !== op.serving[0].assignment_id)!],
      available: true,
      from: from + 60000,
      to: from + 16 * 60000,
    };
    const r = simulate(m, from, to, [edit], row.id, { recordedArrivals: true })!;
    expect(r.unknown).toBe(false);
    expect(r.accounting!.starts).toBe(r.accounting!.completed + r.accounting!.inService);
    expect(
      snapshot(m, ms('2026-10-15T13:10:00+04:00'))!.operators.find(
        (o) => o.id === m.operators[0].id,
      )!.onShift,
    ).toBe(false);
    expect(
      snapshot(m, ms('2026-10-15T12:40:00+04:00'))!.operators.find(
        (o) => o.id === m.operators[2].id,
      )!.assignments,
    ).not.toContain(row.categories[0].id);
  });
});
