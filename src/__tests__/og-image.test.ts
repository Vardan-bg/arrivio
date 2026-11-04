import { coverImageUrl, ogImageUrl } from '@/lib/images/variants';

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

describe('coverImageUrl', () => {
  const objectUrl = 'https://proj.supabase.co/storage/v1/object/public/queue-covers/u/1.jpg';

  it('requests a cropped delivery size for card covers', () => {
    expect(coverImageUrl(objectUrl, 'md', { height: 256 })).toBe(
      'https://proj.supabase.co/storage/v1/render/image/public/queue-covers/u/1.jpg?width=256&height=256&resize=cover&quality=75',
    );
  });

  it('caps hero covers by width only and preserves an existing query', () => {
    const renderUrl = `${objectUrl.replace('/object/', '/render/image/')}?token=abc&width=99`;
    const result = coverImageUrl(renderUrl, 'lg');
    expect(result).toContain('width=1200');
    expect(result).toContain('token=abc');
    expect(result).not.toContain('height=');
    expect(result).toContain('resize=cover');
  });

  it('leaves external and signed URLs alone', () => {
    expect(coverImageUrl('https://cdn.example.com/a.jpg', 'sm')).toBe(
      'https://cdn.example.com/a.jpg',
    );
    const signed = 'https://proj.supabase.co/storage/v1/object/sign/x.jpg?token=1';
    expect(coverImageUrl(signed, 'sm')).toBe(signed);
  });
});
