import { restGet } from './rest';
import { primeEditorialPages } from './editorial';
import type { EditorialEvent } from '@/lib/editorial';
import {
  editorialDiscoveryOccurrence,
  orderDiscoveryOccurrences,
} from '../../../backend/src/shared/editorial-discovery';

import { resolveEntityContent } from '@/lib/entity-content';
import { normalizeStorageUrl } from '@/lib/storage-url';
import { seoDataId } from '@/lib/seo/data-id';
import type { DiscoveryOccurrence } from '@/lib/api/attendance';
import type { OrgWithDistance, ServiceDiscoverItem } from '@/lib/api/browse';
import { feedRanges } from '@/lib/discovery';

type QueueRow = {
  id: string;
  category: string;
  mode: string;
  cover_image_url: string | null;
  latitude: number | null;
  longitude: number | null;
  organization_id: string | null;
  default_locale: string;
  translations: unknown;
  organization_translations: unknown;
  organization_default_locale: string | null;
  created_at: string;
};

type OrgRow = {
  id: string;
  address: string | null;
  default_locale: string;
  translations: unknown;
};

type OccurrenceRow = {
  id: string;
  queue_id: string;
  starts_at: string;
  ends_at: string;
  timezone: string;
  capacity: number | null;
  going_count: number;
  queues_with_content: {
    category: string;
    latitude: number | null;
    longitude: number | null;
    cover_image_url: string | null;
    default_locale: string;
    translations: unknown;
    organization_translations: unknown;
    organization_default_locale: string | null;
  } | null;
};

export type HomeFeed = {
  services: ServiceDiscoverItem[];
  popular: DiscoveryOccurrence[];
  events: DiscoveryOccurrence[];
  range: 'today' | 'weekend' | 'upcoming';
};

export type CategoryFeed = { orgs: OrgWithDistance[]; events: DiscoveryOccurrence[] };

export type OrgQueueItem = {
  category?: string;
  coverImageUrl?: string | null;
  id: string;
  name: string;
  description: string | null;
  mode: string;
  waitingCount: number;
};

/** Build-time cache of public discovery data, keyed by `<name>:<locale>`. */
const cache = new Map<string, unknown>();

export function readCachedDiscovery<T>(key: string): T | null {
  return (cache.get(key) as T | undefined) ?? null;
}

/**
 * First-render data source for discovery pages: the build-time cache during
 * static export, the serialized payload during client hydration (so the first
 * render matches the prerendered HTML). The payload id is derived from `key`,
 * so a screen can never read what another mounted screen serialized.
 */
export function readInitialDiscovery<T>(key: string): T | null {
  if (typeof document !== 'undefined') {
    const el = document.getElementById(seoDataId(key));
    if (el?.textContent) {
      try {
        return JSON.parse(el.textContent) as T;
      } catch {
        /* fall through to the cache */
      }
    }
  }
  return readCachedDiscovery<T>(key);
}

function countTickets(rows: { queue_id: string }[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const t of rows) counts.set(t.queue_id, (counts.get(t.queue_id) ?? 0) + 1);
  return counts;
}

function buildOccurrences(
  rows: OccurrenceRow[],
  going: Map<string, number>,
  locale: string,
): DiscoveryOccurrence[] {
  return rows
    .filter((r) => r.queues_with_content)
    .map((r) => {
      const q = r.queues_with_content!;
      const text = resolveEntityContent(q.translations, locale, q.default_locale);
      const org = resolveEntityContent(
        q.organization_translations,
        locale,
        q.organization_default_locale,
      );
      return {
        id: r.id,
        queueId: r.queue_id,
        queueName: text.name ?? '',
        description: text.description,
        category: q.category,
        organizationName: org.name ?? '',
        address: text.address,
        city: text.city,
        country: text.country,
        latitude: q.latitude,
        longitude: q.longitude,
        coverImageUrl: normalizeStorageUrl(q.cover_image_url),
        startsAt: new Date(r.starts_at).toISOString(),
        endsAt: new Date(r.ends_at).toISOString(),
        timezone: r.timezone,
        capacity: r.capacity,
        goingCount: going.get(r.id) ?? 0,
      };
    });
}

type RawDiscovery = {
  editorial: EditorialEvent[];
  queues: QueueRow[];
  orgs: OrgRow[];
  tickets: { queue_id: string }[];
  occRows: OccurrenceRow[];
};

async function fetchRawDiscovery(): Promise<RawDiscovery> {
  const occurrenceQuery = {
    select:
      'id,queue_id,starts_at,ends_at,timezone,capacity,going_count,queues_with_content!inner(category,latitude,longitude,cover_image_url,default_locale,translations,organization_translations,organization_default_locale)',
    status: 'eq.active',
    ends_at: `gt.${new Date().toISOString()}`,
    'queues_with_content.mode': 'eq.attendance',
    'queues_with_content.status': 'eq.active',
    'queues_with_content.visibility': 'eq.listed',
  };
  const [queues, orgs, tickets, soonRows, popularRows, editorial] = await Promise.all([
    restGet<QueueRow[]>('queues_with_content', {
      select:
        'id,category,mode,cover_image_url,latitude,longitude,organization_id,default_locale,translations,organization_translations,organization_default_locale,created_at',
      status: 'eq.active',
      visibility: 'eq.listed',
      organization_id: 'not.is.null',
      organization_status: 'eq.confirmed',
      limit: '1000',
    }),
    restGet<OrgRow[]>('organizations_with_content', {
      select: 'id,address,default_locale,translations',
      status: 'eq.confirmed',
      limit: '5000',
    }),
    restGet<{ queue_id: string }[]>('tickets', {
      select: 'queue_id',
      status: 'in.(waiting,called,in_progress)',
      limit: '10000',
    }),
    restGet<OccurrenceRow[]>('attendance_occurrences', {
      ...occurrenceQuery,
      order: 'starts_at.asc',
      limit: '500',
    }),
    // Global popularity must not be limited to the first 500 chronological
    // dates or inferred from private RSVP rows invisible to anonymous export.
    restGet<OccurrenceRow[]>('attendance_occurrences', {
      ...occurrenceQuery,
      order: 'going_count.desc,starts_at.asc',
      limit: '10',
    }),
    primeEditorialPages(),
  ]);
  const occRows = [
    ...new Map([...soonRows, ...popularRows].map((row) => [row.id, row])).values(),
  ].sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime());
  return { queues, orgs, tickets, occRows, editorial };
}

/** Build every discovery payload for one locale (text resolved per locale). */
function buildLocale(raw: RawDiscovery, locale: string): void {
  const orgName = new Map(
    raw.orgs.map((o) => [
      o.id,
      resolveEntityContent(o.translations, locale, o.default_locale).name,
    ]),
  );
  const orgAddress = new Map(
    raw.orgs.map((o) => [
      o.id,
      resolveEntityContent(o.translations, locale, o.default_locale).address,
    ]),
  );
  const counts = countTickets(raw.tickets);

  // Services ("Book nearby"): booking/walk-in queues of confirmed orgs.
  const services: ServiceDiscoverItem[] = raw.queues
    .filter(
      (q) =>
        q.organization_id &&
        orgName.has(q.organization_id) &&
        (q.mode === 'booking' || q.mode === 'queue'),
    )
    .map((q) => {
      const text = resolveEntityContent(q.translations, locale, q.default_locale);
      return {
        id: q.id,
        name: text.name ?? '',
        description: text.description,
        category: q.category,
        coverImageUrl: normalizeStorageUrl(q.cover_image_url),
        organizationName: q.organization_id ? (orgName.get(q.organization_id) ?? null) : null,
        countryCode: text.country_code,
        city: text.city,
        latitude: q.latitude,
        longitude: q.longitude,
        waitingCount: counts.get(q.id) ?? 0,
        distanceKm: null,
      };
    })
    .sort((a, b) => b.waitingCount - a.waitingCount || a.name.localeCompare(b.name))
    .slice(0, 50);

  // Orgs by category (bookings view) + queues by org (org page).
  const byCategory = new Map<string, Map<string, number>>();
  const byOrg = new Map<string, OrgQueueItem[]>();
  for (const q of raw.queues) {
    if (!q.organization_id || !orgName.has(q.organization_id)) continue;
    if (q.mode !== 'booking' && q.mode !== 'queue') continue;
    const cat = byCategory.get(q.category) ?? new Map<string, number>();
    cat.set(q.organization_id, (cat.get(q.organization_id) ?? 0) + 1);
    byCategory.set(q.category, cat);
    const list = byOrg.get(q.organization_id) ?? [];
    const text = resolveEntityContent(q.translations, locale, q.default_locale);
    list.push({
      category: q.category,
      coverImageUrl: q.cover_image_url,
      id: q.id,
      name: text.name ?? '',
      description: text.description,
      mode: q.mode,
      waitingCount: counts.get(q.id) ?? 0,
    });
    byOrg.set(q.organization_id, list);
  }
  for (const [category, orgCounts] of byCategory) {
    const rows: OrgWithDistance[] = [...orgCounts.entries()]
      .map(([orgId, queueCount]) => {
        return {
          id: orgId,
          name: orgName.get(orgId) ?? null,
          address: orgAddress.get(orgId) ?? null,
          distanceKm: null,
          queueCount,
        } as unknown as OrgWithDistance;
      })
      .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''));
    cache.set(`category:${category}:${locale}`, { orgs: rows, events: [] } satisfies CategoryFeed);
  }

  const going = new Map<string, number>();
  for (const row of raw.occRows) going.set(row.id, Number(row.going_count ?? 0));
  const events: DiscoveryOccurrence[] = orderDiscoveryOccurrences([
    ...buildOccurrences(raw.occRows, going, locale),
    ...raw.editorial
      .map((event) => editorialDiscoveryOccurrence(event, locale))
      .filter((event) => Date.parse(event.endsAt) >= Date.now()),
  ]);
  const popular = orderDiscoveryOccurrences([...events], 'upcoming', 'popular').slice(0, 10);

  // Fill each category's events now that they exist.
  for (const category of new Set([...byCategory.keys(), ...events.map((e) => e.category)])) {
    const feed = (cache.get(`category:${category}:${locale}`) as CategoryFeed | undefined) ?? {
      orgs: [],
      events: [],
    };
    cache.set(`category:${category}:${locale}`, {
      ...feed,
      events: events.filter((e) => e.category === category).slice(0, 30),
    } satisfies CategoryFeed);
  }
  for (const [orgId, list] of byOrg) cache.set(`orgqueues:${orgId}:${locale}`, list);

  // Home initial range: first non-empty of today → weekend → upcoming.
  const ranges = feedRanges();
  const within = (e: DiscoveryOccurrence, w: { from: string; to: string }) =>
    new Date(e.startsAt) >= new Date(w.from) && new Date(e.startsAt) < new Date(w.to);
  const today = events.filter((e) => within(e, ranges.today));
  const weekend = events.filter((e) => within(e, ranges.weekend));
  const upcoming = events.filter((e) => within(e, ranges.upcoming));
  const range: HomeFeed['range'] = today.length ? 'today' : weekend.length ? 'weekend' : 'upcoming';
  const initial = today.length ? today : weekend.length ? weekend : upcoming;
  cache.set('home:' + locale, {
    services,
    popular,
    events: initial.slice(0, 30),
    range,
  } satisfies HomeFeed);
}

let rawPromise: Promise<RawDiscovery> | null = null;
const builtLocales = new Set<string>();

/**
 * Fetch the raw discovery data once and build every requested locale's payload
 * (home / category / org-queues), so each prerendered locale renders entity
 * text in its own language.
 */
export async function primePublicDiscovery(locales: string[]): Promise<void> {
  const raw = await (rawPromise ??= fetchRawDiscovery());
  for (const locale of locales) {
    if (builtLocales.has(locale)) continue;
    builtLocales.add(locale);
    buildLocale(raw, locale);
  }
}
