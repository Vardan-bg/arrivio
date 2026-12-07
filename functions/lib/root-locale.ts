/**
 * Locale negotiation for the Cloudflare Pages root redirect.
 *
 * This module lives under `functions/lib` on purpose: Pages Functions are
 * bundled separately from the Expo client, so it stays dependency-free and is
 * unit-tested directly from `src/__tests__`.
 *
 * `/_i18n/root-locales.json` (written by `scripts/generate-web-seo.mjs` from
 * the actual exported locales) is the allowlist. It is fetched through
 * `env.ASSETS`, so the redirect can never point at a language directory that
 * was not exported.
 */

export const ROOT_LOCALE_COOKIE = 'attndio_lang';

export type RootLocaleConfig = {
  defaultLocale: string;
  locales: readonly string[];
};

/** Safe fallback when the build asset is unavailable. */
export const ROOT_LOCALE_FALLBACK: RootLocaleConfig = {
  defaultLocale: 'en',
  locales: ['en'],
};

/**
 * Map a BCP-47 tag onto an available code: exact match first, then the base
 * language, then any regional code sharing that base (zh-Hant -> zh-CN).
 */
export function normalizeLocaleTag(
  tag: string | null | undefined,
  available: readonly string[],
): string | null {
  const value = typeof tag === 'string' ? tag.trim().toLowerCase() : '';
  if (!value) return null;
  const exact = available.find((code) => code.toLowerCase() === value);
  if (exact) return exact;
  const base = value.split('-')[0];
  if (!base) return null;
  const bare = available.find((code) => code.toLowerCase() === base);
  if (bare) return bare;
  return available.find((code) => code.toLowerCase().startsWith(`${base}-`)) ?? null;
}

/**
 * Ordered language tags from an `Accept-Language` header. Honours q-values
 * while keeping the browser's order for equal weights; wildcards are ignored.
 */
export function parseAcceptLanguage(header: string | null): string[] {
  if (!header) return [];
  return header
    .split(',')
    .map((part, index) => {
      const [tag, ...params] = part.trim().split(';');
      let quality = 1;
      for (const param of params) {
        const match = /^\s*q\s*=\s*([0-9.]+)\s*$/i.exec(param);
        if (!match) continue;
        const parsed = Number(match[1]);
        if (Number.isFinite(parsed)) quality = parsed;
      }
      return { tag: tag.trim().toLowerCase(), quality, index };
    })
    .filter((entry) => entry.tag && entry.tag !== '*' && entry.quality > 0)
    .sort((a, b) => b.quality - a.quality || a.index - b.index)
    .map((entry) => entry.tag);
}

/** Read one cookie value from a `Cookie` header without depending on a runtime. */
export function readLocaleCookie(
  header: string | null,
  name: string = ROOT_LOCALE_COOKIE,
): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    const raw = part.slice(separator + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
}

/**
 * The saved explicit choice wins (the app writes `attndio_lang` when the user
 * switches language); otherwise the browser's ordered languages; otherwise the
 * default. Only codes present in the exported set are returned.
 */
export function chooseRootLocale(input: {
  cookie: string | null;
  acceptLanguage: string | null;
  config: RootLocaleConfig;
}): string {
  const { cookie, acceptLanguage, config } = input;
  for (const tag of [cookie, ...parseAcceptLanguage(acceptLanguage)]) {
    const match = normalizeLocaleTag(tag, config.locales);
    if (match) return match;
  }
  return normalizeLocaleTag(config.defaultLocale, config.locales) ?? config.locales[0] ?? 'en';
}
