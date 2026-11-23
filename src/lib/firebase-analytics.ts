import { Platform } from 'react-native';
import Constants from 'expo-constants';

/**
 * Native bridge for Firebase Analytics (GA4). Android only for now; the web
 * build uses `firebase-analytics.web.ts` (no-op) and its own gtag integration.
 *
 * The module is required lazily and every call is guarded: Expo Go has no
 * native Firebase binary, and a top-level import would crash the bundle before
 * the app can explain why analytics is unavailable.
 */
type AnalyticsModule = typeof import('@react-native-firebase/analytics');

const isExpoGo = Constants.executionEnvironment === 'storeClient';
let moduleRef: AnalyticsModule | null | undefined;

function analytics(): AnalyticsModule | null {
  if (Platform.OS !== 'android' || isExpoGo) return null;
  if (moduleRef !== undefined) return moduleRef;
  try {
    // Lazy on purpose: Expo Go has no native Firebase binary, and a top-level
    // import would crash before this guard can run.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    moduleRef = require('@react-native-firebase/analytics') as AnalyticsModule;
  } catch {
    moduleRef = null;
  }
  return moduleRef;
}

/** Applies the visitor's choice; collection stays off until it is granted. */
export function setNativeAnalyticsEnabled(enabled: boolean): void {
  const mod = analytics();
  if (!mod) return;
  try {
    const instance = mod.getAnalytics();
    mod.setAnalyticsCollectionEnabled(instance, enabled);
    mod.setConsent(instance, {
      analytics_storage: enabled,
      ad_storage: false,
      ad_user_data: false,
      ad_personalization: false,
    });
  } catch {
    // A missing native module or a rejected consent update must never break the app.
  }
}

export function logNativeScreen(name: string): void {
  const mod = analytics();
  if (!mod) return;
  try {
    mod.logScreenView(mod.getAnalytics(), { screen_name: name, screen_class: name });
  } catch {
    // ignore
  }
}

export function logNativeEvent(name: string, params?: Record<string, string | number>): void {
  const mod = analytics();
  if (!mod) return;
  try {
    mod.logEvent(mod.getAnalytics(), name, params);
  } catch {
    // ignore
  }
}
