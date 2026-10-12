import { restGet } from './rest';

import { seoDataId } from '@/lib/seo/data-id';
import type { DiscoveryOccurrence } from '@/lib/api/attendance';
import type { OrgWithDistance, ServiceDiscoverItem } from '@/lib/api/browse';
import { feedRanges } from '@/lib/discovery';

type QueueRow = {
  id: string;
  name: string;
  description: string | null;
  category: string;
  mode: string;
  cover_image_url: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  organization_id: string | null;
  created_at: string;
};

type OrgRow = { id: string; name: string; address: string | null };

type OccurrenceRow = {
  id: string;
  queue_id: string;
  starts_at: string;
  ends_at: string;
  timezone: string;
  capacity: number | null;
  queues: {
    name: string;
    description: string | null;
    category: string;
    address: string | null;
    city: string | null;
    country: string | null;
    latitude: number | null;
    longitude: number | null;
    cover_image_url: string | null;
    organizations: { name: string } | null;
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
  id: string;
  name: string;
  description: string | null;
  mode: string;
  waitingCount: number;
};

/** Build-time cache of public discovery data (mirrors `readInitial`'s cache). */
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

let primePromise: Promise<void> | null = null;

function countTickets(rows: { queue_id: string }[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const t of rows) counts.set(t.queue_id, (counts.get(t.queue_id) ?? 0) + 1);
  return counts;
}

function buildOccurrences(
  rows: OccurrenceRow[],
  going: Map<string, number>,
): DiscoveryOccurrence[] {
  return rows
    .filter((r) => r.queues)
    .map((r) => {
      const q = r.queues!;
      return {
        id: r.id,
        queueId: r.queue_id,
        queueName: q.name,
        description: q.description,
        category: q.category,
        organizationName: q.organizations?.name ?? '',
        address: q.address,
        city: q.city,
        country: q.country,
        latitude: q.latitude,
        longitude: q.longitude,
        coverImageUrl: q.cover_image_url,
        startsAt: new Date(r.starts_at).toISOString(),
        endsAt: new Date(r.ends_at).toISOString(),
        timezone: r.timezone,
        capacity: r.capacity,
        goingCount: going.get(r.id) ?? 0,
      };
    });
}

/**
 * Fetch everything the public discovery pages render, once, at static-export
 * time. Pages read it synchronously on first render (see `readCachedDiscovery`)
 * so the prerendered HTML contains real content instead of a loader.
 */
export function primePublicDiscovery(): Promise<void> {
  primePromise ??= (async () => {
    const [queues, orgs, tickets, occRows, registrations] = await Promise.all([
      restGet<QueueRow[]>('queues', {
        select:
          'id,name,description,category,mode,cover_image_url,city,latitude,longitude,organization_id,created_at',
        status: 'eq.active',
        visibility: 'eq.listed',
        organization_id: 'not.is.null',
        limit: '1000',
      }),
      restGet<OrgRow[]>('organizations', {
        select: 'id,name,address',
        status: 'eq.confirmed',
        limit: '5000',
      }),
      restGet<{ queue_id: string }[]>('tickets', {
        select: 'queue_id',
        status: 'in.(waiting,called,in_progress)',
        limit: '10000',
      }),
      restGet<OccurrenceRow[]>('attendance_occurrences', {
        select:
          'id,queue_id,starts_at,ends_at,timezone,capacity,queues!inner(name,description,category,address,city,country,latitude,longitude,cover_image_url,organizations(name))',
        status: 'eq.active',
        ends_at: `gt.${new Date().toISOString()}`,
        'queues.mode': 'eq.attendance',
        'queues.status': 'eq.active',
        'queues.visibility': 'eq.listed',
        order: 'starts_at.asc',
        limit: '500',
      }),
      restGet<{ occurrence_id: string }[]>('attendance_registrations', {
        select: 'occurrence_id',
        rsvp_status: 'eq.going',
        limit: '20000',
      }),
    ]);

    const orgName = new Map(orgs.map((o) => [o.id, o.name]));
    const counts = countTickets(tickets);

    // Services ("Book nearby"): booking/walk-in queues of confirmed orgs.
    const services: ServiceDiscoverItem[] = queues
      .filter(
        (q) =>
          q.organization_id &&
          orgName.has(q.organization_id) &&
          (q.mode === 'booking' || q.mode === 'queue'),
      )
      .map((q) => ({
        id: q.id,
        name: q.name,
        description: q.description,
        category: q.category,
        coverImageUrl: q.cover_image_url,
        organizationName: q.organization_id ? (orgName.get(q.organization_id) ?? null) : null,
        city: q.city,
        latitude: q.latitude,
        longitude: q.longitude,
        waitingCount: counts.get(q.id) ?? 0,
        distanceKm: null,
      }))
      .sort((a, b) => b.waitingCount - a.waitingCount || a.name.localeCompare(b.name))
      .slice(0, 50);

    // Orgs by category (bookings view) + queues by org (org page).
    const byCategory = new Map<string, Map<string, number>>();
    const byOrg = new Map<string, OrgQueueItem[]>();
    for (const q of queues) {
      if (!q.organization_id || !orgName.has(q.organization_id)) continue;
      const cat = byCategory.get(q.category) ?? new Map<string, number>();
      cat.set(q.organization_id, (cat.get(q.organization_id) ?? 0) + 1);
      byCategory.set(q.category, cat);
      const list = byOrg.get(q.organization_id) ?? [];
      list.push({
        id: q.id,
        name: q.name,
        description: q.description,
        mode: q.mode,
        waitingCount: counts.get(q.id) ?? 0,
      });
      byOrg.set(q.organization_id, list);
    }
    for (const [category, orgCounts] of byCategory) {
      const rows: OrgWithDistance[] = [...orgCounts.entries()]
        .map(([orgId, queueCount]) => {
          const o = orgs.find((x) => x.id === orgId)!;
          return {
            id: orgId,
            name: o.name,
            address: o.address,
            distanceKm: null,
            queueCount,
          } as unknown as OrgWithDistance;
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      cache.set(`category:${category}`, { orgs: rows, events: [] } satisfies CategoryFeed);
    }

    const going = new Map<string, number>();
    for (const r of registrations)
      going.set(r.occurrence_id, (going.get(r.occurrence_id) ?? 0) + 1);
    const events = buildOccurrences(occRows, going);
    const popular = [...events].sort((a, b) => b.goingCount - a.goingCount).slice(0, 10);

    // Fill each category's events now that they exist.
    for (const category of byCategory.keys()) {
      const feed = cache.get(`category:${category}`) as CategoryFeed;
      cache.set(`category:${category}`, {
        ...feed,
        events: events.filter((e) => e.category === category),
      } satisfies CategoryFeed);
    }
    for (const [orgId, list] of byOrg) cache.set(`orgqueues:${orgId}`, list);

    // Home initial range: first non-empty of today → weekend → upcoming.
    const ranges = feedRanges();
    const within = (e: DiscoveryOccurrence, w: { from: string; to: string }) =>
      new Date(e.startsAt) >= new Date(w.from) && new Date(e.startsAt) < new Date(w.to);
    const today = events.filter((e) => within(e, ranges.today));
    const weekend = events.filter((e) => within(e, ranges.weekend));
    const upcoming = events.filter((e) => within(e, ranges.upcoming));
    const range: HomeFeed['range'] = today.length
      ? 'today'
      : weekend.length
        ? 'weekend'
        : 'upcoming';
    const initial = today.length ? today : weekend.length ? weekend : upcoming;
    cache.set('home', { services, popular, events: initial, range } satisfies HomeFeed);
  })();
  return primePromise;
}
