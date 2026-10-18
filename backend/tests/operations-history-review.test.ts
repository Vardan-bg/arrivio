import { expect, it } from 'vitest';
import { allocationFixture } from './fixtures/operations-allocation';
import { configurationFixture } from './fixtures/operations-configuration';
import { overallOperatorPressure } from '../src/lib/operations-pressure';
import {
  durationEstimator,
  slotDurationReference,
  simulate,
  ms,
  configurationAssignments,
} from '../src/lib/operations';
import {
  configurationBenefit,
  suggestCategoryConfiguration,
} from '../src/lib/operations-configurations';
import {
  operationsWorkingRange,
  operationsRangeTime,
  operationsTimeEntry,
  moveOperationsBoundary,
} from '../src/lib/operations-range';

const at = (time: string) => ms(`2026-10-15T${time}:00+04:00`);

it('aggregates each available operator once, before clipping, with honest gaps for missing evidence', () => {
  const m = allocationFixture();
  m.availability = m.availability.filter((a) => a.shift_id !== 'sam');
  m.eligibility.push({ ...m.eligibility[0] });
  const series = [
    {
      id: 'alex',
      points: [
        { at: at('11:00'), slots: 6, activity: 0.8 },
        { at: at('11:10'), slots: 6, activity: 0.8 },
      ],
    },
    {
      id: 'maria',
      points: [
        { at: at('11:00'), slots: 0, activity: 0.2 },
        { at: at('11:10'), slots: 0, activity: 0.2 },
      ],
    },
    {
      id: 'sam',
      points: [
        { at: at('11:00'), slots: 9 },
        { at: at('11:10'), slots: 9 },
      ],
    },
  ];
  expect(
    overallOperatorPressure(m, at('11:00'), at('11:10'), 'sample', series).every(
      (p) => p.slots === 3,
    ),
  ).toBe(true);
  expect(
    overallOperatorPressure(m, at('11:00'), at('11:10'), 'sample', series).every(
      (p) => p.activity === 0.5,
    ),
  ).toBe(true);
  const unknown = series.map((s) =>
    s.id === 'maria' ? { ...s, points: s.points.map((p) => ({ ...p, slots: null })) } : s,
  );
  expect(
    overallOperatorPressure(m, at('11:00'), at('11:10'), 'sample', unknown).every(
      (p) => p.slots === null && p.activity === null,
    ),
  ).toBe(true);
  m.availability.find((a) => a.shift_id === 'maria')!.ended_at = '2026-10-15T11:05:00+04:00';
  expect(
    overallOperatorPressure(m, at('11:00'), at('11:10'), 'sample', series).find(
      (p) => p.at === at('11:05'),
    )?.slots,
  ).toBe(6);
  m.eligibility
    .filter((e) => e.operator_id === 'alex')
    .forEach((e) => {
      e.effective_to = '2026-10-15T11:05:00+04:00';
    });
  m.sessions.push({
    ...m.sessions[0],
    id: 'ongoing-after-eligibility',
    operator_id: 'alex',
    started_at: '2026-10-15T11:00:00+04:00',
    ended_at: '2026-10-15T11:10:00+04:00',
  });
  expect(
    overallOperatorPressure(m, at('11:00'), at('11:10'), 'sample', series).find(
      (p) => p.at === at('11:05'),
    )?.slots,
  ).toBe(6);
  m.config[0].effective_to = '2026-10-15T11:05:00+04:00';
  expect(
    overallOperatorPressure(m, at('11:00'), at('11:10'), 'sample', series).find(
      (p) => p.at === at('11:05'),
    )?.slots,
  ).toBeNull();
});

it('finds useful whole-period overlap without adding work hours or a short intervention window', () => {
  const m = configurationFixture(),
    result = suggestCategoryConfiguration(m, at('08:00'), at('16:30'), 'sample');
  expect(result.status).toBe('suggested');
  if (result.status !== 'suggested') throw new Error('Expected useful category configuration');
  expect(result.changes).toEqual([
    { operatorId: 'sam', assignmentIds: ['banking', 'insurance'], queueId: 'sample' },
  ]);
  expect(result.assessment.waitingSaved).toBe(190);
  expect(result.assessment.workload.after.spread).toBeLessThan(
    result.assessment.workload.before.spread!,
  );
  expect(result.assessment.sensitivity.every((s) => s.saved > 0)).toBe(true);
  expect(result.assessment.sensitivity[0].before).not.toHaveProperty('trace');
});
it('keeps whole-period automatic results independent of operator IDs and input order', () => {
  const original = configurationFixture(),
    renamed = structuredClone(original);
  const ids = new Map(original.operators.map((o, i) => [o.id, `renamed-${9 - i}`]));
  renamed.operators.reverse().forEach((o) => (o.id = ids.get(o.id)!));
  renamed.eligibility.reverse().forEach((o) => (o.operator_id = ids.get(o.operator_id)!));
  renamed.shifts.forEach((o) => (o.operator_id = ids.get(o.operator_id)!));
  renamed.sessions.forEach((s) => {
    if (s.operator_id) s.operator_id = ids.get(s.operator_id)!;
  });
  renamed.config.forEach((c) => {
    if (c.data.operator_id) c.data.operator_id = ids.get(c.data.operator_id)!;
  });
  const a = suggestCategoryConfiguration(original, at('08:00'), at('16:30'), 'sample'),
    b = suggestCategoryConfiguration(renamed, at('08:00'), at('16:30'), 'sample');
  expect(a.status).toBe('suggested');
  expect(b.status).toBe('suggested');
  if (a.status !== 'suggested' || b.status !== 'suggested')
    throw new Error('Expected recommendation');
  expect(b.assessment).toEqual(a.assessment);
  expect(b.changes).toEqual(a.changes.map((c) => ({ ...c, operatorId: ids.get(c.operatorId)! })));
});
it('matches the best robust single-operator allocation on a small exhaustive review', () => {
  const m = configurationFixture(),
    from = at('08:00'),
    to = at('16:30');
  const run = (changes: Parameters<typeof simulate>[3], mode: 'adaptive' | 'conservative') =>
    simulate(m, from, to, changes, 'sample', {
      retrospective: true,
      configuration: true,
      recordedArrivals: true,
      durationAssumption: mode,
    })!;
  const base = run([], 'adaptive'),
    slowBase = run([], 'conservative');
  let best = 0,
    tested = 0;
  // Exhaust all nonempty permitted category sets for a one-person change.
  for (const operator of m.operators)
    for (const assignmentIds of [['banking'], ['insurance'], ['banking', 'insurance']]) {
      if (
        !assignmentIds.every((id) =>
          configurationAssignments(m, operator.id, from, to).includes(id),
        )
      )
        continue;
      tested++;
      const changes = [{ operatorId: operator.id, assignmentIds, queueId: 'sample' }],
        a = run(changes, 'adaptive'),
        b = run(changes, 'conservative');
      if (configurationBenefit(base, a, 'sample') && configurationBenefit(slowBase, b, 'sample'))
        best = Math.max(
          best,
          Math.min(
            base.comparison!.waitingTicketMinutes - a.comparison!.waitingTicketMinutes,
            slowBase.comparison!.waitingTicketMinutes - b.comparison!.waitingTicketMinutes,
          ),
        );
    }
  const suggested = suggestCategoryConfiguration(m, from, to, 'sample');
  expect(tested).toBe(7);
  expect(suggested.status).toBe('suggested');
  if (suggested.status !== 'suggested') throw new Error('Expected recommendation');
  expect(Math.min(...suggested.assessment.sensitivity.map((s) => s.saved))).toBe(best);
});
it('keeps predictive estimates intact while retrospective evidence may be shorter than the historical plan', () => {
  const m = allocationFixture(),
    q = m.config[0];
  q.data.slot_duration = 20;
  expect(durationEstimator(m, at('07:59')).evidence('sample', 'banking').source).toBe('planned');
  expect(durationEstimator(m, at('12:00')).estimate('sample', 'banking', 20)).toBe(20);
  expect(
    durationEstimator(m, at('12:00'), 'adaptive', { retrospective: true }).estimate(
      'sample',
      'banking',
      20,
    ),
  ).toBe(10);
  expect(
    durationEstimator(m, at('08:15'), 'adaptive', { retrospective: true }).evidence(
      'sample',
      'banking',
    ).source,
  ).toBe('planned');
});
it('allows a substantial backup trade-off but never new uncovered demand or overload', () => {
  const m = configurationFixture(),
    from = at('08:00'),
    to = at('16:30'),
    options = { retrospective: true, configuration: true, recordedArrivals: true },
    before = simulate(m, from, to, [], 'sample', options)!,
    after = simulate(
      m,
      from,
      to,
      [{ operatorId: 'sam', assignmentIds: ['banking', 'insurance'], queueId: 'sample' }],
      'sample',
      options,
    )!;
  after.accounting!.backupLossMinutes = 1;
  expect(configurationBenefit(before, after, 'sample')).toBe('tradeoff');
  after.accounting!.uncoveredMinutes = before.accounting!.uncoveredMinutes + 1;
  expect(configurationBenefit(before, after, 'sample')).toBeNull();
  after.accounting!.uncoveredMinutes = before.accounting!.uncoveredMinutes;
  after.workload!.maximum = 1.1;
  expect(configurationBenefit(before, after, 'sample')).toBeNull();
});
it('preserves another queue’s categories when changing this queue’s allocation', () => {
  const m = configurationFixture();
  m.config.push(
    { ...m.config[0], entity_id: 'other' },
    {
      ...m.config.find((c) => c.entity_id === 'banking')!,
      entity_id: 'other-service',
      data: { queueId: 'other', name: 'Other service' },
    },
  );
  m.eligibility.push({
    operator_id: 'alex',
    assignment_id: 'other-service',
    effective_from: m.coverageStart,
    effective_to: null,
  });
  m.events.push(
    ...Array.from({ length: 3 }, (_, i) => ({
      ...m.events.find((e) => e.ticket_id.startsWith('waiting-'))!,
      id: 9000 + i,
      ticket_id: `other-ticket-${i}`,
      ticket_number: `Other ${i}`,
      queue_id: 'other',
      assignment_id: 'other-service',
    })),
  );
  const options = { retrospective: true, configuration: true, recordedArrivals: true },
    before = simulate(m, at('11:00'), at('12:00'), [], 'sample', options)!,
    after = simulate(
      m,
      at('11:00'),
      at('12:00'),
      [{ operatorId: 'alex', assignmentIds: ['banking'], queueId: 'sample' }],
      'sample',
      options,
    )!;
  const other = (r: typeof before) => r.comparison!.impacts.find((row) => row.queueId === 'other');
  expect(other(before)!.completed).toBeGreaterThan(0);
  expect(other(after)).toEqual(other(before));
  expect(after.capacityMinutes).toBe(before.capacityMinutes);
});
it('weights the slot reference by category demand and never averages category averages equally', () => {
  const m = allocationFixture(),
    result = slotDurationReference(m, at('11:00'), at('12:00'), 'sample');
  expect(result.count).toBe(24);
  expect(result.minutes).toBeCloseTo((16 * 10 + 8 * 2) / 24);
  expect(result.suggestedMinutes).toBe(8);
  m.sessions.filter((s) => s.assignment_id === 'insurance').forEach((s) => (s.start_known = false));
  const unknown = slotDurationReference(m, at('11:00'), at('12:00'), 'sample');
  expect(unknown.minutes).toBeNull();
  expect(unknown.missing).toBe(8);
});
it('does not multiply observed duration for shared participants or learn cancelled services', () => {
  const m = allocationFixture();
  m.sessions.push(...m.sessions.map((s) => ({ ...s, id: `shared-${s.id}`, operator_id: 'sam' })));
  expect(slotDurationReference(m, at('11:00'), at('12:00'), 'sample').minutes).toBeCloseTo(
    176 / 24,
  );
  m.events
    .filter((e) => e.status === 'completed' && e.assignment_id === 'banking')
    .forEach((e) => (e.status = 'cancelled'));
  expect(slotDurationReference(m, at('11:00'), at('12:00'), 'sample').minutes).toBeNull();
});
it('defaults to the whole recorded working day, not the cursor or a busy hour', () => {
  const m = allocationFixture();
  m.config[0].data.working_hours = { thu: { start: '09:00', end: '17:00' } };
  expect(operationsWorkingRange(m, 'sample')).toMatchObject({
    from: at('09:00'),
    to: at('16:30'),
    closing: at('17:00'),
  });
  m.now = '2026-10-15T23:59:59+04:00';
  expect(operationsWorkingRange(m, 'sample')).toMatchObject({ from: at('09:00'), to: at('17:00') });
  m.coverageStart = '2026-10-15T10:15:00+04:00';
  expect(operationsWorkingRange(m, 'sample').from).toBe(at('10:15'));
});
it('keeps DST occurrences, business-day endpoints and elapsed-time range movement distinct', () => {
  const m = allocationFixture();
  Object.assign(m, {
    timezone: 'America/New_York',
    dayStart: '2025-11-02T04:00:00Z',
    dayEnd: '2025-11-03T05:00:00Z',
  });
  const a = operationsRangeTime({ text: '01:30', occurrence: 0 }, m),
    b = operationsRangeTime({ text: '01:30', occurrence: 1 }, m);
  expect(b - a).toBe(3600000);
  expect(operationsTimeEntry(b, m).occurrence).toBe(1);
  const bounds = { from: ms(m.dayStart), to: ms(m.dayEnd) };
  expect(moveOperationsBoundary({ from: a, to: b }, 'from', b + 60000, bounds).from).toBe(
    b - 60000,
  );
  Object.assign(m, {
    timezone: 'Asia/Yerevan',
    dayStart: '2026-10-15T06:00:00+04:00',
    dayEnd: '2026-10-16T06:00:00+04:00',
  });
  expect(operationsRangeTime({ text: '02:00', occurrence: 0 }, m)).toBe(
    ms('2026-10-16T02:00:00+04:00'),
  );
  expect(operationsTimeEntry(ms(m.dayEnd), m)).toEqual({ text: '06:00', occurrence: 1 });
  m.now = new Date(ms(m.dayEnd) - 1).toISOString();
  expect(operationsWorkingRange(m, 'sample')).toMatchObject({
    from: ms(m.coverageStart),
    to: ms(m.dayEnd),
  });
});
it('compares whole-range allocations with identical attendance and reports conditional categories honestly', () => {
  const m = allocationFixture();
  m.config.push({
    entity_id: 'membership',
    kind: 'membership',
    effective_from: m.coverageStart,
    effective_to: null,
    data: { operator_id: 'alex', queueId: 'sample', status: 'active' },
  });
  expect(configurationAssignments(m, 'alex', at('11:00'), at('12:00'))).toContain('insurance');
  const original = JSON.stringify(m),
    r = suggestCategoryConfiguration(m, at('11:00'), at('12:00'), 'sample');
  expect(r.tested).toBeLessThanOrEqual(24);
  if (r.status === 'suggested') {
    expect(
      r.changes.every(
        (c) => c.from === undefined && c.to === undefined && c.available === undefined,
      ),
    ).toBe(true);
    for (const mode of ['adaptive', 'conservative'] as const) {
      const options = {
        retrospective: true,
        configuration: true,
        recordedArrivals: true,
        durationAssumption: mode,
      };
      const before = simulate(m, at('11:00'), at('12:00'), [], 'sample', options)!,
        after = simulate(m, at('11:00'), at('12:00'), r.changes, 'sample', options)!;
      expect(configurationBenefit(before, after, 'sample')).not.toBeNull();
      expect(after.accounting!.uncoveredMinutes).toBe(0);
      expect(after.accounting!.operatorBusyMinutes).toBeLessThanOrEqual(
        after.capacityMinutes! + 1e-6,
      );
    }
  }
  expect(JSON.stringify(m)).toBe(original);
});
it('does not recall paused staff or infer capacity outside recorded shifts', () => {
  const m = allocationFixture();
  m.availability = [];
  expect(suggestCategoryConfiguration(m, at('11:00'), at('12:00'), 'sample').status).toBe(
    'no_improvement',
  );
  const r = simulate(
    m,
    at('11:00'),
    at('12:00'),
    [{ operatorId: 'alex', assignmentIds: ['banking'] }],
    'sample',
    { retrospective: true, configuration: true, recordedArrivals: true },
  )!;
  expect(r.capacityMinutes).toBe(0);
  expect(r.comparison!.completed).toBe(0);
});
it('finishes a measured service already running at Start before reallocating its operator', () => {
  const m = allocationFixture(),
    ticket = m.events.find((e) => e.ticket_id === 'history-banking-7')!;
  const result = simulate(
    m,
    at('09:15'),
    at('09:30'),
    [{ operatorId: 'alex', assignmentIds: [] }],
    'sample',
    { retrospective: true, configuration: true, recordedArrivals: true },
  )!;
  // Make the service state explicit; no artificial completion is introduced by a move.
  m.events.push({
    ...ticket,
    id: 999,
    status: 'in_progress',
    at: '2026-10-15T09:10:00+04:00',
    service_start: '2026-10-15T09:10:00+04:00',
  });
  const measured = simulate(
    m,
    at('09:15'),
    at('09:30'),
    [{ operatorId: 'alex', assignmentIds: [] }],
    'sample',
    { retrospective: true, configuration: true, recordedArrivals: true },
  )!;
  expect(result).not.toBeNull();
  expect(measured.unknown).toBe(false);
  expect(measured.accounting!.serviceMinutes).toBeGreaterThanOrEqual(5);
});
