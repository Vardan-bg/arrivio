/** Product identity. Keep this module dependency-free for backend-only builds. */
export const BRAND_NAME = 'attnd.io';
export const APP_SCHEME = 'attndio';

/**
 * Published UI translations can predate the rebrand. Normalize only UI resource
 * strings, never user-authored event text or account identities.
 */
export function rebrandUiResources(resources: Record<string, unknown>): Record<string, unknown> {
  function visit(value: unknown): unknown {
    if (typeof value === 'string') {
      return value.replace(/\barrivio\.app\b/gi, BRAND_NAME).replace(/\bArrivio\b/gi, BRAND_NAME);
    }
    if (Array.isArray(value)) return value.map(visit);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, visit(child)]));
    }
    return value;
  }
  return visit(resources) as Record<string, unknown>;
}

/** Parse the current app's ticket/check-in links without logging credentials. */
export function parseAppQr(
  data: string,
  kind: 'verify' | 'attendance',
): { id: string; credential: string } | null {
  const match =
    /^attndio:\/\/(?:[a-z]{2,3}(?:-[a-z0-9]+)*\/)?(verify|attendance)\/([^/?#]+)\/([^/?#]+)$/i.exec(
      data,
    );
  if (!match || match[1].toLowerCase() !== kind) return null;
  return { id: match[2], credential: match[3] };
}
