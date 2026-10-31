import { ANDROID_STORE_URL, IOS_STORE_URL, resolveStoreUrl } from '@/lib/constants/store-links';

describe('store links', () => {
  it('uses a configured listing URL, trimmed', () => {
    expect(resolveStoreUrl(' https://example.com/app ', 'https://fallback')).toBe(
      'https://example.com/app',
    );
  });

  it('falls back when the configured value is missing or blank', () => {
    expect(resolveStoreUrl(undefined, 'https://fallback')).toBe('https://fallback');
    expect(resolveStoreUrl('   ', 'https://fallback')).toBe('https://fallback');
  });

  it('defaults to the Play listing and the App Store', () => {
    expect(ANDROID_STORE_URL).toContain('play.google.com');
    expect(IOS_STORE_URL).toContain('apps.apple.com');
  });
});
