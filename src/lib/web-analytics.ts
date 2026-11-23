import { Platform } from 'react-native';

/**
 * Google Analytics 4 for the static web build only. Nothing here runs on
 * native, in development, or before the visitor allows analytics storage in
 * Cookie settings (see `useGoogleAnalytics`). The measurement ID is a public
 * build-time value (`EXPO_PUBLIC_GA_MEASUREMENT_ID`), not a secret.
 */
export const GA_MEASUREMENT_ID = (process.env.EXPO_PUBLIC_GA_MEASUREMENT_ID ?? '').trim();

type Gtag = (...args: unknown[]) => void;
type AnalyticsWindow = Window & {
  dataLayer?: unknown[];
  gtag?: Gtag;
  __attndioGa?: string;
};

export function isGaConfigured(id: string = GA_MEASUREMENT_ID): boolean {
  return /^G-[A-Z0-9]{4,}$/i.test(id);
}

export function gaScriptUrl(id: string): string {
  return `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
}

const FALLBACK_SITE_HOST = 'attnd.io';

/** Deployable origin from the public build env; never a preview host. */
export function siteHost(siteUrl: string | undefined = process.env.EXPO_PUBLIC_SITE_URL): string {
  try {
    const host = new URL(siteUrl ?? '').hostname.toLowerCase();
    return host || FALLBACK_SITE_HOST;
  } catch {
    return FALLBACK_SITE_HOST;
  }
}

/**
 * Only the real site origin may report. Local dev servers, preview deployments
 * and embedded terminals share the same build and must not pollute the property.
 */
export function shouldTrackHost(hostname: string, siteUrl?: string): boolean {
  return hostname.trim().toLowerCase() === siteHost(siteUrl);
}

/** Embedded terminals and device frames must not pollute page-view counts. */
export function shouldTrackPath(pathname: string): boolean {
  return !/(^|\/)(embed|device)(\/|$)/.test(pathname);
}

function analyticsWindow(): AnalyticsWindow | null {
  if (Platform.OS !== 'web') return null;
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  return window as AnalyticsWindow;
}

/** Loads gtag once; returns false when analytics is unavailable or disabled. */
export function installGoogleAnalytics(id: string = GA_MEASUREMENT_ID): boolean {
  if (__DEV__ || !isGaConfigured(id)) return false;
  const win = analyticsWindow();
  if (!win || !shouldTrackHost(win.location.hostname)) return false;
  win.dataLayer = win.dataLayer ?? [];
  win.gtag =
    win.gtag ??
    // The official snippet forwards the `arguments` object. gtag.js ignores
    // plain arrays pushed by an arrow shim, which silently disabled collection.
    (function gtag(this: unknown) {
      win.dataLayer!.push(arguments as unknown as unknown[]);
    } as Gtag);
  if (win.__attndioGa === id) return true;
  win.gtag('js', new Date());
  win.gtag('config', id, { send_page_view: false });
  const script = document.createElement('script');
  script.async = true;
  script.src = gaScriptUrl(id);
  document.head.appendChild(script);
  win.__attndioGa = id;
  return true;
}

/** Sends a single page view after consent; the loader disables auto page views. */
export function trackPageView(pathname: string, id: string = GA_MEASUREMENT_ID): boolean {
  if (__DEV__ || !isGaConfigured(id) || !shouldTrackPath(pathname)) return false;
  const win = analyticsWindow();
  if (!win || !shouldTrackHost(win.location.hostname)) return false;
  if (win.__attndioGa !== id || !win.gtag) return false;
  win.gtag('event', 'page_view', {
    page_path: pathname,
    page_location: `${win.location.origin}${pathname}`,
    page_title: document.title,
  });
  return true;
}
