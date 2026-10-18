import { whatIfId } from './operations-demo-id.mjs';

/** Deliberately unequal utilization without late arrivals, queues or overruns.
 * Two desks alternate popular categories; two desks cover infrequent services.
 * Keep this separate from overload fixtures: green pressure is not utilization. */
export const workloadDefinition = {
  key: 'uneven-workload',
  id: whatIfId('queue:uneven-workload'),
  name: 'Operations Lab · Uneven workload, no delays',
  minutes: 10,
  categories: [
    'Payments',
    'Transfers',
    'Documents',
    'Certificates',
    'Rare enquiries',
    'Archive copies',
  ],
  operators: ['Alex', 'Blake', 'Casey', 'Drew'],
  skills: [[0, 1], [2, 3], [4], [5]],
  at: '11:35',
  horizon: 60,
  change:
    'Compare 09:00–17:00. Alex and Blake are 80% busy; Casey and Drew are about 14% busy. All services take 8 of their 10 booked minutes. Try moving Transfers to Casey and Certificates to Drew while retaining their original categories; this assumes they are trained. Attendance and lunch remain unchanged.',
};

export function populateWorkload({ model, operators, add, at }) {
  model.availability = model.shifts.flatMap((shift) =>
    [
      [540, 720],
      [750, 1020],
    ].map(([from, to]) => ({
      shift_id: shift.id,
      started_at: at(from),
      ended_at: at(to),
    })),
  );
  // Mixed categories throughout the day, rather than serving all of A then B.
  let sequence = 0;
  for (let slot = 540; slot < 1020; slot += 10) {
    if (slot >= 720 && slot < 750) continue;
    const category = sequence++ % 2;
    add(category, slot, slot, 0, 8);
    add(category + 2, slot, slot, 1, 8);
  }
  // These starts alternate with Transfers/Certificates, so redistribution can
  // share work without adding staff time or creating a new scheduling conflict.
  for (const slot of [540, 600, 660, 750, 810, 870, 930, 990]) {
    add(4, slot, slot, 2, 8);
    add(5, slot, slot, 3, 8);
  }
  if (operators.length !== 4) throw new Error('Workload fixture requires four operators');
}
