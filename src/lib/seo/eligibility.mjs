/** @typedef {{status?: string | null, is_indexable?: boolean | null}} OrganizationEligibility */
/** @typedef {{mode?: string | null, status?: string | null, visibility?: string | null, is_indexable?: boolean | null, organizations?: OrganizationEligibility | null}} QueueEligibility */

/**
 * Shared by the app's metadata and the Node sitemap writer. Keep this module
 * runtime-free so administrative flags cannot mean different things to each.
 * @param {OrganizationEligibility | null | undefined} org
 */
export function organizationIndexable(org) {
  return org?.status === 'confirmed' && org.is_indexable === true;
}

/** @param {QueueEligibility | null | undefined} queue */
function publicParentIndexable(queue) {
  // The database calls public visibility "listed". Flags are opt-outs only.
  return (
    queue?.status === 'active' &&
    queue.visibility === 'listed' &&
    queue.is_indexable === true &&
    organizationIndexable(queue.organizations)
  );
}

/** A service page and an attendance occurrence are distinct public route types.
 * @param {QueueEligibility | null | undefined} queue */
export function queueIndexable(queue) {
  return ['booking', 'queue'].includes(queue?.mode ?? '') && publicParentIndexable(queue);
}

/** @param {{status?: string | null, starts_at?: string, ends_at?: string, queues?: QueueEligibility | null} | null | undefined} event */
export function eventIndexable(event, now = Date.now()) {
  if (
    !event ||
    !['active', 'closed', 'cancelled'].includes(event.status ?? '') ||
    event.queues?.mode !== 'attendance' ||
    !publicParentIndexable(event.queues)
  )
    return false;
  if (!event.ends_at) return true;
  if (event.status === 'cancelled') return eventInExportWindow(event, now);
  return Date.parse(event.ends_at) > now && (!event.starts_at || eventInExportWindow(event, now));
}

/** Export policy is bounded, while known historical URLs may remain readable. */
export function eventInExportWindow(event, now = Date.now()) {
  const start = Date.parse(event.starts_at),
    end = Date.parse(event.ends_at);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return false;
  const day = 86_400_000;
  if (start > now + 180 * day) return false;
  const anchor =
    event.status === 'cancelled' ? Math.max(end, Date.parse(event.cancelled_at ?? '') || end) : end;
  return anchor >= now - 90 * day;
}
