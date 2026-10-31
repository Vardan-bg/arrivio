import { normalizeStorageUrl } from '@/lib/storage-url';

const PROJECT = 'https://supabase.attnd.io';

describe('normalizeStorageUrl', () => {
  it('moves any stored Storage origin to the configured project', () => {
    expect(
      normalizeStorageUrl(
        'http://pc.tail45dfdb.ts.net:54321/storage/v1/object/public/queue-covers/a/b.jpg',
        PROJECT,
      ),
    ).toBe('https://supabase.attnd.io/storage/v1/object/public/queue-covers/a/b.jpg');
    expect(
      normalizeStorageUrl('https://old.supabase.co/storage/v1/object/sign/x.jpg?token=1', PROJECT),
    ).toBe('https://supabase.attnd.io/storage/v1/object/sign/x.jpg?token=1');
  });

  it('expands relative Storage paths and upgrades plain HTTP', () => {
    expect(normalizeStorageUrl('/storage/v1/object/public/a.jpg', PROJECT)).toBe(
      'https://supabase.attnd.io/storage/v1/object/public/a.jpg',
    );
    expect(normalizeStorageUrl('https://supabase.attnd.io/storage/v1/object/public/a.jpg', PROJECT)).toBe(
      'https://supabase.attnd.io/storage/v1/object/public/a.jpg',
    );
  });

  it('leaves external images and empty values alone', () => {
    expect(normalizeStorageUrl('https://cdn.example.com/a.jpg', PROJECT)).toBe(
      'https://cdn.example.com/a.jpg',
    );
    expect(normalizeStorageUrl('http://cdn.example.com/a.jpg', PROJECT)).toBe(
      'http://cdn.example.com/a.jpg',
    );
    expect(normalizeStorageUrl(null, PROJECT)).toBeNull();
    expect(normalizeStorageUrl(undefined, PROJECT)).toBeNull();
    expect(normalizeStorageUrl('http://pc:54321/storage/x', '')).toBe('http://pc:54321/storage/x');
  });

  it('keeps the configured project protocol for local previews', () => {
    expect(
      normalizeStorageUrl(
        'http://old.local/storage/v1/object/public/queue-covers/a.jpg',
        'http://pc:54321',
      ),
    ).toBe('http://pc:54321/storage/v1/object/public/queue-covers/a.jpg');
  });
});
