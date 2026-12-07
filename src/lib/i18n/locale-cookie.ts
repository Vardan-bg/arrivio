import { Platform } from 'react-native';

/**
 * The language cookie read by the Cloudflare Pages root Function. The client
 * storage preference stays authoritative for the app UI; this cookie exists so
 * a bare-domain visit can be redirected before any JavaScript runs. Only an
 * explicit choice writes it — automatic detection never pins a visitor.
 */
export const ROOT_LOCALE_COOKIE = 'attndio_lang';

const MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

export function setLocaleCookie(code: string): void {
  if (Platform.OS !== 'web' || !code) return;
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  try {
    const value = encodeURIComponent(code);
    if (document.cookie.includes(`${ROOT_LOCALE_COOKIE}=${value}`)) return;
    const secure = window.location?.protocol === 'https:' ? '; Secure' : '';
    document.cookie =
      `${ROOT_LOCALE_COOKIE}=${value}; Path=/; Max-Age=${MAX_AGE_SECONDS}; ` +
      `SameSite=Lax${secure}`;
  } catch {
    // Storage can be blocked (private mode, cookie settings). The app still
    // remembers the choice locally; only the pre-JavaScript redirect is lost.
  }
}
