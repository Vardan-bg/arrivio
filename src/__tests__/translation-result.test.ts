import { partitionGeneratedLocales, type LanguageResourceMeta } from '@/lib/api/seo-admin';

function resource(
  code: string,
  version: string,
  publishedVersion: string | null,
): LanguageResourceMeta {
  return { code, version, publishedVersion, updatedAt: '', publishedAt: null };
}

describe('partitionGeneratedLocales', () => {
  it('treats a regenerated locale whose version is still published as unchanged', () => {
    const { saved, unchanged } = partitionGeneratedLocales(
      ['hi', 'fr'],
      [resource('hi', 'same', 'same'), resource('fr', 'new', 'old')],
    );
    expect(unchanged).toEqual(['hi']);
    expect(saved).toEqual(['fr']);
  });

  it('counts a locale with no stored row or no published version as saved', () => {
    const { saved, unchanged } = partitionGeneratedLocales(
      ['hy', 'ar'],
      [resource('hy', 'fresh', null), resource('ar', 'v1', null)],
    );
    expect(unchanged).toEqual([]);
    expect(saved).toEqual(['hy', 'ar']);
  });

  it('is empty for an empty result set', () => {
    expect(partitionGeneratedLocales([], [])).toEqual({ saved: [], unchanged: [] });
  });
});
