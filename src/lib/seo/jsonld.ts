import type { JsonLd } from '@/lib/seo/types';
import type { PublicEvent, PublicOrganization, PublicQueue } from '@/lib/public/entities';
import { SITE_URL, localizedUrl } from '@/lib/seo/site';

const SITE_NAME = 'Arrivio';

/** Brand fallback image for pages without a cover (social + schema). */
export const DEFAULT_OG_IMAGE = `${SITE_URL}/og-default.png`;

function imageObject(url: string | null | undefined, caption?: string): JsonLd | undefined {
  if (!url) return undefined;
  return { '@type': 'ImageObject', url, ...(caption ? { caption } : {}) };
}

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

/** A City/Country an entity serves (schema.org Place, not a PostalAddress). */
function areaServed(source: { city?: string | null; country?: string | null }): JsonLd | undefined {
  const name = source.city || source.country;
  if (!name) return undefined;
  return { '@type': source.city ? 'City' : 'Country', name };
}

function offers(queue: PublicQueue, url: string): JsonLd | undefined {
  if (!queue.is_paid || queue.ticket_price == null) return undefined;
  return {
    '@type': 'Offer',
    price: queue.ticket_price,
    priceCurrency: queue.currency ?? 'USD',
    availability: 'https://schema.org/InStock',
    url,
  };
}

/** Organization page structured data (not LocalBusiness — not every org is one). */
export function organizationJsonLd(
  org: PublicOrganization,
  name: string,
  description: string | null,
  locale: string,
): JsonLd {
  const url = localizedUrl(locale, `/org/${org.id}`);
  const logo = org.logo_svg ? imageObject(org.logo_svg, name) : undefined;
  const contactPoint =
    org.contact_phone || org.contact_email
      ? {
          '@type': 'ContactPoint',
          contactType: 'customer service',
          ...(org.contact_phone ? { telephone: org.contact_phone } : {}),
          ...(org.contact_email ? { email: org.contact_email } : {}),
        }
      : undefined;
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name,
    ...(description ? { description } : {}),
    url,
    ...(logo ? { logo, image: org.logo_svg } : {}),
    ...(postalAddress(org) ? { address: postalAddress(org) } : {}),
    ...(geo(org) ? { geo: geo(org) } : {}),
    ...(areaServed(org) ? { areaServed: areaServed(org) } : {}),
    ...(org.contact_phone ? { telephone: org.contact_phone } : {}),
    ...(org.contact_email ? { email: org.contact_email } : {}),
    ...(org.website ? { sameAs: [org.website] } : {}),
    ...(contactPoint ? { contactPoint } : {}),
    knowsLanguage: [locale],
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
  const url = localizedUrl(locale, `/queues/${queue.id}`);
  const org = queue.organizations;
  const provider = org?.name
    ? {
        '@type': 'Organization',
        name: org.name,
        ...(org.id ? { url: localizedUrl(locale, `/org/${org.id}`) } : {}),
        ...(postalAddress(org) ? { address: postalAddress(org) } : {}),
      }
    : undefined;
  return {
    '@context': 'https://schema.org',
    '@type': 'Service',
    name,
    ...(description ? { description } : {}),
    url,
    ...(provider ? { provider } : {}),
    ...(areaServed(queue) ? { areaServed: areaServed(queue) } : {}),
    ...(imageObject(queue.cover_image_url, name) ? { image: imageObject(queue.cover_image_url, name) } : {}),
    ...(offers(queue, url) ? { offers: offers(queue, url) } : {}),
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
  const offer = q ? offers(q, localizedUrl(locale, `/events/${event.id}`)) : undefined;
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
    ...(imageObject(q?.cover_image_url, name) ? { image: imageObject(q?.cover_image_url, name) } : {}),
    ...(place ? { location: place } : {}),
    ...(org?.name ? { organizer: { '@type': 'Organization', name: org.name } } : {}),
    ...(event.capacity != null
      ? {
          maximumAttendeeCapacity: event.capacity,
          ...(event.going_count != null
            ? { remainingAttendeeCapacity: Math.max(0, event.capacity - event.going_count) }
            : {}),
        }
      : {}),
    isAccessibleForFree: !(q?.is_paid ?? false),
    ...(offer ? { offers: offer } : {}),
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

/** WebSite node (home page) so search engines know the site name/publisher. */
export function webSiteJsonLd(locale: string): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE_NAME,
    alternateName: 'Arrivio — queues, bookings & events',
    url: localizedUrl(locale, '/'),
    inLanguage: locale,
    publisher: {
      '@type': 'Organization',
      name: SITE_NAME,
      url: SITE_URL,
      logo: { '@type': 'ImageObject', url: DEFAULT_OG_IMAGE },
    },
  };
}

/** Generic page node for static/category pages (WebPage / CollectionPage). */
export function webPageJsonLd(
  path: string,
  name: string,
  description: string | null,
  locale: string,
  type: 'WebPage' | 'CollectionPage' | 'AboutPage' = 'WebPage',
): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': type,
    name,
    ...(description ? { description } : {}),
    url: localizedUrl(locale, path),
    inLanguage: locale,
    isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: SITE_URL },
    primaryImageOfPage: { '@type': 'ImageObject', url: DEFAULT_OG_IMAGE },
  };
}
