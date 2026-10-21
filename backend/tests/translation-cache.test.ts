import { afterAll, describe, expect, it } from 'vitest';

import { sql } from '../src/db';
import {
  isUsableCachedTranslation,
  loadLocaleTranslationCache,
  saveLocaleTranslationCache,
} from '../src/lib/translationCache';
import { pathKey } from '../src/lib/translate';

const locale = `cache-test-${Date.now()}`;

afterAll(async () => {
  await sql`delete from locale_translation_cache where locale = ${locale}`;
});

describe('locale translation cache', () => {
  it('round-trips validated values keyed by path and source text', async () => {
    const leaves = [
      { path: ['book', 'title'], value: 'Book' },
      { path: ['count'], value: '{{count}} places' },
    ];
    await saveLocaleTranslationCache(
      locale,
      [
        { key: 'book.title', source: 'Book', translated: 'Забронировать' },
        { key: 'count', source: '{{count}} places', translated: '{{count}} мест' },
      ],
      'groq',
      'openai/gpt-oss-20b',
    );

    const loaded = await loadLocaleTranslationCache(locale, leaves);
    expect(loaded.get(pathKey(['book', 'title']))).toBe('Забронировать');
    expect(loaded.get(pathKey(['count']))).toBe('{{count}} мест');
  });

  it('misses when the source text changes', async () => {
    const loaded = await loadLocaleTranslationCache(locale, [
      { path: ['book', 'title'], value: 'Booking' },
    ]);
    expect(loaded.size).toBe(0);
  });

  it('rejects corrupted placeholders and wrong-script values', () => {
    expect(isUsableCachedTranslation('{{count}} places', '{{otro}} lugares', 'es')).toBe(false);
    expect(isUsableCachedTranslation('Book', 'Book', 'ru')).toBe(false);
    expect(isUsableCachedTranslation('Book', 'Забронировать', 'ru')).toBe(true);
  });
});
