import Constants from 'expo-constants';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { API_URL } from '@/lib/api-url';
import { POLICY_VERSIONS } from '@/lib/legal';

/**
 * Social sign-in from the client's point of view.
 *
 * The API owns the provider exchange, so the client only opens a start URL and
 * comes back with a one-time code (never a session token). On web the whole page
 * navigates away; on native an in-app browser session returns the redirect URL.
 */

export type SocialProvider = 'google' | 'apple' | 'telegram' | 'linkedin';

const KNOWN_PROVIDERS: readonly SocialProvider[] = ['google', 'apple', 'telegram', 'linkedin'];

let providersPromise: Promise<SocialProvider[]> | null = null;

/** Providers the backend has credentials for. Cached per app session. */
export async function getEnabledProviders(): Promise<SocialProvider[]> {
  if (!providersPromise) {
    providersPromise = fetch(`${API_URL}/api/auth/oauth/providers`)
      .then(async (response) => {
        if (!response.ok) {
          providersPromise = null;
          return [];
        }
        const body = (await response.json()) as { providers?: unknown };
        const list = Array.isArray(body.providers) ? body.providers.map(String) : [];
        return KNOWN_PROVIDERS.filter((provider) => list.includes(provider));
      })
      .catch(() => {
        // Do not cache a transient failure: the next screen mount retries.
        providersPromise = null;
        return [];
      });
  }
  return providersPromise;
}

/** Test seam: forget the cached provider list. */
export function resetOAuthProvidersCache(): void {
  providersPromise = null;
}

/** The scheme the OS routes back into this app (`app.json` → `scheme`). */
export function nativeReturnUri(): string {
  const configured = (Constants.expoConfig as { scheme?: string } | null)?.scheme;
  return `${configured || 'attndio'}://oauth-callback`;
}

function encodeQuery(params: Record<string, string>): string {
  return Object.entries(params)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&');
}

export function buildStartUrl(
  provider: SocialProvider,
  options: {
    redirect?: string | null;
    locale?: string | null;
    acceptedTerms?: boolean;
  } = {},
): string {
  const query = encodeQuery({
    platform: Platform.OS === 'web' ? 'web' : 'native',
    locale: options.locale ?? 'en',
    redirect: options.redirect ?? '/',
    // Creation is gated on the current policy versions; the backend refuses a
    // stale client instead of recording consent that was never displayed.
    termsVersion: POLICY_VERSIONS.terms,
    privacyVersion: POLICY_VERSIONS.privacy,
    // Only a checked consent box may create an account. Sign-in pages omit it,
    // so a first-time social visitor must go through sign-up.
    ...(options.acceptedTerms ? { acceptedTerms: '1' } : {}),
  });
  return `${API_URL}/api/auth/oauth/${provider}/start?${query}`;
}

function readParam(rawUrl: string, key: string): string | null {
  const match = rawUrl.match(new RegExp(`[?&#]${key}=([^&#]*)`));
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

export type OAuthStartResult =
  | { status: 'redirecting' }
  | { status: 'cancelled' }
  | { status: 'code'; code: string }
  | { status: 'error'; error: string };

export async function startOAuth(
  provider: SocialProvider,
  options: {
    redirect?: string | null;
    locale?: string | null;
    acceptedTerms?: boolean;
  } = {},
): Promise<OAuthStartResult> {
  const url = buildStartUrl(provider, options);
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') window.location.assign(url);
    return { status: 'redirecting' };
  }
  const result = await WebBrowser.openAuthSessionAsync(url, nativeReturnUri());
  if (result.type !== 'success' || !result.url) return { status: 'cancelled' };
  const code = readParam(result.url, 'code');
  if (code) return { status: 'code', code };
  return { status: 'error', error: readParam(result.url, 'error') ?? 'provider_error' };
}
