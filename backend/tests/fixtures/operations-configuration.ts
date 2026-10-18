import { allocationFixture } from './operations-allocation';

/** Known cross-trained staff, but the recorded afternoon configuration leaves
 * the quick-service operator idle while long services still have a backlog. */
export function configurationFixture() {
  const model = allocationFixture(),
    change = '2026-10-15T10:50:00+04:00';
  model.config[0].data.working_hours = { thu: { start: '08:00', end: '17:00' } };
  for (const e of model.eligibility.filter((e) => e.operator_id !== 'alex'))
    e.effective_to = change;
  model.eligibility.push(
    ...[
      ['maria', 'banking'],
      ['sam', 'insurance'],
    ].map(([operator_id, assignment_id]) => ({
      operator_id,
      assignment_id,
      effective_from: change,
      effective_to: null,
    })),
  );
  model.config.push(
    ...['maria', 'sam'].map((id) => ({
      entity_id: `membership-${id}`,
      kind: 'membership' as const,
      effective_from: model.coverageStart,
      effective_to: null,
      data: { operator_id: id, queueId: 'sample', status: 'active' },
    })),
  );
  for (const e of model.events.filter((e) => e.ticket_id.startsWith('waiting-')))
    e.slot_start = '2026-10-15T11:00:00+04:00';
  model.events = model.events.filter(
    (e) =>
      !e.ticket_id.startsWith('waiting-') ||
      e.assignment_id === 'banking' ||
      Number(e.ticket_id.slice(8)) < 18,
  );
  return model;
}
