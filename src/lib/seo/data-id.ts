/**
 * DOM id of the JSON payload a page serializes for hydration, derived from the
 * reader's cache key. expo-router keeps the previous screen mounted, so a
 * single shared id (`__seo_entity__`) let whichever page rendered next read
 * the other screen's payload — e.g. home parsed the org entity as its feed and
 * crashed on `initialFeed.events.length`.
 */
export function seoDataId(cacheKey: string): string {
  return `__seo_data__:${cacheKey}`;
}
