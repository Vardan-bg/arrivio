/** @typedef {{status?: string | null, is_indexable?: boolean | null}} OrganizationEligibility */
/** @typedef {{status?: string | null, visibility?: string | null, is_indexable?: boolean | null, organizations?: OrganizationEligibility | null}} QueueEligibility */

/**
 * Shared by the app's metadata and the Node sitemap writer. Keep this module
 * runtime-free so administrative flags cannot mean different things to each.
 * @param {OrganizationEligibility | null | undefined} org
 */
export function organizationIndexable(org) {
  return org?.status === 'confirmed' && org.is_indexable === true;
}

/** @param {QueueEligibility | null | undefined} queue */
export function queueIndexable(queue) {
  // The database calls public visibility "listed". Flags are opt-outs only.
  return (
    queue?.status === 'active' &&
    queue.visibility === 'listed' &&
    queue.is_indexable === true &&
    organizationIndexable(queue.organizations)
  );
}

/** @param {{status?: string | null, queues?: QueueEligibility | null} | null | undefined} event */
export function eventIndexable(event) {
  return event?.status === 'active' && queueIndexable(event.queues);
}
