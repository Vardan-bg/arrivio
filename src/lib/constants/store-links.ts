/**
 * Store listing links for the "get the app" badges on the public home page.
 *
 * Both are overridable at build time (the same `.env` / `.env.local` plane the
 * rest of the client uses) so a hosted deploy can point at the real listings
 * without a code change. Defaults: the Play listing derived from the Android
 * package id, and an App Store search for the app name until the numeric App
 * Store id exists.
 */
const ANDROID_FALLBACK = 'https://play.google.com/store/apps/details?id=com.tanches.attndio';
const IOS_FALLBACK = 'https://apps.apple.com/search?term=attnd.io';

export function resolveStoreUrl(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim();
  return trimmed ? trimmed : fallback;
}

export const ANDROID_STORE_URL = resolveStoreUrl(
  process.env.EXPO_PUBLIC_ANDROID_STORE_URL,
  ANDROID_FALLBACK,
);

export const IOS_STORE_URL = resolveStoreUrl(process.env.EXPO_PUBLIC_IOS_STORE_URL, IOS_FALLBACK);
