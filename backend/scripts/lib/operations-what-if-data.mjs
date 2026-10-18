import { whatIfId } from './operations-demo-id.mjs';
import { populateUnbalanced } from './operations-unbalanced-data.mjs';
import { populateWorkload } from './operations-workload-data.mjs';
export { whatIfId } from './operations-demo-id.mjs';

export const whatIfDefinitions = [
  {
    key: 'surge',
    name: 'What-if · Demand surge',
    minutes: 10,
    categories: ['Intake'],
    operators: ['Intake A', 'Intake B', 'Reserve'],
    at: '11:00',
    horizon: 60,
    change: 'Make Reserve available. Compare immediate help with a 30-minute delay.',
  },
  {
    key: 'skills',
    name: 'What-if · Uneven allocation',
    minutes: 15,
    categories: ['Complex cases', 'Quick enquiries'],
    operators: ['Specialist', 'Generalist A', 'Generalist B'],
    at: '11:00',
    horizon: 60,
    change: 'Add Complex cases to a generalist. This explicitly assumes the new qualification.',
  },
  {
    key: 'break',
    name: 'What-if · Overlapping breaks',
    minutes: 10,
    categories: ['Appointments'],
    operators: ['Desk A', 'Desk B'],
    at: '11:00',
    horizon: 60,
    change: 'Both desks pause 11:00–12:00. Restore availability for one, then both.',
  },
  {
    key: 'overrun',
    name: 'What-if · Service overrun',
    minutes: 10,
    categories: ['Service'],
    operators: ['Senior', 'Relief'],
    at: '14:20',
    horizon: 60,
    change:
      'Compare 14:05 (known remaining time), 14:20 (overrun, unknown), and 14:50 (finish recorded). Unknown must never become a zero forecast.',
  },
].map((definition) => ({ ...definition, id: whatIfId(`queue:${definition.key}`) }));

export const largeOperationsDefinition = {
  key: 'large',
  name: 'Operations Demo · 10 operators / 10 categories',
  minutes: 10,
  categories: [
    'Banking',
    'Insurance',
    'Payments',
    'Registration',
    'Documents',
    'Consultations',
    'Permits',
    'Support',
    'Benefits',
    'Appointments',
  ],
  operators: [
    'Alex',
    'Blake',
    'Casey',
    'Drew',
    'Emery',
    'Finley',
    'Gray',
    'Harper',
    'Jordan',
    'Kai',
  ],
  at: '11:30',
  horizon: 60,
  change:
    'Inspect the morning and afternoon demand peaks, staggered lunch breaks and shared category coverage.',
  id: whatIfId('queue:large'),
};

export function whatIfFixtures(
  date,
  orgId = whatIfId('organization'),
  definitions = whatIfDefinitions,
) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date
  )
    throw new Error('Use a valid YYYY-MM-DD fixture date');
  const dayStart = Date.parse(`${date}T00:00:00+04:00`);
  const at = (minute) => new Date(dayStart + minute * 60000).toISOString();
  const hours = Object.fromEntries(
    ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => [
      day,
      { enabled: true, start: '09:00', end: '17:00' },
    ]),
  );
  return definitions.map((definition) => {
    const key = definition.key;
    const operators = definition.operators.map((name, i) => ({
      id: whatIfId(`${key}:operator:${i}`),
      name: `${name} · Test`,
      email: `whatif-${key}-operator-${i}@seed.arrivio.test`,
    }));
    const categories = definition.categories.map((name, i) => ({
      id: whatIfId(`${key}:category:${i}`),
      name,
    }));
    const eligibility = operators.flatMap((operator, i) => {
      const assignment = key === 'large' ? i : key === 'skills' && i > 0 ? 1 : 0;
      return (
        definition.skills?.[i] ??
        (key === 'large' ? [assignment, (assignment + 1) % categories.length] : [assignment])
      ).map((index) => ({
        operator_id: operator.id,
        assignment_id: categories[index].id,
        effective_from: at(480),
        effective_to: null,
      }));
    });
    const shifts = operators.map((operator) => ({
      id: whatIfId(`${key}:shift:${operator.id}`),
      operator_id: operator.id,
      started_at: at(540),
      ended_at: at(1020),
    }));
    const availability = shifts.flatMap((shift, i) => {
      const intervals =
        key === 'large'
          ? [
              [540, 720 + (i % 5) * 10],
              [750 + (i % 5) * 10, 1020],
            ]
          : key === 'break'
            ? [
                [540, 660],
                [720, 1020],
              ]
            : key === 'surge' && i === 2
              ? [
                  [540, 650],
                  [750, 1020],
                ]
              : [[540, 1020]];
      return intervals.map(([from, to]) => ({
        shift_id: shift.id,
        started_at: at(from),
        ended_at: at(to),
      }));
    });
    const model = {
      orgId,
      date,
      today: date,
      timezone: 'Asia/Yerevan',
      dayStart: at(0),
      dayEnd: at(1440),
      now: at(1439),
      coverageStart: at(480),
      historyStatus: 'partial',
      config: [
        {
          kind: 'queue',
          entity_id: definition.id,
          effective_from: at(480),
          effective_to: null,
          data: {
            queueId: definition.id,
            name: definition.name,
            status: 'active',
            mode: 'booking',
            slot_duration: definition.minutes,
            timezone: 'Asia/Yerevan',
            working_hours: hours,
          },
        },
        ...categories.map((category) => ({
          kind: 'assignment',
          entity_id: category.id,
          effective_from: at(480),
          effective_to: null,
          data: {
            queueId: definition.id,
            name: category.name,
            scope: 'queue',
            parent_id: null,
            archived_at: null,
          },
        })),
        ...operators.map((operator) => ({
          kind: 'membership',
          entity_id: whatIfId(`${key}:membership:${operator.id}`),
          effective_from: at(480),
          effective_to: null,
          data: { queueId: definition.id, operator_id: operator.id, status: 'active' },
        })),
      ],
      eligibility,
      shifts,
      availability,
      operators: operators.map(({ id, name }) => ({ id, name })),
      events: [],
      sessions: [],
    };
    const tickets = [];
    const add = (
      category,
      slot,
      start,
      operatorIndex,
      duration = definition.minutes,
      created = Math.max(480, slot - 40),
    ) => {
      const n = tickets.length + 1;
      const id = whatIfId(`${key}:ticket:${n}`);
      const assignment = categories[category].id;
      const finish = start + duration;
      const number = `${key.slice(0, 1).toUpperCase()}${String(n).padStart(3, '0')}`;
      const userId = whatIfId(`${key}:customer:${n}`);
      const base = {
        ticket_id: id,
        queue_id: definition.id,
        assignment_id: assignment,
        ticket_number: number,
        slot_start: at(slot),
        slot_end: at(slot + definition.minutes),
        ticket_created_at: at(created),
        service_start: null,
        completion_time: null,
        actor_id: null,
        reason: null,
        baseline: false,
      };
      model.events.push(
        { ...base, at: at(created), status: 'waiting' },
        {
          ...base,
          at: at(Math.max(slot, start - 1)),
          status: 'called',
          actor_id: operators[operatorIndex].id,
        },
        {
          ...base,
          at: at(start),
          status: 'in_progress',
          service_start: at(start),
          actor_id: operators[operatorIndex].id,
        },
        {
          ...base,
          at: at(finish),
          status: 'completed',
          service_start: at(start),
          completion_time: at(finish),
          actor_id: operators[operatorIndex].id,
        },
      );
      model.sessions.push({
        id: whatIfId(`${key}:session:${n}`),
        ticket_id: id,
        queue_id: definition.id,
        assignment_id: assignment,
        operator_id: operators[operatorIndex].id,
        started_at: at(start),
        ended_at: at(finish),
        outcome: 'completed',
        start_known: true,
      });
      tickets.push({
        id,
        userId,
        email: `whatif-${key}-customer-${n}@seed.arrivio.test`,
        number,
        assignment,
        position: n,
        slot: at(slot),
        slotEnd: at(slot + definition.minutes),
        created: at(created),
        called: at(Math.max(slot, start - 1)),
        start: at(start),
        finish: at(finish),
      });
      return tickets.at(-1);
    };
    // Every operator has measured warm-up work before the first demand wave.
    if (!definition.skills)
      operators.forEach((_, i) =>
        add(
          key === 'large' ? i : key === 'skills' && i > 0 ? 1 : 0,
          550 + i * (key === 'large' ? 2 : 5),
          550 + i * (key === 'large' ? 2 : 5),
          i,
        ),
      );
    if (key === 'uneven-workload') populateWorkload({ model, operators, add, at });
    else if (definition.skills)
      populateUnbalanced({ definition, model, operators, categories, add, at, dayStart, tickets });
    else if (key === 'large') {
      const free = operators.map((op) =>
        Math.max(
          ...model.sessions
            .filter((s) => s.operator_id === op.id)
            .map((s) => (Date.parse(s.ended_at) - dayStart) / 60000),
        ),
      );
      for (let wave = 0, slot = 600; slot <= 960; wave++, slot += 20) {
        const copies = (slot >= 660 && slot < 720) || (slot >= 840 && slot < 900) ? 2 : 1;
        for (let copy = 0; copy < copies; copy++)
          for (let step = 0; step < 10; step++) {
            const category = (step + wave) % 10;
            const duration = [8, 10, 12, 15, 18][(wave + category + copy) % 5];
            const choices = operators
              .flatMap((op, index) => {
                if (
                  !eligibility.some(
                    (e) => e.operator_id === op.id && e.assignment_id === categories[category].id,
                  )
                )
                  return [];
                const shift = shifts[index];
                for (const span of availability.filter((a) => a.shift_id === shift.id)) {
                  const start = Math.max(
                    slot,
                    free[index],
                    (Date.parse(span.started_at) - dayStart) / 60000,
                  );
                  if (start + duration <= (Date.parse(span.ended_at) - dayStart) / 60000)
                    return [{ index, start }];
                }
                return [];
              })
              .sort((a, b) => a.start - b.start || a.index - b.index);
            if (!choices.length) throw new Error('Large fixture exceeded recorded shift capacity');
            const chosen = choices[0];
            add(category, slot, chosen.start, chosen.index, duration, slot - 40);
            free[chosen.index] = chosen.start + duration;
          }
      }
    } else if (key === 'surge') {
      for (let i = 0; i < 18; i++) add(0, 660, 660 + Math.floor(i / 2) * 10, i % 2, 10, 620);
    } else if (key === 'skills') {
      for (let i = 0; i < 12; i++) add(0, 660, 660 + i * 15, 0, 15, 620);
      add(1, 660, 660, 1, 15, 620);
      add(1, 660, 660, 2, 15, 620);
    } else if (key === 'break') {
      for (let i = 0; i < 12; i++)
        add(0, 660 + Math.floor(i / 2) * 10, 720 + Math.floor(i / 2) * 10, i % 2, 10, 620);
    } else {
      add(0, 840, 840, 0, 45, 800);
      for (let i = 0; i < 7; i++) add(0, 840 + Math.floor(i / 3) * 10, 840 + i * 10, 1, 10, 800);
    }
    model.events.sort((a, b) => a.at.localeCompare(b.at) || a.ticket_id.localeCompare(b.ticket_id));
    model.events.forEach((event, i) => {
      event.id = i + 1;
    });
    return {
      ...definition,
      model,
      categories,
      operators,
      tickets,
      description: `Synthetic local What-if test fixture (${key}). ${definition.change}`,
    };
  });
}
