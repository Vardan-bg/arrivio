import type { TFunction } from 'i18next';
import type { Queue } from '@/types/entities';
import { attendancePageAnswers } from '@/lib/attendance-page-faq';

/** Current public service facts; never the visitor's booking, client or credentials. */
export function queuePageAnswers(queue: Queue, locale: string, t: TFunction) {
  return attendancePageAnswers(
    {
      queueId: queue.id,
      title: queue.name ?? '',
      venue: [queue.address, queue.city, queue.state_region, queue.postcode, queue.country]
        .filter(Boolean)
        .join(', '),
      organizer: queue.organization_name,
      isPaid: queue.is_paid,
      ticketPrice: queue.ticket_price == null ? null : Number(queue.ticket_price),
      currency: queue.currency,
    },
    locale,
    t,
  );
}
