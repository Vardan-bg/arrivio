import { createHash } from 'node:crypto';

// Fixed identifiers keep this local-only fixture repeatable without replacing data.
export function whatIfId(key) {
  const bytes = createHash('sha256').update(`arrivio-local-what-if-v1:${key}`).digest();
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = bytes.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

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

export function whatIfFixtures(date, orgId = whatIfId('organization')) {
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
  return whatIfDefinitions.map((definition) => {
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
      const assignment = key === 'skills' && i > 0 ? 1 : 0;
      return [
        {
          operator_id: operator.id,
          assignment_id: categories[assignment].id,
          effective_from: at(480),
          effective_to: null,
        },
      ];
    });
    const shifts = operators.map((operator) => ({
      id: whatIfId(`${key}:shift:${operator.id}`),
      operator_id: operator.id,
      started_at: at(540),
      ended_at: at(1020),
    }));
    const availability = shifts.flatMap((shift, i) => {
      const intervals =
        key === 'break'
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
    };
    // Measured warm-up work provides meaningful averages and pressure evidence.
    operators.forEach((_, i) =>
      add(key === 'skills' && i > 0 ? 1 : 0, 550 + i * 5, 550 + i * 5, i),
    );
    if (key === 'surge') {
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
