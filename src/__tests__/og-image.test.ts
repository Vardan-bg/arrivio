import { ogImageUrl } from '@/lib/images/variants';

describe('ogImageUrl', () => {
  const original = process.env.EXPO_PUBLIC_SUPABASE_URL;
  afterAll(() => {
    process.env.EXPO_PUBLIC_SUPABASE_URL = original;
  });

  it('passes through null/undefined and external URLs', () => {
    expect(ogImageUrl(null)).toBeNull();
    expect(ogImageUrl(undefined)).toBeNull();
    expect(ogImageUrl('https://example.com/a.jpg')).toBe('https://example.com/a.jpg');
  });

  it('rewrites a Supabase public object URL to a 1200x630 render URL', () => {
    process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://proj.supabase.co';
    let fn: typeof ogImageUrl = ogImageUrl;
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      fn = require('@/lib/images/variants').ogImageUrl as typeof ogImageUrl;
    });
    const input = 'https://proj.supabase.co/storage/v1/object/public/queue-covers/u/1.jpg';
    expect(fn(input)).toBe(
      'https://proj.supabase.co/storage/v1/render/image/public/queue-covers/u/1.jpg?width=1200&height=630&resize=cover',
    );
  });

  it('returns the URL unchanged when the storage env is not configured', () => {
    process.env.EXPO_PUBLIC_SUPABASE_URL = '';
    let fn: typeof ogImageUrl = ogImageUrl;
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      fn = require('@/lib/images/variants').ogImageUrl as typeof ogImageUrl;
    });
    const input = 'https://proj.supabase.co/storage/v1/object/public/queue-covers/u/1.jpg';
    expect(fn(input)).toBe(input);
  });
});
