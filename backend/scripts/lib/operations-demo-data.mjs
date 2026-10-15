/** Deterministic, synthetic 09:00–17:00 day. No database writes or clock dependencies. */
export function operationsDemoData(dayStart, observedAt) {
  const minute = 60000;
  const at = (h, m = 0) => dayStart + (h * 60 + m) * minute;
  const slots = [
    [9, 15],
    [9, 15],
    [9, 15],
    [9, 30],
    [10, 0],
    [10, 0],
    [10, 30],
    [10, 30],
    [11, 0],
    [16, 45],
    [11, 15],
    [11, 15],
    [12, 30],
    [13, 0],
    [14, 0],
    [15, 0],
    [15, 30],
    [16, 10],
    [10, 15],
    [10, 45],
    [11, 0],
    [11, 0],
    [13, 15],
    [13, 15],
    [14, 0],
    [14, 30],
    [15, 0],
    [16, 10],
    [16, 0],
    [13, 15],
    [13, 15],
    [14, 0],
    [14, 30],
    [15, 15],
    [16, 0],
    [16, 40],
  ];
  const availability = {
    alex: { banking: [[at(9), at(18)]] },
    maria: {
      banking: [
        [at(9), at(12)],
        [at(12, 20), at(17)],
      ],
      insurance: [
        [at(10), at(12)],
        [at(12, 20), at(17)],
      ],
    },
    sam: {
      insurance: [
        [at(9), at(11)],
        [at(13), at(17)],
      ],
      banking: [[at(11), at(12)]],
      advice: [[at(13), at(17)]],
    },
  };
  const free = { alex: at(9), maria: at(9), sam: at(9) };
  const planned = slots
    .map(([h, m], i) => {
      const n = i + 1,
        assignment = n <= 18 ? 'banking' : n <= 29 ? 'insurance' : 'advice';
      const slotStart = at(h, m),
        slotEnd = slotStart + (slotStart < at(13) ? 10 : 12) * minute;
      return {
        n,
        number: 'D' + String(n).padStart(3, '0'),
        assignment,
        slotStart,
        slotEnd,
        createdAt: Math.max(
          assignment === 'advice' ? at(13) : at(8),
          slotStart - (30 + (n % 4) * 5) * minute,
        ),
      };
    })
    .sort((a, b) => a.slotStart - b.slotStart || a.n - b.n);
  const result = [];
  for (const row of planned) {
    if (row.createdAt > observedAt) continue;
    const events = [{ at: row.createdAt, status: 'waiting' }];
    const sessions = [];
    if ([7, 20].includes(row.n))
      events.push({
        at: row.slotStart - 8 * minute,
        status: 'cancelled',
        actor: 'customer',
        reason: 'cancelled_by_user',
      });
    else if ([9, 29].includes(row.n)) {
      events.push({ at: row.slotStart + 3 * minute, status: 'called', actor: 'maria' });
      events.push({ at: row.slotStart + 20 * minute, status: 'no_show', actor: 'maria' });
    } else if (row.n === 28)
      events.push({ at: row.slotStart + 3 * minute, status: 'called', actor: 'sam' });
    else if (![17, 36].includes(row.n)) {
      const duration = (row.n === 8 ? 7 : 8 + (row.n % 5) * 4) * minute;
      const desired =
        row.n === 10
          ? at(16, 52)
          : row.slotStart + ([11, 23].includes(row.n) ? 22 : row.n % 3) * minute;
      const candidates = [];
      for (const [operator, assignments] of Object.entries(availability)) {
        if (row.n === 10 && operator !== 'alex') continue;
        for (const [from, to] of assignments[row.assignment] ?? []) {
          const start = Math.max(desired, free[operator], from);
          if (start + duration <= to) candidates.push({ operator, start });
        }
      }
      candidates.sort((a, b) => a.start - b.start || a.operator.localeCompare(b.operator));
      if (!candidates.length) throw new Error('No valid demo capacity for ' + row.number);
      const chosen = candidates[0];
      let start = chosen.start;
      const operators = row.n === 6 ? ['alex', 'maria'] : [chosen.operator];
      if (row.n === 6) start = Math.max(start, free.alex, free.maria);
      const end = row.n === 10 ? null : start + duration;
      for (const operator of operators) free[operator] = end ?? Infinity;
      events.push({
        at: Math.max(row.slotStart, start - 2 * minute),
        status: 'called',
        actor: operators[0],
      });
      events.push({ at: start, status: 'in_progress', serviceStart: start, actor: operators[0] });
      if (end !== null)
        events.push({
          at: end,
          status: row.n === 8 ? 'cancelled' : 'completed',
          serviceStart: start,
          actor: row.n === 8 ? 'customer' : operators[0],
          reason: row.n === 8 ? 'cancelled_by_user' : null,
        });
      if (start <= observedAt)
        for (const operator of operators)
          sessions.push({
            operator,
            start,
            end: end !== null && end <= observedAt ? end : null,
            outcome:
              end !== null && end <= observedAt ? (row.n === 8 ? 'cancelled' : 'completed') : null,
          });
    }
    const recorded = events.filter((event) => event.at <= observedAt).sort((a, b) => a.at - b.at);
    result.push({
      ...row,
      events: recorded,
      sessions,
      status: recorded.at(-1).status,
      serviceStart: recorded.find((event) => event.status === 'in_progress')?.at ?? null,
      completedAt: recorded.find((event) => event.status === 'completed')?.at ?? null,
      calledAt: recorded.find((event) => event.status === 'called')?.at ?? null,
    });
  }
  return result.sort((a, b) => a.n - b.n);
}
