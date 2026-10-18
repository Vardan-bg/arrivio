import { describe, expect, it } from 'vitest';
import { workloadDefinition } from '../scripts/lib/operations-workload-data.mjs';
import { whatIfFixtures } from '../scripts/lib/operations-what-if-data.mjs';
import { ms, simulate, snapshot, summarize, type OperationsTimeline } from '../src/lib/operations';
import { operatorPressure } from '../src/lib/operations-pressure';
import { suggestCategoryConfiguration } from '../src/lib/operations-configurations';

const fixture = () => {
  const row = whatIfFixtures('2026-10-15', undefined, [workloadDefinition])[0];
  return { ...row, model: row.model as OperationsTimeline };
};
const from = ms('2026-10-15T09:00:00+04:00');
const to = ms('2026-10-15T17:00:00+04:00');

describe('uneven work without service delays demo', () => {
  it('records 80% versus 14% utilization with identical attendance, no overlapping work and all tickets on time', () => {
    const row = fixture();
    expect(row.tickets).toHaveLength(106);
    const summary = summarize(row.model, from, to, row.id)!;
    expect(summary.completed).toBe(106);
    expect(summary.cancelled).toBe(0);
    expect(summary.serviceMinutes).toBe(848);
    for (const [i, op] of row.operators.entries()) {
      const actual = summary.operators.find((o) => o.id === op.id)!;
      expect(actual.availableMinutes).toBe(450);
      expect(actual.completedParticipations).toBe(i < 2 ? 45 : 8);
      expect(actual.busyShare).toBeCloseTo(i < 2 ? 0.8 : 64 / 450);
      const sessions = row.model.sessions
        .filter((s) => s.operator_id === op.id)
        .sort((a, b) => ms(a.started_at) - ms(b.started_at));
      for (let j = 1; j < sessions.length; j++)
        expect(ms(sessions[j - 1].ended_at!)).toBeLessThanOrEqual(ms(sessions[j].started_at));
      for (const s of sessions) {
        expect(
          row.model.eligibility.some(
            (e) => e.operator_id === op.id && e.assignment_id === s.assignment_id,
          ),
        ).toBe(true);
        expect(
          row.model.availability.some(
            (a) =>
              a.shift_id === row.model.shifts[i].id &&
              ms(a.started_at) <= ms(s.started_at) &&
              ms(a.ended_at!) >= ms(s.ended_at!),
          ),
        ).toBe(true);
      }
    }
    for (const ticket of row.tickets) {
      expect(ms(ticket.created)).toBeLessThan(ms(ticket.slot));
      expect(ticket.start).toBe(ticket.slot);
      expect(ms(ticket.finish)).toBeLessThan(ms(ticket.slotEnd));
    }
    const now = snapshot(row.model, ms('2026-10-15T11:35:00+04:00'), row.id)!;
    expect(now.operators.filter((o) => o.serving.length)).toHaveLength(2);
    expect(now.operators.every((o) => o.available)).toBe(true);
    const pressure = operatorPressure(row.model, from, to)!;
    expect(
      pressure.flatMap((o) => o.points).filter((p) => p.slots !== null).length,
    ).toBeGreaterThan(0);
    expect(pressure.flatMap((o) => o.points).every((p) => p.slots === null || p.slots === 0)).toBe(
      true,
    );
    const at = ms('2026-10-15T11:35:00+04:00');
    const activity = row.operators.map(
      (op) => pressure.find((p) => p.id === op.id)!.points.find((p) => p.at === at)!.activity!,
    );
    expect(activity[0]).toBeGreaterThan(0.7);
    expect(activity[1]).toBeGreaterThan(0.7);
    expect(activity[2]).toBeLessThan(0.01);
    expect(activity[3]).toBeLessThan(0.01);
  });

  it.each(['adaptive', 'conservative'] as const)(
    'redistributes categories without extra attendance or lost work (%s durations)',
    (durationAssumption) => {
      const row = fixture();
      const saved = JSON.stringify(row.model);
      const options = {
        retrospective: true,
        configuration: true,
        recordedArrivals: true,
        durationAssumption,
      };
      const baseline = simulate(row.model, from, to, [], row.id, options)!;
      const allocation = [[0], [2], [1, 4], [3, 5]];
      const changes = row.operators.map((op, i) => ({
        operatorId: op.id,
        assignmentIds: allocation[i].map((c) => row.categories[c].id),
        queueId: row.id,
      }));
      const balanced = simulate(row.model, from, to, changes, row.id, options)!;
      expect(baseline.unknown).toBe(false);
      expect(balanced.unknown).toBe(false);
      for (const result of [baseline, balanced]) {
        expect(result.comparison!.completed).toBe(106);
        expect(result.comparison!.waitingTicketMinutes).toBe(0);
        expect(result.comparison!.maxDelayMinutes).toBe(0);
        expect(result.comparison!.waiting).toBe(0);
        expect(result.accounting!.tickets).toBe(106);
        expect(result.accounting!.operatorBusyMinutes).toBeCloseTo(
          result.accounting!.serviceMinutes,
        );
      }
      expect(balanced.capacityMinutes).toBe(baseline.capacityMinutes);
      expect(balanced.accounting!.serviceMinutes).toBeCloseTo(baseline.accounting!.serviceMinutes);
      expect(balanced.workload!.maximum!).toBeLessThan(baseline.workload!.maximum!);
      expect(balanced.workload!.spread!).toBeLessThan(0.2);
      expect(balanced.workload!.spread!).toBeLessThan(baseline.workload!.spread! / 2);
      expect(JSON.stringify(row.model)).toBe(saved);
    },
  );

  it('recommends balanced work without inventing waiting-time savings or extra capacity', () => {
    const row = fixture();
    const saved = JSON.stringify(row.model);
    const result = suggestCategoryConfiguration(row.model, from, to, row.id);
    expect(result.status).toBe('suggested');
    if (result.status !== 'suggested') throw new Error('Expected a workload recommendation');
    expect(result.assessment.objective).toBe('balance');
    expect(result.tested).toBeLessThanOrEqual(24);
    expect(result.assessment.waitingSaved).toBe(0);
    expect(result.assessment.percent).toBe(0);
    expect(result.assessment.balanceGain).toBeGreaterThan(0.25);
    expect(result.assessment.regressions).toEqual([]);
    expect(result.assessment.tradeoff).toBe(false);
    expect(result.assessment.confidence).toBe('limited');
    expect(result.assessment.conditionalAssignments.length).toBeGreaterThan(0);
    expect(
      result.changes.every(
        (c) => c.available === undefined && c.from === undefined && c.to === undefined,
      ),
    ).toBe(true);
    expect(result.assessment.workload.after.maximum).toBeCloseTo(0.533333);
    expect(result.assessment.workload.after.spread).toBeLessThan(0.13);
    for (const r of result.assessment.sensitivity) {
      expect(r.before.completed).toBe(106);
      expect(r.after).toEqual(r.before);
    }
    expect(JSON.stringify(row.model)).toBe(saved);
  });
});
