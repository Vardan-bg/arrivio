import { Platform } from 'react-native';

import { POLICY_VERSIONS } from '@/lib/legal';

const API = 'https://api.example.test';

const originalFetch = global.fetch;

function mockFetch(impl: () => Promise<unknown>) {
  global.fetch = jest.fn(impl) as unknown as typeof fetch;
}

describe('social sign-in client', () => {
  beforeEach(() => {
    jest.resetModules();
    process.env.EXPO_PUBLIC_API_URL = API;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    delete process.env.EXPO_PUBLIC_API_URL;
  });

  it('builds a start URL carrying the provider, platform and policy versions', () => {
    const { buildStartUrl } = require('@/lib/api/oauth') as typeof import('@/lib/api/oauth');
    const url = new URL(
      buildStartUrl('google', { redirect: '/account/security?tab=1', locale: 'es' }),
    );
    expect(`${url.origin}${url.pathname}`).toBe(`${API}/api/auth/oauth/google/start`);
    expect(url.searchParams.get('locale')).toBe('es');
    expect(url.searchParams.get('redirect')).toBe('/account/security?tab=1');
    expect(url.searchParams.get('platform')).toBe(Platform.OS === 'web' ? 'web' : 'native');
    expect(url.searchParams.get('termsVersion')).toBe(POLICY_VERSIONS.terms);
    expect(url.searchParams.get('privacyVersion')).toBe(POLICY_VERSIONS.privacy);
    // A sign-in page has no consent box, so it must never claim consent.
    expect(url.searchParams.get('acceptedTerms')).toBeNull();
  });

  it('only claims consent when the registration box is checked', () => {
    const { buildStartUrl } = require('@/lib/api/oauth') as typeof import('@/lib/api/oauth');
    const url = new URL(buildStartUrl('google', { acceptedTerms: true }));
    expect(url.searchParams.get('acceptedTerms')).toBe('1');
  });

  it('routes the native session back into the app scheme', () => {
    const { nativeReturnUri } = require('@/lib/api/oauth') as typeof import('@/lib/api/oauth');
    expect(nativeReturnUri()).toBe('attndio://oauth-callback');
  });

  it('only advertises providers the backend reports', async () => {
    mockFetch(async () => ({
      ok: true,
      json: async () => ({ providers: ['facebook', 'google', 'linkedin'] }),
    }));
    const oauth = require('@/lib/api/oauth') as typeof import('@/lib/api/oauth');
    oauth.resetOAuthProvidersCache();
    await expect(oauth.getEnabledProviders()).resolves.toEqual(['google', 'linkedin']);
  });

  it('returns an empty list when the API is unreachable', async () => {
    mockFetch(async () => {
      throw new Error('offline');
    });
    const oauth = require('@/lib/api/oauth') as typeof import('@/lib/api/oauth');
    oauth.resetOAuthProvidersCache();
    await expect(oauth.getEnabledProviders()).resolves.toEqual([]);
  });
});
