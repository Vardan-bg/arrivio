import { setCurrentLocale } from '@/lib/i18n/current';
import { routeFromNotification } from '@/lib/notification-route';

describe('notification tap destinations', () => {
  afterEach(() => setCurrentLocale('en'));

  it('opens event dates and cancelled bookings in the current language', () => {
    setCurrentLocale('es');
    expect(routeFromNotification({ type: 'occurrence_cancelled', occurrenceId: 'date-1' })).toBe(
      '/es/events/date-1',
    );
    expect(routeFromNotification({ type: 'waitlist_promoted', occurrenceId: 'date-1' })).toBe(
      '/es/events/date-1',
    );
    expect(routeFromNotification({ type: 'ticket_cancelled', queueId: 'queue-1' })).toBe(
      '/es/queues/queue-1',
    );
    expect(routeFromNotification({ type: 'booking_reminder', queueId: 'queue-1' })).toBe(
      '/es/queues/queue-1',
    );
    expect(
      routeFromNotification({ type: 'freed_slot', queueId: 'queue-1', assignmentId: 'service-1' }),
    ).toBe('/es/queues/queue-1/watch?assignment=service-1');
  });

  it('ignores missing or unsupported routing data', () => {
    for (const data of [
      null,
      undefined,
      {},
      { type: 'waitlist_promoted' },
      { type: 'occurrence_cancelled', occurrenceId: 123 },
      { type: 'unknown', queueId: 'queue-1' },
    ]) {
      expect(routeFromNotification(data)).toBeNull();
    }
  });

  it.each([
    'attendance_confirmation',
    'attendance_reminder',
    'occurrence_updated',
    'attendance_announcement',
    'attendance_announcement_test',
  ])('opens %s on the event page', (type) => {
    expect(routeFromNotification({ type, occurrenceId: 'date-1' })).toBe('/en/events/date-1');
  });
});
