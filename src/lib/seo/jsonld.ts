import type { JsonLd } from '@/lib/seo/types';
import type { PublicEvent, PublicOrganization, PublicQueue } from '@/lib/public/entities';
import { localizedUrl } from '@/lib/seo/site';

const LANG = 'en';

function postalAddress(source: {
  address?: string | null;
  city?: string | null;
  country?: string | null;
  country_code?: string | null;
}): JsonLd | undefined {
  if (!source.address && !source.city && !source.country) return undefined;
  return {
    '@type': 'PostalAddress',
    ...(source.address ? { streetAddress: source.address } : {}),
    ...(source.city ? { addressLocality: source.city } : {}),
    ...(source.country ? { addressCountry: source.country_code ?? source.country } : {}),
  };
}

function geo(entity: { latitude?: number | null; longitude?: number | null }): JsonLd | undefined {
  if (entity.latitude == null || entity.longitude == null) return undefined;
  return { '@type': 'GeoCoordinates', latitude: entity.latitude, longitude: entity.longitude };
}

/** Organization page structured data (not LocalBusiness — not every org is one). */
export function organizationJsonLd(
  org: PublicOrganization,
  name: string,
  description: string | null,
  locale: string,
): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name,
    ...(description ? { description } : {}),
    url: localizedUrl(locale, `/org/${org.id}`),
    ...(org.logo_svg ? { logo: org.logo_svg } : {}),
    ...(postalAddress(org) ? { address: postalAddress(org) } : {}),
    ...(geo(org) ? { geo: geo(org) } : {}),
    ...(org.contact_phone ? { telephone: org.contact_phone } : {}),
    ...(org.contact_email ? { email: org.contact_email } : {}),
    ...(org.website ? { sameAs: [org.website] } : {}),
    inLanguage: locale,
  };
}

/** Bookable/walk-in queue structured data: a Service offered by the org. */
export function queueJsonLd(
  queue: PublicQueue,
  name: string,
  description: string | null,
  locale: string,
): JsonLd {
  const provider = queue.organizations?.name
    ? {
        '@type': 'Organization',
        name: queue.organizations.name,
        ...(postalAddress(queue.organizations) ? { address: postalAddress(queue.organizations) } : {}),
      }
    : undefined;
  return {
    '@context': 'https://schema.org',
    '@type': 'Service',
    name,
    ...(description ? { description } : {}),
    url: localizedUrl(locale, `/queues/${queue.id}`),
    ...(provider ? { provider } : {}),
    ...(postalAddress(queue) ? { areaServed: postalAddress(queue) } : {}),
    ...(queue.cover_image_url ? { image: queue.cover_image_url } : {}),
    inLanguage: locale,
  };
}

/** Attendance occurrence structured data: an Event. */
export function eventJsonLd(
  event: PublicEvent,
  name: string,
  description: string | null,
  locale: string,
): JsonLd {
  const q = event.queues;
  const org = q?.organizations;
  const place: JsonLd | undefined = q
    ? {
        '@type': 'Place',
        ...(q.name ? { name: q.name } : {}),
        ...(postalAddress(q) ? { address: postalAddress(q) } : {}),
        ...(geo(q) ? { geo: geo(q) } : {}),
      }
    : undefined;
  return {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name,
    ...(description ? { description } : {}),
    startDate: event.starts_at,
    endDate: event.ends_at,
    eventStatus: 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    url: localizedUrl(locale, `/events/${event.id}`),
    ...(q?.cover_image_url ? { image: q.cover_image_url } : {}),
    ...(place ? { location: place } : {}),
    ...(org?.name ? { organizer: { '@type': 'Organization', name: org.name } } : {}),
    ...(q?.is_paid && q.ticket_price != null
      ? {
          offers: {
            '@type': 'Offer',
            price: q.ticket_price,
            priceCurrency: q.currency ?? 'USD',
            availability: 'https://schema.org/InStock',
          },
        }
      : {}),
    inLanguage: locale,
  };
}

export function breadcrumbJsonLd(
  items: { name: string; path: string }[],
  locale: string,
): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: localizedUrl(locale, item.path),
    })),
  };
}

export { LANG };
