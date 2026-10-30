import { EventCard } from './event-card';
import type { EditorialEvent } from '@/lib/editorial';
import { editorialDiscoveryOccurrence } from '../../backend/src/shared/editorial-discovery';

export function EditorialCard({ event, locale }: { event: EditorialEvent; locale: string }) {
  return (
    <EventCard
      occurrence={editorialDiscoveryOccurrence(event, locale)}
      href={`/${locale}/news/${event.id}`}
      locale={locale}
    />
  );
}
