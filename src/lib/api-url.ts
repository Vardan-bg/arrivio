/**
 * Resolve the backend origin once, fail-closed.
 *
 * A missing `EXPO_PUBLIC_API_URL` used to fall back to a localhost URL in every
 * bundle, so a deployment that forgot the variable silently talked to
 * the developer's machine (or timed out with an opaque network error). The
 * value is required in every environment: copy `.env.example` to `.env` for
 * local development; CI/EAS provide the production origin.
 *
 * Development web on a host served by the local dev proxy uses the page origin:
 * the proxy routes `/api`, `/ws`, `/rest`, `/storage` and `/auth` on that same
 * host. This is what lets one Metro bundle work at `attnd.io` on the PC and at
 * `pc.tail...` on the phone at the same time. Native and production builds use
 * the configured origin.
 *
 * Kept as a pure resolver so the behavior is unit-testable without reloading
 * modules (Metro inlines `process.env.EXPO_PUBLIC_*` at build time).
 */
export function devWebOrigin(): string | null {
  if (process.env.NODE_ENV === 'production' || typeof window === 'undefined') return null;
  const location = (window as Window & { location?: Location }).location;
  if (!location?.origin || !/^https?:$/.test(location.protocol)) return null;
  const host = location.hostname.toLowerCase();
  // Localhost/LAN development uses the explicit API/Supabase ports from env.
  if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') return null;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return null;
  return location.origin.replace(/\/+$/, '');
}

export function resolveApiUrl(
  raw: string | undefined,
  webOrigin: string | null = devWebOrigin(),
): string {
  if (webOrigin) return webOrigin;
  const value = raw?.trim();
  if (!value) {
    throw new Error(
      'EXPO_PUBLIC_API_URL is required. Copy .env.example to .env and set the API origin ' +
        '(the local API host in development or the public HTTPS origin in production).',
    );
  }
  return value.replace(/\/+$/, '');
}

/** `https://api…` -> `wss://api…/ws`, `http://…` -> `ws://…/ws`. */
export function websocketUrl(apiUrl: string): string {
  return `${apiUrl.replace(/^http/, 'ws')}/ws`;
}

export const API_URL = resolveApiUrl(process.env.EXPO_PUBLIC_API_URL);
export const WS_URL = websocketUrl(API_URL);
