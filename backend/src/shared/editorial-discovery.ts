import {
  editorialLocation,
  editorialText,
  editorialNarrativeSentences,
  type EditorialEvent,
} from './editorial';

export const EDITORIAL_DISCOVERY_CATEGORIES: Record<string, string> = {
  conference: 'business',
  exhibition: 'entertainment',
  festival: 'community',
  concert: 'entertainment',
  workshop: 'education',
  culture: 'entertainment',
  sport: 'sports',
  other: 'other',
};
export const editorialDiscoveryCategory = (category: string) =>
  EDITORIAL_DISCOVERY_CATEGORIES[category] ?? 'other';

/** Display-only occurrence: no queue, capacity or attendance actions are created. */
export function editorialDiscoveryOccurrence(event: EditorialEvent, locale = 'en') {
  const text = editorialText(event, locale);
  const location = editorialLocation(event, locale);
  const end = event.facts.end ?? event.facts.start;
  return {
    id: event.id,
    editorialId: event.id,
    queueId: null,
    queueName: text.title,
    description: editorialNarrativeSentences(text, locale).join(' '),
    category: editorialDiscoveryCategory(event.category),
    organizationName: '',
    address: location.address,
    city: location.city,
    country: event.country_code,
    latitude: null,
    longitude: null,
    coverImageUrl: null,
    startsAt: new Date(event.facts.start).toISOString(),
    endsAt: new Date(Date.parse(end) + (end.length === 10 ? 86400_000 : 0)).toISOString(),
    dateOnly: event.facts.start.length === 10,
    timezone: 'UTC',
    capacity: null,
    goingCount: 0,
  };
}

export function orderDiscoveryOccurrences<
  T extends { id: string; startsAt: string; goingCount: number; featured?: boolean },
>(events: T[], period = 'upcoming', sort = 'soon'): T[] {
  return events.sort(
    (a, b) =>
      (period === 'past'
        ? Date.parse(b.startsAt) - Date.parse(a.startsAt)
        : (sort === 'popular'
            ? b.goingCount - a.goingCount
            : Number(Boolean(b.featured)) - Number(Boolean(a.featured))) ||
          Date.parse(a.startsAt) - Date.parse(b.startsAt)) ||
      (period === 'past' ? b.id.localeCompare(a.id) : a.id.localeCompare(b.id)),
  );
}
