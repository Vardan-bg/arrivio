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

  it('filters by the requested keys: other keys in the locale are not read', async () => {
    // A second key stored under the same locale must not leak into a load
    // that only asks for `count` — the query filters by context_key.
    const onlyCount = await loadLocaleTranslationCache(locale, [
      { path: ['count'], value: '{{count}} places' },
    ]);
    expect(onlyCount.size).toBe(1);
    expect(onlyCount.get(pathKey(['count']))).toBe('{{count}} мест');
    expect([...onlyCount.keys()]).not.toContain(pathKey(['book', 'title']));

    // An unknown key is a plain miss.
    const unknown = await loadLocaleTranslationCache(locale, [
      { path: ['unknown', 'key'], value: 'Whatever' },
    ]);
    expect(unknown.size).toBe(0);
  });

  it('rejects corrupted placeholders and wrong-script values', () => {
    expect(isUsableCachedTranslation('{{count}} places', '{{otro}} lugares', 'es')).toBe(false);
    expect(isUsableCachedTranslation('Book', 'Book', 'ru')).toBe(false);
    expect(isUsableCachedTranslation('Book', 'Забронировать', 'ru')).toBe(true);
  });

  it('skipScriptCheck accepts a latin leak but never a placeholder break', () => {
    const leaking = 'Розмір репозиторію Zebra';
    expect(isUsableCachedTranslation('Zebra repository size', leaking, 'uk')).toBe(false);
    expect(
      isUsableCachedTranslation('Zebra repository size', leaking, 'uk', {
        skipScriptCheck: true,
      }),
    ).toBe(true);
    expect(
      isUsableCachedTranslation('{{count}} places', 'sin marcador', 'es', {
        skipScriptCheck: true,
      }),
    ).toBe(false);
  });

  it('loads a manually pinned value past the script guard (admin override)', async () => {
    // The script guard only fires for locales in LOCALE_SCRIPTS, so this case
    // uses the real `uk` locale with a unique key and surgical cleanup.
    const key = `test.manual.${Date.now()}`;
    const source = 'Zebra repository size';
    const translated = 'Розмір репозиторію Zebra';
    try {
      await saveLocaleTranslationCache('uk', [{ key, source, translated }], 'manual', null);
      const loaded = await loadLocaleTranslationCache('uk', [{ path: key.split('.'), value: source }]);
      expect(loaded.get(pathKey(key.split('.')))).toBe(translated);

      // A provider (non-manual) row with the same leak is still re-validated.
      await saveLocaleTranslationCache('uk', [{ key, source, translated }], 'groq', 'm');
      const reloaded = await loadLocaleTranslationCache('uk', [
        { path: key.split('.'), value: source },
      ]);
      expect(reloaded.size).toBe(0);
    } finally {
      await sql`delete from locale_translation_cache where locale = 'uk' and context_key = ${key}`;
    }
  });
});
