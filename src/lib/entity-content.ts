import { getCurrentLocale } from '@/lib/i18n/current';
import type { Tables } from '@/types/database';
import type { EntityContent, Organization, Queue } from '@/types/entities';

/** One locale's translation row as exposed by the `*_with_content` views. */
export type EntityTranslation = EntityContent & { locale: string };

const FIELDS = [
  'name',
  'description',
  'address',
  'city',
  'state_region',
  'postcode',
  'country',
  'country_code',
] as const;

/**
 * Resolve entity text for a locale: each field prefers that locale's row and
 * falls back to the source-locale row (`default_locale`). Mirrors the public
 * `localizeByName` and the backend `resolveTranslationContent`, so lists, feeds
 * and detail pages agree on the fallback.
 */
export function resolveEntityContent(
  translations: unknown,
  locale: string,
  defaultLocale: string | null | undefined,
): EntityContent {
  const rows = Array.isArray(translations) ? (translations as EntityTranslation[]) : [];
  const source = rows.find((r) => r.locale === defaultLocale);
  const row = rows.find((r) => r.locale === locale);
  const pick = (key: (typeof FIELDS)[number]): string | null => {
    const value = row?.[key] ?? source?.[key];
    return typeof value === 'string' && value ? value : null;
  };
  return {
    name: pick('name'),
    description: pick('description'),
    address: pick('address'),
    city: pick('city'),
    state_region: pick('state_region'),
    postcode: pick('postcode'),
    country: pick('country'),
    country_code: pick('country_code'),
  };
}

/** Resolve in the active UI locale (source fallback). */
export function localizedEntityContent(
  translations: unknown,
  defaultLocale: string | null | undefined,
  locale: string = getCurrentLocale(),
): EntityContent {
  return resolveEntityContent(translations, locale, defaultLocale);
}

/** A `queues_with_content` row with its text resolved for `locale`. */
export function localizedQueue(
  row: Tables<'queues_with_content'>,
  locale: string = getCurrentLocale(),
): Queue {
  const { translations, organization_translations, organization_default_locale, ...base } = row;
  const content = resolveEntityContent(translations, locale, row.default_locale);
  return {
    ...(base as unknown as Tables<'queues'> &
      EntityContent & { organization_name: string | null; organization_status: string | null }),
    ...content,
    organization_name: resolveEntityContent(
      organization_translations,
      locale,
      organization_default_locale,
    ).name,
  };
}

/** An `organizations_with_content` row with its text resolved for `locale`. */
export function localizedOrganization(
  row: Tables<'organizations_with_content'>,
  locale: string = getCurrentLocale(),
): Organization {
  const { translations, ...base } = row;
  return {
    ...(base as unknown as Tables<'organizations'> & EntityContent),
    ...resolveEntityContent(translations, locale, row.default_locale),
  };
}
