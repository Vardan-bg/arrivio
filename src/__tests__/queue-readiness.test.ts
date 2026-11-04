import { queueReadiness } from '@/lib/queue-readiness';
import type { LaunchData } from '@/lib/api/queue-launch';

const now = Date.parse('2026-11-04T12:00:00Z');
const base = (): LaunchData => ({
  queue: {
    mode: 'booking',
    status: 'paused',
    working_hours: { mon: { start: '09:00', end: '17:00' } },
  } as never,
  services: [],
  operators: [],
  occurrences: [],
  publication: null,
  ownUserId: 'owner',
});
it('requires a staffed service, not just the owner operator role', () => {
  const data = base();
  data.operators = [{ operator_id: 'owner', status: 'active' }];
  expect(queueReadiness(data, now)).toMatchObject({
    ownOperator: true,
    canActivate: false,
    staffed: false,
  });
  data.services = [{ id: 's', name: 'Consultation', parent_id: null, operator_count: 1 }];
  expect(queueReadiness(data, now)).toMatchObject({ canActivate: true, canAccept: false });
  data.queue.status = 'active';
  expect(queueReadiness(data, now).canAccept).toBe(true);
  data.services[0].operator_count = 0;
  expect(queueReadiness(data, now).canAccept).toBe(false);
});
it('does not treat a staffed parent as a bookable staffed leaf', () => {
  const data = base();
  data.services = [
    { id: 'parent', name: 'Root', parent_id: null, operator_count: 1 },
    { id: 'child', name: 'Leaf', parent_id: 'parent', operator_count: 0 },
  ];
  expect(queueReadiness(data, now).staffed).toBe(false);
});
it('keeps event registration independent of entrance staff and publication', () => {
  const data = base();
  data.queue.mode = 'attendance';
  data.queue.status = 'active';
  data.occurrences = [
    {
      id: 'event',
      starts_at: '2026-11-05T10:00:00Z',
      ends_at: '2026-11-05T12:00:00Z',
      capacity: 10,
      status: 'active',
      registration_open_at: null,
      registration_close_at: null,
    },
  ];
  expect(queueReadiness(data, now)).toMatchObject({
    canAccept: true,
    entranceReady: false,
    registration: 'open',
  });
  expect(queueReadiness(data, now).steps.map((step) => step.id)).toEqual(['dates', 'page']);
  data.occurrences[0].registration_open_at = '2026-11-05T09:00:00Z';
  expect(queueReadiness(data, now)).toMatchObject({ registration: 'scheduled', canAccept: false });
  data.occurrences[0].status = 'cancelled';
  expect(queueReadiness(data, now).registration).toBe('unavailable');
});
it('ignores ended dates and inactive staff and detects a new design draft', () => {
  const data = base();
  data.queue.mode = 'attendance';
  data.operators = [{ operator_id: 'owner', status: 'pending' }];
  data.publication = { draft_revision: 2, published_revision: 1 };
  expect(queueReadiness(data, now)).toMatchObject({ ownOperator: false, entranceReady: false });
  expect(queueReadiness(data, now).steps.find((step) => step.id === 'page')?.done).toBe(false);
});
