/**
 * One-way cleanup for published UI locale files that predate the rebrand.
 *
 * This is deliberately not a user-facing release artifact or consumer: it holds
 * the legacy strings only so generated locale snapshots match what the backend's
 * `rebrandUiResources` produces. Keep the rules in sync with
 * `backend/src/shared/brand.ts`.
 */
const LEGACY_DOMAIN = /\barrivio\.app\b/gi;
const LEGACY_NAME = /\bArrivio\b/gi;
const BRAND = 'attnd.io';

export function rebrandLocaleStrings(resources) {
  function visit(value) {
    if (typeof value === 'string') {
      return value.replace(LEGACY_DOMAIN, BRAND).replace(LEGACY_NAME, BRAND);
    }
    if (Array.isArray(value)) return value.map(visit);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, visit(child)]));
    }
    return value;
  }
  return visit(resources);
}
