import { whatIfId } from './operations-demo-id.mjs';
export const unbalancedDefinitions = [
  {
    key: 'understaffed',
    name: 'Operations Lab · Severe understaffing',
    minutes: 5,
    categories: ['Complex requests', 'Quick checks', 'Documents'],
    operators: [
      'Core A',
      'Core B',
      'Shared helper',
      'Quick desk',
      'Documents desk',
      'Paused relief',
    ],
    skills: [[0], [0], [0, 1], [1], [2], [0, 2]],
    at: '11:00',
    horizon: 90,
    change:
      'Complex work peaks while relief is on shift but paused until 11:40. Attendance stays fixed; test category distribution without recalling the paused operator.',
  },
  {
    key: 'bottleneck',
    name: 'Operations Lab · Shared bottleneck',
    minutes: 8,
    categories: ['Applications', 'Payments', 'Advice'],
    operators: ['Shared A', 'Shared B', 'Shared C'],
    skills: [
      [0, 1],
      [1, 2],
      [0, 2],
    ],
    at: '11:00',
    horizon: 90,
    change:
      'Six assignment memberships are only three people. Reallocation cannot manufacture shared capacity.',
  },
  {
    key: 'dynamic',
    name: 'Operations Lab · Dynamic imbalance',
    minutes: 8,
    categories: ['Morning desk', 'Afternoon desk', 'Support'],
    operators: ['Early desk', 'Shared desk', 'Moving desk', 'Late relief'],
    skills: [[0], [0, 1], [0, 2], [1, 2]],
    at: '11:20',
    horizon: 90,
    change:
      'Early desk leaves at 13:00, relief joins at 11:15, and Moving desk changes coverage at 12:30. Work spans hypothetical reassignment.',
  },
].map((d) => ({ ...d, id: whatIfId(`queue:${d.key}`) }));
export function populateUnbalanced({
  definition,
  model,
  operators,
  categories,
  add,
  at,
  dayStart,
  tickets,
}) {
  const free = operators.map(() => 540);
  if (definition.key === 'understaffed') {
    const shift = model.shifts[5];
    model.availability = model.availability.filter((a) => a.shift_id !== shift.id);
    model.availability.push(
      { shift_id: shift.id, started_at: at(540), ended_at: at(655) },
      { shift_id: shift.id, started_at: at(700), ended_at: at(1020) },
    );
  }
  if (definition.key === 'dynamic') {
    model.shifts[0].ended_at = at(780);
    model.availability.find((a) => a.shift_id === model.shifts[0].id).ended_at = at(780);
    model.shifts[3].started_at = at(675);
    model.availability.find((a) => a.shift_id === model.shifts[3].id).started_at = at(675);
    for (const e of model.eligibility.filter((e) => e.operator_id === operators[2].id))
      e.effective_to = at(750);
    model.eligibility.push(
      ...[1, 2].map((i) => ({
        operator_id: operators[2].id,
        assignment_id: categories[i].id,
        effective_from: at(750),
        effective_to: null,
      })),
    );
  }
  const minute = (t) => (Date.parse(t) - dayStart) / 60000;
  function serve(category, slot, duration) {
    const assignment = categories[category].id,
      choices = [];
    for (let index = 0; index < operators.length; index++) {
      const shift = model.shifts[index];
      for (const e of model.eligibility.filter(
        (e) => e.operator_id === operators[index].id && e.assignment_id === assignment,
      ))
        for (const span of model.availability.filter((a) => a.shift_id === shift.id)) {
          const start = Math.max(
            slot,
            free[index],
            minute(e.effective_from),
            minute(span.started_at),
            minute(shift.started_at),
          );
          if (
            start + duration <=
            Math.min(
              minute(span.ended_at),
              minute(shift.ended_at),
              e.effective_to ? minute(e.effective_to) : Infinity,
            )
          )
            choices.push({ index, start });
        }
    }
    choices.sort((a, b) => a.start - b.start || a.index - b.index);
    if (!choices.length) throw new Error(`Fixture exceeds capacity: ${definition.key}`);
    const choice = choices[0];
    add(category, slot, choice.start, choice.index, duration, Math.max(480, slot - 40));
    free[choice.index] = choice.start + duration;
  }
  for (let i = 0; i < 8; i++)
    for (let c = 0; c < categories.length; c++)
      serve(
        c,
        540 + i * 8,
        definition.key === 'understaffed'
          ? [12, 5, 8][c]
          : definition.key === 'dynamic' && c === 0
            ? [16, 18, 20, 22][i % 4]
            : [8, 10, 12][(i + c) % 3],
      );
  if (definition.key === 'understaffed') {
    serve(1, 660, 5);
    serve(1, 660, 5);
    serve(2, 660, 8);
    for (let i = 0; i < 24; i++) serve(0, 662 + Math.floor(i / 8) * 10, [12, 14, 16][i % 3]);
    for (let i = 0; i < 8; i++) {
      serve(1, 760 + i * 20, 5);
      serve(2, 760 + i * 20, 8);
    }
  } else if (definition.key === 'bottleneck') {
    for (let i = 0; i < 45; i++) serve(i % 3, 660 + Math.floor(i / 15) * 15, [8, 12, 16][i % 3]);
    for (let i = 0; i < 12; i++) serve(i % 3, 840 + Math.floor(i / 3) * 20, 10);
  } else {
    serve(0, 665, 22);
    for (let i = 0; i < 15; i++) serve(i % 2, 680 + Math.floor(i / 5) * 10, [10, 12, 16][i % 3]);
    for (let i = 0; i < 24; i++) serve(i % 3, 760 + Math.floor(i / 6) * 20, [8, 12, 14][i % 3]);
  }
  const before = add(
    2,
    940,
    940,
    definition.skills.findIndex((s) => s.includes(2)),
    0,
    900,
  );
  before.status = 'cancelled';
  before.start = null;
  before.finish = at(930);
  before.called = null;
  model.events = model.events.filter((e) => e.ticket_id !== before.id || e.status === 'waiting');
  const waiting = model.events.find((e) => e.ticket_id === before.id);
  model.events.push({
    ...waiting,
    at: at(930),
    status: 'cancelled',
    reason: 'cancelled_by_user',
    actor_id: before.userId,
  });
  model.sessions = model.sessions.filter((s) => s.ticket_id !== before.id);
  serve(1, 950, 4);
  const last = model.sessions.at(-1);
  last.outcome = 'cancelled';
  tickets.find((t) => t.id === last.ticket_id).status = 'cancelled';
  const terminal = model.events.find(
    (e) => e.ticket_id === last.ticket_id && e.status === 'completed',
  );
  terminal.status = 'cancelled';
  terminal.reason = 'cancelled_by_user';
  terminal.actor_id = tickets.find((t) => t.id === last.ticket_id).userId;
}
