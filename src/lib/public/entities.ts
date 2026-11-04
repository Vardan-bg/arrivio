import { seoDataId } from '@/lib/seo/data-id';
import { restGet, restGetAll } from '@/lib/public/rest';
import { eventInExportWindow } from '@/lib/seo/eligibility';
import { discoveryLocales } from '@/lib/discoverability';
import {
  normalizeAttendancePage,
  defaultAttendancePage,
  type PublishedAttendancePage,
} from '@/lib/attendance-page';

/** A translation row; every translatable text field lives here, including the
 *  source locale's row (`default_locale` names it). */
export type Translation = {
  locale: string;
  name: string | null;
  description: string | null;
  address?: string | null;
  city?: string | null;
  state_region?: string | null;
  postcode?: string | null;
  country?: string | null;
  country_code?: string | null;
};

export type PublicOrgRef = {
  website?: string | null;
  id: string;
  status: string | null;
  is_indexable: boolean;
  latitude: number | null;
  longitude: number | null;
  default_locale: string;
  organization_translations: Translation[];
};

export type PublicService = {
  id: string;
  name: string | null;
  description: string | null;
  parent_id: string | null;
  sort_order: number | null;
  scope: string | null;
  queue_assignment_translations: Translation[];
};

export type PublicOrganization = {
  queues?: PublicOrganizationOffering[];
  status: string | null;
  id: string;
  category: string | null;
  latitude: number | null;
  longitude: number | null;
  contact_email: string | null;
  contact_phone: string | null;
  website: string | null;
  logo_svg: string | null;
  default_locale: string;
  is_indexable: boolean;
  updated_at: string;
  organization_translations: Translation[];
};

export type PublicOrganizationOffering = Pick<
  PublicQueue,
  | 'id'
  | 'mode'
  | 'status'
  | 'visibility'
  | 'category'
  | 'cover_image_url'
  | 'default_locale'
  | 'queue_translations'
>;

export type PublicQueue = {
  status: string | null;
  visibility: string | null;
  id: string;
  category: string | null;
  mode: 'queue' | 'booking' | 'attendance';
  latitude: number | null;
  longitude: number | null;
  is_paid: boolean;
  ticket_price: number | null;
  currency: string | null;
  cover_image_url: string | null;
  organization_id: string | null;
  /** `Record<'mon'..'sun', { enabled, start, end }>` (+ optional `overrides`). */
  working_hours: unknown;
  default_locale: string;
  is_indexable: boolean;
  updated_at: string;
  organizations: PublicOrgRef | null;
  queue_translations: Translation[];
  queue_assignments: PublicService[];
};

export type PublicEvent = {
  previous_starts_at?: string | null;
  cancelled_at?: string | null;
  cancelled_venue?: {
    latitude: number | null;
    longitude: number | null;
    translations: Translation[];
  } | null;
  page?: PublishedAttendancePage | null;
  id: string;
  queue_id: string;
  starts_at: string;
  ends_at: string;
  timezone: string | null;
  capacity: number | null;
  going_count?: number | null;
  status: string;
  queues: PublicQueue | null;
};

/** The current-language view of an entity's translatable text. */
export type LocalizedText = {
  name: string;
  description: string | null;
  address: string | null;
  city: string | null;
  state_region: string | null;
  postcode: string | null;
  country: string | null;
  country_code: string | null;
  /** Locale the returned text actually came from (source locale on fallback). */
  sourceLocale: string;
  /** True when the requested locale had a translation row. */
  translated: boolean;
};

/**
 * Resolve one entity's text for a locale. Each field prefers the requested
 * locale's row and falls back to the source-locale row (`defaultLocale`), which
 * always exists. Never returns empty for `name` when the source has one.
 */
export function localizeByName(
  translations: Translation[],
  locale: string,
  defaultLocale: string,
): LocalizedText {
  const source = translations.find((t) => t.locale === defaultLocale);
  const row = translations.find((t) => t.locale === locale);
  const pick = (key: keyof Translation): string | null => {
    const requested = row?.[key];
    const fallback = source?.[key];
    return (
      (typeof requested === 'string' && requested.trim()) ||
      (typeof fallback === 'string' && fallback.trim()) ||
      null
    );
  };
  const translated = Boolean(row?.name?.trim() || row?.description?.trim());
  return {
    name: pick('name') ?? '',
    description: pick('description'),
    address: pick('address'),
    city: pick('city'),
    state_region: pick('state_region'),
    postcode: pick('postcode'),
    country: pick('country'),
    country_code: pick('country_code'),
    sourceLocale: translated ? locale : defaultLocale,
    translated,
  };
}

const TRANSLATION_FIELDS =
  'locale,name,description,address,city,state_region,postcode,country,country_code';

const ORG_REF_SELECT = `id,status,is_indexable,latitude,longitude,default_locale,website,organization_translations(${TRANSLATION_FIELDS})`;

const ORG_SELECT =
  'id,status,category,latitude,longitude,contact_email,contact_phone,website,logo_svg,default_locale,is_indexable,updated_at,' +
  `organization_translations(${TRANSLATION_FIELDS}),` +
  `queues(id,mode,status,visibility,category,cover_image_url,default_locale,queue_translations(${TRANSLATION_FIELDS}))`;

const QUEUE_SELECT =
  'id,status,visibility,category,mode,latitude,longitude,is_paid,ticket_price,currency,cover_image_url,organization_id,working_hours,default_locale,is_indexable,updated_at,' +
  `organizations(${ORG_REF_SELECT}),` +
  `queue_translations(${TRANSLATION_FIELDS}),` +
  'queue_assignments(id,name,description,parent_id,sort_order,scope,queue_assignment_translations(locale,name,description))';

const EVENT_SELECT =
  'id,queue_id,starts_at,ends_at,timezone,capacity,status,previous_starts_at,cancelled_at,cancelled_venue,' +
  'queues!inner(id,status,visibility,category,mode,latitude,longitude,is_paid,ticket_price,currency,cover_image_url,organization_id,working_hours,default_locale,is_indexable,updated_at,' +
  `organizations(${ORG_REF_SELECT}),` +
  `queue_translations(${TRANSLATION_FIELDS}),` +
  'queue_assignments(id,name,description,parent_id,sort_order,scope,queue_assignment_translations(locale,name,description)))';

export async function getPublicOrganization(id: string): Promise<PublicOrganization | null> {
  const rows = await restGet<PublicOrganization[]>('organizations', {
    select: ORG_SELECT,
    id: `eq.${id}`,
    status: 'eq.confirmed',
    'queues.status': 'eq.active',
    'queues.visibility': 'eq.listed',
    'queues.mode': 'in.(booking,queue)',
    limit: '1',
  });
  return rows[0] ?? null;
}

export async function getPublicQueue(id: string): Promise<PublicQueue | null> {
  const rows = await restGet<PublicQueue[]>('queues', {
    select: QUEUE_SELECT,
    id: `eq.${id}`,
    status: 'eq.active',
    visibility: 'eq.listed',
    mode: 'in.(booking,queue)',
    limit: '1',
  });
  return rows[0] ?? null;
}

export async function getPublicEvent(id: string): Promise<PublicEvent | null> {
  const rows = await restGet<PublicEvent[]>('attendance_occurrences', {
    select: EVENT_SELECT,
    id: `eq.${id}`,
    status: 'in.(active,closed,cancelled)',
    'queues.mode': 'eq.attendance',
    limit: '1',
  });
  if (rows[0]) await attachPublishedPages(rows);
  return rows[0] ?? null;
}

export function eventVenueText(event: PublicEvent, locale: string): LocalizedText | null {
  const queue = event.queues;
  if (!queue) return null;
  const rows =
    event.status === 'cancelled' && event.cancelled_venue
      ? event.cancelled_venue.translations
      : queue.queue_translations;
  return localizeByName(rows, locale, queue.default_locale);
}

/** Public-only table; drafts and historical snapshots cannot enter SEO payloads. */
async function attachPublishedPages(events: PublicEvent[]) {
  if (!events.length) return;
  const queueIds = [...new Set(events.map((event) => event.queue_id))];
  type PublishedRow = {
    queue_id: string;
    revision: number;
    document: PublishedAttendancePage['document'];
    published_at: string;
  };
  const pages: PublishedRow[] = [];
  // Bound URL length and response size even for thousands of exported events.
  for (let offset = 0; offset < queueIds.length; offset += 100) {
    pages.push(
      ...(await restGet<PublishedRow[]>('attendance_page_publications', {
        select: 'queue_id,revision,document,published_at',
        queue_id: `in.(${queueIds.slice(offset, offset + 100).join(',')})`,
        limit: '100',
      })),
    );
  }
  const byQueue = new Map(
    pages.map((page) => [
      page.queue_id,
      {
        revision: page.revision,
        document: normalizeAttendancePage(page.document) ?? defaultAttendancePage(),
        publishedAt: page.published_at,
      },
    ]),
  );
  for (const event of events) event.page = byQueue.get(event.queue_id) ?? null;
}

// ---------------------------------------------------------------------------
// Build-time cache. `generateStaticParams` runs in the same Node process as the
// static render, so it primes this cache with full entity data; the page
// component reads it synchronously (no effect runs during SSG). On the client
// the cache is empty and the component falls back to a normal fetch.
// ---------------------------------------------------------------------------
const entityCache = new Map<string, unknown>();

export function readCachedEntity<T>(key: string): T | null {
  return (entityCache.get(key) as T | undefined) ?? null;
}

/**
 * First-render data source for public pages. During static export the build
 * cache is used; during client hydration the entity serialized into the HTML by
 * `<SeoData cacheKey=…>` is read, so the first client render matches the markup.
 * The payload id is derived from the key, so a screen can never read the
 * payload another mounted screen serialized (see `seoDataId`).
 */
export function readInitial<T>(cacheKey: string): T | null {
  if (typeof document !== 'undefined') {
    const el = document.getElementById(seoDataId(cacheKey));
    if (el?.textContent) {
      try {
        return JSON.parse(el.textContent) as T;
      } catch {
        /* fall through to cache */
      }
    }
  }
  return readCachedEntity<T>(cacheKey);
}

function translationLocales(defaultLocale: string, translations: Translation[]): string[] {
  return discoveryLocales(defaultLocale, translations);
}

export type PageRef = { id: string; locales: string[] };

let orgPagesPromise: Promise<PageRef[]> | null = null;
/** Fetch + cache all public organizations once; returns ids with their locales. */
export function primeOrganizationPages(): Promise<PageRef[]> {
  orgPagesPromise ??= (async () => {
    const rows = await restGetAll<PublicOrganization>('organizations', {
      select: ORG_SELECT,
      status: 'eq.confirmed',
      'queues.status': 'eq.active',
      'queues.visibility': 'eq.listed',
      'queues.mode': 'in.(booking,queue)',
    });
    for (const o of rows) entityCache.set(`organization:${o.id}`, o);
    return rows.map((o) => ({
      id: o.id,
      locales: translationLocales(o.default_locale, o.organization_translations),
    }));
  })();
  return orgPagesPromise;
}

let queuePagesPromise: Promise<PageRef[]> | null = null;
export function primeQueuePages(): Promise<PageRef[]> {
  queuePagesPromise ??= (async () => {
    const rows = await restGetAll<PublicQueue>('queues', {
      select: QUEUE_SELECT,
      status: 'eq.active',
      visibility: 'eq.listed',
      organization_id: 'not.is.null',
      mode: 'in.(booking,queue)',
    });
    for (const q of rows) entityCache.set(`queue:${q.id}`, q);
    return rows.map((q) => ({
      id: q.id,
      locales: translationLocales(q.default_locale, q.queue_translations),
    }));
  })();
  return queuePagesPromise;
}

let eventPagesPromise: Promise<PageRef[]> | null = null;
export function primeEventPages(): Promise<PageRef[]> {
  eventPagesPromise ??= (async () => {
    const fetched = await restGetAll<PublicEvent>('attendance_occurrences', {
      select: EVENT_SELECT,
      status: 'in.(active,closed,cancelled)',
      'queues.mode': 'eq.attendance',
      starts_at: `lte.${new Date(Date.now() + 180 * 86_400_000).toISOString()}`,
    });
    const rows = fetched.filter((event) => eventInExportWindow(event));
    await attachPublishedPages(rows);
    for (const e of rows) entityCache.set(`event:${e.id}`, e);
    return rows.map((e) => ({
      id: e.id,
      locales: e.queues
        ? translationLocales(e.queues.default_locale, e.queues.queue_translations)
        : [],
    }));
  })();
  return eventPagesPromise;
}

export type LanguageRow = {
  code: string;
  english_name: string;
  native_name: string;
  flag: string | null;
  rtl: boolean;
  enabled: boolean;
  sort_order: number;
};

/** Short-lived cache so a hydration remount does not repeat the registry query. */
let languageCache: { at: number; rows: LanguageRow[] } | null = null;
let languageInFlight: Promise<LanguageRow[]> | null = null;
const LANGUAGE_CACHE_TTL_MS = 60_000;

export async function listLanguages(options: { fresh?: boolean } = {}): Promise<LanguageRow[]> {
  if (!options.fresh && languageCache && Date.now() - languageCache.at < LANGUAGE_CACHE_TTL_MS) {
    return languageCache.rows;
  }
  if (!options.fresh && languageInFlight) return languageInFlight;

  const request = restGet<LanguageRow[]>('languages', {
    select: 'code,english_name,native_name,flag,rtl,enabled,sort_order',
    order: 'sort_order.asc',
  }).then((rows) => {
    // A superseded request must never overwrite a forced admin refresh.
    if (languageInFlight === request) languageCache = { at: Date.now(), rows };
    return rows;
  });
  languageInFlight = request;
  try {
    return await request;
  } finally {
    if (languageInFlight === request) languageInFlight = null;
  }
}
