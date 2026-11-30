import type { JsonLd } from '@/lib/seo/types';
import type {
  LocalizedText,
  PublicEvent,
  PublicOrganization,
  PublicQueue,
} from '@/lib/public/entities';
import { SITE_URL, localizedUrl } from '@/lib/seo/site';
import { publicHttpUrl } from '@/lib/discoverability';
import { OG_IMAGE_SIZE, isOgSized, ogImageUrl } from '@/lib/images/variants';
import { normalizeStorageUrl } from '@/lib/storage-url';
import { ANDROID_STORE_URL, IOS_STORE_URL } from '@/lib/constants/store-links';
import { PROFILE_LINKS, SOCIAL_LINKS } from '@/lib/constants/social-links';
import { LEGAL_CONTACT_EMAIL } from '@/lib/legal';

const SITE_NAME = 'attnd.io';

/** Brand fallback image for pages without a cover (social + schema). */
export const DEFAULT_OG_IMAGE = `${SITE_URL}/og-default.png`;

/** Real store listings only; the App Store fallback is a search URL until configured. */
function installUrls(): string[] {
  return [ANDROID_STORE_URL, IOS_STORE_URL].filter((url) => !/\/search(?:\?|$)/.test(url));
}

/** Store listings + live profiles for `Organization.sameAs`. */
function profileUrls(): string[] {
  return [
    ...installUrls(),
    ...SOCIAL_LINKS.map((link) => link.url),
    ...PROFILE_LINKS,
  ];
}

function imageObject(url: string | null | undefined, caption?: string): JsonLd | undefined {
  const resolved = normalizeStorageUrl(url);
  if (!resolved) return undefined;
  return { '@type': 'ImageObject', url: resolved, ...(caption ? { caption } : {}) };
}

/**
 * Cover image for structured data. Uses the same Supabase `render/image` crop as
 * `og:image`, so the 1200x630 size is known and declared; an external cover
 * keeps its original URL and its (unknown) own size.
 */
function coverImageObject(url: string | null | undefined, caption?: string): JsonLd | undefined {
  const resolved = ogImageUrl(normalizeStorageUrl(url));
  if (!resolved) return undefined;
  return {
    '@type': 'ImageObject',
    url: resolved,
    ...(isOgSized(resolved)
      ? { width: OG_IMAGE_SIZE.width, height: OG_IMAGE_SIZE.height }
      : {}),
    ...(caption ? { caption } : {}),
  };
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

function offers(queue: PublicQueue, url: string, locale: string): JsonLd | undefined {
  if (queue.is_paid && (queue.ticket_price == null || !queue.currency)) return undefined;
  return {
    '@type': 'Offer',
    name: locale.startsWith('es') ? 'Inscripción' : 'Registration',
    price: queue.is_paid ? queue.ticket_price : 0,
    ...(queue.currency ? { priceCurrency: queue.currency } : {}),
    url,
  };
}

/** `working_hours` day keys → schema.org day-of-week names. */
const DAY_OF_WEEK: Record<string, string> = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday',
};

const TIME_OF_DAY = /^\d{1,2}:\d{2}(:\d{2})?$/;

/**
 * `queues.working_hours` (`Record<'mon'..'sun', { enabled, start, end }>`, plus
 * an optional `overrides` key) as OpeningHoursSpecification nodes. Disabled days
 * and malformed times are dropped rather than emitted as wrong hours.
 */
export function openingHours(workingHours: unknown): JsonLd[] | undefined {
  if (!workingHours || typeof workingHours !== 'object' || Array.isArray(workingHours)) {
    return undefined;
  }
  const source = workingHours as Record<string, unknown>;
  const specs: JsonLd[] = [];
  for (const [key, day] of Object.entries(DAY_OF_WEEK)) {
    const entry = source[key];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const { enabled, start, end } = entry as { enabled?: unknown; start?: unknown; end?: unknown };
    if (enabled !== true) continue;
    if (typeof start !== 'string' || typeof end !== 'string') continue;
    if (!TIME_OF_DAY.test(start) || !TIME_OF_DAY.test(end)) continue;
    specs.push({
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: `https://schema.org/${day}`,
      opens: start,
      closes: end,
    });
  }
  return specs.length ? specs : undefined;
}

/**
 * FAQPage node. The questions/answers must also be **visible** on the page —
 * Google ignores (and can penalise) markup whose content is not on the page.
 */
export function faqJsonLd(items: { question: string; answer: string }[], locale: string): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    inLanguage: locale,
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })),
  };
}

/** Organization page structured data (not LocalBusiness — not every org is one). */
export function organizationJsonLd(
  org: PublicOrganization,
  text: LocalizedText,
  locale: string,
): JsonLd {
  const { name, description } = text;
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
    '@id': `${SITE_URL}/org/${org.id}#entity`,
    name,
    ...(description ? { description } : {}),
    url,
    ...(logo ? { logo, image: org.logo_svg } : {}),
    ...(postalAddress(text) ? { address: postalAddress(text) } : {}),
    ...(geo(org) ? { geo: geo(org) } : {}),
    ...(areaServed(text) ? { areaServed: areaServed(text) } : {}),
    ...(org.contact_phone ? { telephone: org.contact_phone } : {}),
    ...(org.contact_email ? { email: org.contact_email } : {}),
    ...(publicHttpUrl(org.website) ? { sameAs: [publicHttpUrl(org.website)] } : {}),
    ...(contactPoint ? { contactPoint } : {}),
    inLanguage: locale,
  };
}

/** Bookable/walk-in queue structured data: a Service offered by the org. */
export function queueJsonLd(
  queue: PublicQueue,
  text: LocalizedText,
  orgText: LocalizedText | null,
  locale: string,
): JsonLd {
  const { name, description } = text;
  const url = localizedUrl(locale, `/queues/${queue.id}`);
  const org = queue.organizations;
  const hours = openingHours(queue.working_hours);
  const provider =
    orgText?.name && org
      ? {
          '@type': 'Organization',
          name: orgText.name,
          ...(org.id ? { '@id': `${SITE_URL}/org/${org.id}#entity` } : {}),
          ...(org.id ? { url: localizedUrl(locale, `/org/${org.id}`) } : {}),
          ...(postalAddress(orgText) ? { address: postalAddress(orgText) } : {}),
        }
      : undefined;
  return {
    '@context': 'https://schema.org',
    '@type': 'Service',
    '@id': `${SITE_URL}/queues/${queue.id}#entity`,
    name,
    ...(description ? { description } : {}),
    url,
    ...(provider ? { provider } : {}),
    ...(areaServed(text) ? { areaServed: areaServed(text) } : {}),
    ...(hours ? { hoursAvailable: hours } : {}),
    ...(coverImageObject(queue.cover_image_url, name)
      ? { image: coverImageObject(queue.cover_image_url, name) }
      : {}),
    ...(offers(queue, url, locale) ? { offers: offers(queue, url, locale) } : {}),
    inLanguage: locale,
  };
}

/** Attendance occurrence structured data: an Event. */
export function eventJsonLd(
  event: PublicEvent,
  name: string,
  description: string | null,
  queueText: LocalizedText | null,
  orgText: LocalizedText | null,
  locale: string,
): JsonLd {
  const q = event.queues;
  const snapshot = event.status === 'cancelled' ? event.cancelled_venue : null;
  const historic =
    snapshot?.translations.find((row) => row.locale === locale) ??
    snapshot?.translations.find((row) => row.locale === q?.default_locale);
  const venueText = historic ? { ...queueText, ...historic } : queueText;
  const hours = q ? openingHours(q.working_hours) : undefined;
  const place: JsonLd | undefined = q
    ? {
        '@type': 'Place',
        '@id': `${SITE_URL}/queues/${q.id}#place`,
        ...(venueText?.name ? { name: venueText.name } : {}),
        ...(venueText && postalAddress(venueText) ? { address: postalAddress(venueText) } : {}),
        ...(geo(snapshot ?? q) ? { geo: geo(snapshot ?? q) } : {}),
        ...(hours ? { openingHoursSpecification: hours } : {}),
      }
    : undefined;
  const offer = q ? offers(q, localizedUrl(locale, `/events/${event.id}`), locale) : undefined;
  return {
    '@context': 'https://schema.org',
    '@type': 'Event',
    '@id': `${SITE_URL}/events/${event.id}#entity`,
    name,
    ...(description ? { description } : {}),
    startDate: event.starts_at,
    endDate: event.ends_at,
    eventStatus: `https://schema.org/${event.status === 'cancelled' ? 'EventCancelled' : event.previous_starts_at ? 'EventRescheduled' : 'EventScheduled'}`,
    ...(event.previous_starts_at ? { previousStartDate: event.previous_starts_at } : {}),
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    url: localizedUrl(locale, `/events/${event.id}`),
    ...(coverImageObject(q?.cover_image_url, name)
      ? { image: coverImageObject(q?.cover_image_url, name) }
      : {}),
    ...(place ? { location: place } : {}),
    ...(orgText?.name
      ? {
          organizer: {
            '@type': 'Organization',
            name: orgText.name,
            ...(q?.organizations
              ? {
                  '@id': `${SITE_URL}/org/${q.organizations.id}#entity`,
                  url: localizedUrl(locale, `/org/${q.organizations.id}`),
                }
              : {}),
          },
        }
      : {}),
    ...(event.capacity != null
      ? {
          maximumAttendeeCapacity: event.capacity,
        }
      : {}),
    isAccessibleForFree: !(q?.is_paid ?? false),
    ...(offer ? { offers: offer } : {}),
    inLanguage: locale,
  };
}

export function breadcrumbJsonLd(items: { name: string; path: string }[], locale: string): JsonLd {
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
    alternateName: 'attnd.io — queues, bookings & events',
    url: localizedUrl(locale, '/'),
    inLanguage: locale,
    publisher: {
      '@type': 'Organization',
      '@id': `${SITE_URL}/#organization`,
      name: SITE_NAME,
      url: SITE_URL,
      logo: { '@type': 'ImageObject', url: DEFAULT_OG_IMAGE, ...OG_IMAGE_SIZE },
      ...(profileUrls().length ? { sameAs: profileUrls() } : {}),
    },
  };
}

/**
 * Standalone Organization node for the home and About pages. Search engines and
 * answer engines use it to resolve the brand, contact and social/app profiles.
 */
export function brandOrganizationJsonLd(locale: string): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': `${SITE_URL}/#organization`,
    name: SITE_NAME,
    url: SITE_URL,
    logo: { '@type': 'ImageObject', url: DEFAULT_OG_IMAGE, ...OG_IMAGE_SIZE },
    description:
      'Free-to-start queue management, appointment booking and event registration for local services.',
    contactPoint: {
      '@type': 'ContactPoint',
      contactType: 'customer support',
      email: LEGAL_CONTACT_EMAIL,
    },
    ...(profileUrls().length ? { sameAs: profileUrls() } : {}),
    inLanguage: locale,
  };
}

/**
 * Product node for the marketing landing pages. Google and AI answer engines
 * use this to identify the product category, platform, free offer and feature
 * set without inferring it from marketing prose.
 */
export function softwareApplicationJsonLd(input: {
  name: string;
  description: string | null;
  locale: string;
  path: string;
  features?: string[];
}): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: SITE_NAME,
    alternateName: input.name,
    applicationCategory: 'BusinessApplication',
    applicationSubCategory: 'Queue management, appointment booking and event registration',
    operatingSystem: 'Web, iOS, Android',
    url: localizedUrl(input.locale, input.path),
    ...(input.description ? { description: input.description } : {}),
    ...(input.features?.length ? { featureList: input.features } : {}),
    isAccessibleForFree: true,
    offers: {
      '@type': 'Offer',
      price: 0,
      priceCurrency: 'USD',
      description: 'Free plan available',
    },
    screenshot: { '@type': 'ImageObject', url: DEFAULT_OG_IMAGE, ...OG_IMAGE_SIZE },
    publisher: {
      '@type': 'Organization',
      '@id': `${SITE_URL}/#organization`,
      name: SITE_NAME,
      url: SITE_URL,
      ...(profileUrls().length ? { sameAs: profileUrls() } : {}),
    },
    ...(installUrls().length ? { installUrl: installUrls() } : {}),
    inLanguage: input.locale,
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
    primaryImageOfPage: { '@type': 'ImageObject', url: DEFAULT_OG_IMAGE, ...OG_IMAGE_SIZE },
  };
}
