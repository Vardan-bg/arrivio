import { lhref } from '@/lib/i18n/href';

/** Open the screen a notification points at (freed-slot offers, organizer
 *  cancellations, waitlist promotions). */
export function routeFromNotification(
  data: Record<string, unknown> | undefined | null,
): string | null {
  if (!data) return null;
  if (data.type === 'freed_slot' && typeof data.queueId === 'string') {
    const assignment =
      typeof data.assignmentId === 'string' ? `?assignment=${data.assignmentId}` : '';
    return `${lhref('/queues/')}${data.queueId}/watch${assignment}`;
  }
  if (
    (data.type === 'booking_reminder' || data.type === 'ticket_cancelled') &&
    typeof data.queueId === 'string'
  ) {
    return `${lhref('/queues/')}${data.queueId}`;
  }
  if (
    [
      'occurrence_cancelled',
      'waitlist_promoted',
      'attendance_confirmation',
      'attendance_reminder',
      'occurrence_updated',
      'attendance_announcement',
      'attendance_announcement_test',
    ].includes(String(data.type)) &&
    typeof data.occurrenceId === 'string'
  ) {
    return `${lhref('/events/')}${data.occurrenceId}`;
  }
  return null;
}
