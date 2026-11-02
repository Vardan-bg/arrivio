import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

/**
 * Desktop web keeps the existing top navigation; phones, tablets and native
 * builds use the bottom tabs. The same breakpoint as the home category layout
 * keeps "desktop web" defined in one place.
 *
 * The server snapshot is desktop so static export still renders the top
 * navigation (and every crawlable link). Mobile web adopts the compact layout
 * after hydration. Native is always compact.
 */
export const MOBILE_TABS_BREAKPOINT = 1024;
export const MOBILE_TABS_MEDIA_QUERY = `(max-width: ${MOBILE_TABS_BREAKPOINT - 0.02}px)`;

function subscribe(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const media = window.matchMedia(MOBILE_TABS_MEDIA_QUERY);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

function getSnapshot(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(MOBILE_TABS_MEDIA_QUERY).matches;
}

function getServerSnapshot(): boolean {
  return false;
}

export function useMobileTabs(): boolean {
  const webMobile = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return Platform.OS !== 'web' || webMobile;
}
