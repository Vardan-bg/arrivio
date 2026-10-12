import { seoDataId } from '@/lib/seo/data-id';
import { restGet } from '@/lib/public/rest';

/** A translation row; `name`/`description` are the translated text. */
export type Translation = {
  locale: string;
  name: string | null;
  description: string | null;
  address?: string | null;
};

export type PublicOrgRef = {
  id: string;
  name: string | null;
  status: string | null;
  city: string | null;
  country: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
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
  id: string;
  name: string | null;
  description: string | null;
  address: string | null;
  category: string | null;
  city: string | null;
  country: string | null;
  country_code: string | null;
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

export type PublicQueue = {
  id: string;
  name: string | null;
  description: string | null;
  address: string | null;
  category: string | null;
  mode: 'queue' | 'booking' | 'attendance';
  city: string | null;
  country: string | null;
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
  id: string;
  queue_id: string;
  starts_at: string;
  ends_at: string;
  timezone: string | null;
  capacity: number | null;
  going_count: number | null;
  status: string;
  queues: PublicQueue | null;
};

/** The current-language view of an entity's translatable text. */
export type LocalizedText = {
  name: string;
  description: string | null;
  /** Locale the returned text actually came from (default_locale on fallback). */
  sourceLocale: string;
  /** True when the requested locale had a translation. */
  translated: boolean;
};

/**
 * Resolve one entity's text for a locale: prefer the translation row, fall back
 * to the canonical (default-locale) columns. Never returns empty for `name`.
 */
export function localizeByName(
  canonical: { name: string | null; description: string | null },
  translations: Translation[],
  locale: string,
  defaultLocale: string,
): LocalizedText {
  const row = translations.find((t) => t.locale === locale);
  if (row && (row.name || row.description)) {
    return {
      name: row.name ?? canonical.name ?? '',
      description: row.description ?? canonical.description ?? null,
      sourceLocale: locale,
      translated: true,
    };
  }
  return {
    name: canonical.name ?? '',
    description: canonical.description ?? null,
    sourceLocale: defaultLocale,
    translated: false,
  };
}

const ORG_SELECT =
  'id,name,description,address,category,city,country,country_code,latitude,longitude,contact_email,contact_phone,website,logo_svg,default_locale,is_indexable,updated_at,organization_translations(locale,name,description,address)';

const QUEUE_SELECT =
  'id,name,description,address,category,mode,city,country,latitude,longitude,is_paid,ticket_price,currency,cover_image_url,organization_id,working_hours,default_locale,is_indexable,updated_at,' +
  'organizations(id,name,status,city,country,address,latitude,longitude),' +
  'queue_translations(locale,name,description),' +
  'queue_assignments(id,name,description,parent_id,sort_order,scope,queue_assignment_translations(locale,name,description))';

const EVENT_SELECT =
  'id,queue_id,starts_at,ends_at,timezone,capacity,going_count,status,' +
  'queues!inner(id,name,description,address,category,mode,city,country,latitude,longitude,is_paid,ticket_price,currency,cover_image_url,organization_id,working_hours,default_locale,is_indexable,updated_at,' +
  'organizations(id,name,status,city,country,address,latitude,longitude),' +
  'queue_translations(locale,name,description),' +
  'queue_assignments(id,name,description,parent_id,sort_order,scope,queue_assignment_translations(locale,name,description)))';

export async function getPublicOrganization(id: string): Promise<PublicOrganization | null> {
  const rows = await restGet<PublicOrganization[]>('organizations', {
    select: ORG_SELECT,
    id: `eq.${id}`,
    status: 'eq.confirmed',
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
    limit: '1',
  });
  return rows[0] ?? null;
}

export async function getPublicEvent(id: string): Promise<PublicEvent | null> {
  const rows = await restGet<PublicEvent[]>('attendance_occurrences', {
    select: EVENT_SELECT,
    id: `eq.${id}`,
    status: 'eq.active',
    limit: '1',
  });
  return rows[0] ?? null;
}

/** Minimal rows used to enumerate public pages for the catalog and sitemap. */
export type CatalogRow = {
  id: string;
  name: string | null;
  updated_at: string;
  is_indexable: boolean;
};

export async function listPublicOrganizations(limit = 5000): Promise<CatalogRow[]> {
  return restGet<CatalogRow[]>('organizations', {
    select: 'id,name,updated_at,is_indexable',
    status: 'eq.confirmed',
    limit: String(limit),
  });
}

export async function listPublicQueues(limit = 5000): Promise<CatalogRow[]> {
  return restGet<CatalogRow[]>('queues', {
    select: 'id,name,updated_at,is_indexable',
    status: 'eq.active',
    visibility: 'eq.listed',
    organization_id: 'not.is.null',
    limit: String(limit),
  });
}

export async function listPublicEvents(limit = 5000): Promise<CatalogRow[]> {
  return restGet<CatalogRow[]>('attendance_occurrences', {
    select:
      'id,starts_at,updated_at,status,queues!inner(name,is_indexable,status,visibility,organization_id)',
    status: 'eq.active',
    ends_at: `gt.${new Date().toISOString()}`,
    limit: String(limit),
  }) as unknown as Promise<CatalogRow[]>;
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
  const set = new Set<string>([defaultLocale]);
  for (const t of translations) {
    if (t.name || t.description) set.add(t.locale);
  }
  return [...set];
}

export type PageRef = { id: string; locales: string[] };

let orgPagesPromise: Promise<PageRef[]> | null = null;
/** Fetch + cache all public organizations once; returns ids with their locales. */
export function primeOrganizationPages(): Promise<PageRef[]> {
  orgPagesPromise ??= (async () => {
    const rows = await restGet<PublicOrganization[]>('organizations', {
      select: ORG_SELECT,
      status: 'eq.confirmed',
      limit: '5000',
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
    const rows = await restGet<PublicQueue[]>('queues', {
      select: QUEUE_SELECT,
      status: 'eq.active',
      visibility: 'eq.listed',
      organization_id: 'not.is.null',
      limit: '5000',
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
    const rows = await restGet<PublicEvent[]>('attendance_occurrences', {
      select: EVENT_SELECT,
      status: 'eq.active',
      ends_at: `gt.${new Date().toISOString()}`,
      limit: '5000',
    });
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

export async function listLanguages(): Promise<LanguageRow[]> {
  return restGet<LanguageRow[]>('languages', {
    select: 'code,english_name,native_name,flag,rtl,enabled,sort_order',
    order: 'sort_order.asc',
  });
}
