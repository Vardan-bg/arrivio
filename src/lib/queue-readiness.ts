import type { LaunchData } from '@/lib/api/queue-launch';
import { getQueueModeConfig } from '@/lib/queue-modes';

export function queueReadiness(data: LaunchData, now: number) {
  const mode = getQueueModeConfig(data.queue.mode);
  const activeOperators = data.operators.filter((operator) => operator.status === 'active');
  const ownOperator = activeOperators.some((operator) => operator.operator_id === data.ownUserId);
  const staffed = data.services.some(
    (service) =>
      service.operator_count > 0 && !data.services.some((child) => child.parent_id === service.id),
  );
  const upcoming = data.occurrences.filter(
    (date) => date.status === 'active' && Date.parse(date.ends_at) > now,
  );
  const registrationDates = upcoming.filter(
    (date) => !date.registration_close_at || Date.parse(date.registration_close_at) > now,
  );
  const openDates = registrationDates.filter(
    (date) => !date.registration_open_at || Date.parse(date.registration_open_at) <= now,
  );
  const schedule = Object.entries(data.queue.working_hours ?? {}).some(
    ([day, hours]) =>
      ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].includes(day) &&
      !!hours &&
      typeof hours === 'object' &&
      'start' in hours &&
      'end' in hours &&
      hours.start !== hours.end,
  );
  const steps = mode.occurrences
    ? [
        { id: 'dates', done: upcoming.length > 0, route: 'manage' },
        {
          id: 'page',
          done:
            data.publication?.published_revision != null &&
            data.publication.published_revision === data.publication.draft_revision,
          route: 'page',
        },
      ]
    : [
        { id: 'schedule', done: schedule, route: 'manage' },
        { id: 'services', done: data.services.length > 0, route: 'assignments' },
        { id: 'staff', done: staffed, route: 'operators' },
      ];
  const canActivate = !mode.requiresStaffedServiceToActivate || staffed;
  const reception = data.queue.status === 'active';
  const registration = mode.occurrences
    ? openDates.length
      ? 'open'
      : registrationDates.length
        ? 'scheduled'
        : 'unavailable'
    : reception
      ? staffed && schedule
        ? 'open'
        : 'bookingUnavailable'
      : 'paused';
  return {
    steps,
    ownOperator,
    staffed,
    canActivate,
    reception,
    registration,
    canAccept: reception && (mode.occurrences ? openDates.length > 0 : staffed && schedule),
    entranceReady: activeOperators.length > 0,
    next: steps.find((step) => !step.done) ?? null,
  };
}
