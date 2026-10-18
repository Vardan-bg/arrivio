import { expect, it } from 'vitest';
import {
  whatIfFixtures,
  largeOperationsDefinition,
} from '../scripts/lib/operations-what-if-data.mjs';
import { durationEstimator, type OperationsTimeline } from '../src/lib/operations';
const row = () =>
  whatIfFixtures('2026-10-15', undefined, [largeOperationsDefinition])[0]
    .model as OperationsTimeline;
const cutoff = Date.parse('2026-10-15T11:00:00+04:00');
it('uses only reliable samples completed by Start, with planned floors and a slower sensitivity', () => {
  const m = row(),
    q = m.config.find((c) => c.kind === 'queue')!.entity_id,
    a = m.config.find((c) => c.kind === 'assignment')!.entity_id;
  const d = durationEstimator(m, cutoff),
    e = d.evidence(q, a);
  expect(e.source).toBe('queue');
  expect(e.samples).toBe(39);
  expect(e.mean).toBeCloseTo(11.87, 2);
  expect(d.estimate(q, a, 10)).toBeCloseTo(11.87, 2);
  expect(durationEstimator(m, cutoff, 'conservative').estimate(q, a, 10)).toBeGreaterThan(
    d.estimate(q, a, 10)!,
  );
  expect(durationEstimator(m, cutoff, 'planned').estimate(q, a, 10)).toBe(10);
  m.events = m.events.filter((e) => Date.parse(e.at) <= cutoff);
  m.sessions = m.sessions.filter((s) => s.ended_at && Date.parse(s.ended_at) <= cutoff);
  expect(durationEstimator(m, cutoff).evidence(q, a)).toEqual(e);
});
it('does not learn service times from cancellations, missing starts or future finishes', () => {
  const m = row(),
    q = m.config[0].entity_id,
    a = m.config[1].entity_id;
  m.sessions.forEach((s) => (s.start_known = false));
  expect(durationEstimator(m, cutoff).evidence(q, a).source).toBe('planned');
  expect(durationEstimator(m, cutoff).estimate(q, a, 10)).toBe(10);
  expect(durationEstimator(m, cutoff).estimate(q, a, null)).toBeNull();
});
