import { supabase } from '@/lib/supabase';
import { localizedOrganization, localizedQueue } from '@/lib/entity-content';
import { normalizeStorageUrl } from '@/lib/storage-url';
import type { Organization, Queue } from '@/types/entities';

export type OrgWithDistance = Organization & {
  distanceKm: number | null;
  queueCount: number;
};

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export async function getOrgsByCategory(
  category: string,
  userLat: number | null,
  userLng: number | null,
  locale?: string,
  countryCode?: string | null,
): Promise<OrgWithDistance[]> {
  let query = supabase
    .from('queues_with_content')
    .select('organization_id, latitude, longitude')
    .eq('category', category)
    .eq('status', 'active')
    .eq('visibility', 'listed')
    .in('mode', ['booking', 'queue'])
    .not('organization_id', 'is', null);
  // Discovery is country-scoped when the visitor has confirmed a region; a
  // queue in another country is not something they can realistically attend.
  if (countryCode) query = query.eq('country_code', countryCode.toUpperCase());
  const { data: queues } = await query;
  if (!queues || queues.length === 0) return [];

  const byOrg = new Map<string, { count: number; bestKm: number | null }>();
  for (const q of queues) {
    const orgId = q.organization_id;
    if (!orgId) continue;
    const entry = byOrg.get(orgId) ?? { count: 0, bestKm: null };
    entry.count += 1;
    if (userLat != null && userLng != null && q.latitude != null && q.longitude != null) {
      const km = haversineKm(userLat, userLng, q.latitude, q.longitude);
      if (entry.bestKm == null || km < entry.bestKm) entry.bestKm = km;
    }
    byOrg.set(orgId, entry);
  }

  const orgIds = [...byOrg.keys()];
  // Only confirmed organizations are discoverable in search/browse.
  const { data: orgs } = await supabase
    .from('organizations_with_content')
    .select('*')
    .in('id', orgIds)
    .eq('status', 'confirmed');
  if (!orgs) return [];

  const result: OrgWithDistance[] = orgs.map((row) => {
    const o = localizedOrganization(row, locale);
    return {
      ...o,
      distanceKm: byOrg.get(o.id)?.bestKm ?? null,
      queueCount: byOrg.get(o.id)?.count ?? 0,
    };
  });
  result.sort((a, b) => {
    if (a.distanceKm == null && b.distanceKm == null)
      return (a.name ?? '').localeCompare(b.name ?? '');
    if (a.distanceKm == null) return 1;
    if (b.distanceKm == null) return -1;
    return a.distanceKm - b.distanceKm;
  });
  return result;
}

export async function getOrgActiveQueues(
  orgId: string,
  category?: string,
  locale?: string,
): Promise<(Queue & { waitingCount: number })[]> {
  let query = supabase
    .from('queues_with_content')
    .select('*')
    .eq('organization_id', orgId)
    .eq('visibility', 'listed')
    .in('mode', ['booking', 'queue'])
    .eq('status', 'active');
  if (category) query = query.eq('category', category);
  const { data: queues } = await query.order('created_at', { ascending: false });
  if (!queues || queues.length === 0) return [];
  const resolved = queues.map((row) => localizedQueue(row, locale));

  const ids = resolved.map((q) => q.id);
  const { data: tickets } = await supabase
    .from('tickets')
    .select('queue_id')
    .in('queue_id', ids)
    .in('status', ['waiting', 'called', 'in_progress']);

  const counts = new Map<string, number>();
  for (const tk of tickets ?? []) {
    counts.set(tk.queue_id, (counts.get(tk.queue_id) ?? 0) + 1);
  }
  return resolved.map((q) => ({ ...q, waitingCount: counts.get(q.id) ?? 0 }));
}

export type QueueLiveStats = {
  waitingCount: number;
  estWaitMinutes: number | null;
};

export async function getQueueLiveStats(queueId: string): Promise<QueueLiveStats> {
  const { count } = await supabase
    .from('tickets')
    .select('id', { count: 'exact', head: true })
    .eq('queue_id', queueId)
    .in('status', ['waiting', 'called']);
  const waitingCount = count ?? 0;

  const { data: served } = await supabase
    .from('tickets')
    .select('service_start_time, completion_time')
    .eq('queue_id', queueId)
    .eq('status', 'completed')
    .not('service_start_time', 'is', null)
    .not('completion_time', 'is', null)
    .order('completion_time', { ascending: false })
    .limit(20);

  let avgServiceMin: number | null = null;
  if (served && served.length > 0) {
    const durations = served
      .map(
        (tk) =>
          (new Date(tk.completion_time!).getTime() - new Date(tk.service_start_time!).getTime()) /
          60000,
      )
      .filter((d) => d > 0 && d < 240);
    if (durations.length > 0) {
      avgServiceMin = durations.reduce((a, b) => a + b, 0) / durations.length;
    }
  }

  const perPerson = avgServiceMin ?? 10;
  return {
    waitingCount,
    estWaitMinutes: waitingCount > 0 ? Math.round(waitingCount * perPerson) : 0,
  };
}

export type ServiceDiscoverItem = {
  id: string;
  name: string;
  description: string | null;
  category: string;
  coverImageUrl: string | null;
  organizationName: string | null;
  countryCode: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  waitingCount: number;
  distanceKm: number | null;
};

/**
 * "Book nearby" feed: active, listed service queues of confirmed
 * organizations (booking + legacy walk-in rows; attendance has its own feed).
 */
export async function getDiscoverServices(
  userLat: number | null,
  userLng: number | null,
  limit = 10,
  locale?: string,
  countryCode?: string | null,
): Promise<ServiceDiscoverItem[]> {
  let query = supabase
    .from('queues_with_content')
    .select('*')
    .eq('status', 'active')
    .eq('visibility', 'listed')
    .eq('organization_status', 'confirmed')
    .not('organization_id', 'is', null)
    .in('mode', ['booking', 'queue'])
    .order('created_at', { ascending: false })
    .limit(50);
  if (countryCode) query = query.eq('country_code', countryCode.toUpperCase());
  const { data: queues, error } = await query;
  if (error) throw new Error(error.message);
  if (!queues || queues.length === 0) return [];
  const rows = queues.map((row) => localizedQueue(row, locale));

  const ids = rows.map((q) => q.id);
  const { data: tickets } = await supabase
    .from('tickets')
    .select('queue_id')
    .in('queue_id', ids)
    .in('status', ['waiting', 'called', 'in_progress']);

  const counts = new Map<string, number>();
  for (const tk of tickets ?? []) {
    counts.set(tk.queue_id, (counts.get(tk.queue_id) ?? 0) + 1);
  }

  const result: ServiceDiscoverItem[] = rows.map((q) => ({
    id: q.id,
    name: q.name ?? '',
    description: q.description,
    category: q.category,
    coverImageUrl: normalizeStorageUrl(q.cover_image_url),
    organizationName: q.organization_name,
    countryCode: q.country_code,
    city: q.city,
    latitude: q.latitude,
    longitude: q.longitude,
    waitingCount: counts.get(q.id) ?? 0,
    distanceKm:
      userLat != null && userLng != null && q.latitude != null && q.longitude != null
        ? haversineKm(userLat, userLng, q.latitude, q.longitude)
        : null,
  }));

  result.sort((a, b) => {
    if (a.distanceKm != null && b.distanceKm != null && a.distanceKm !== b.distanceKm) {
      return a.distanceKm - b.distanceKm;
    }
    if (a.distanceKm != null && b.distanceKm == null) return -1;
    if (b.distanceKm != null && a.distanceKm == null) return 1;
    if (b.waitingCount !== a.waitingCount) return b.waitingCount - a.waitingCount;
    return a.name.localeCompare(b.name);
  });
  return result.slice(0, limit);
}
