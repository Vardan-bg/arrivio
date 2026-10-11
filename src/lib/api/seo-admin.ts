import { apiFetch } from '@/lib/api-client';

export type SeoPageType = 'static' | 'organization' | 'queue' | 'event';

export type SeoCatalogItem = {
  pageType: SeoPageType;
  id: string;
  name: string;
  path: string;
  isIndexable: boolean;
  updatedAt: string;
  /** false for always-noindex routes (auth screens, booking actions, private areas). */
  toggleable: boolean;
};

export type SeoCatalogParams = {
  pageType?: SeoPageType;
  q?: string;
  indexable?: boolean;
  limit?: number;
  offset?: number;
};

/** Admin-only: list public pages with their indexing state. */
export async function getSeoCatalog(
  params: SeoCatalogParams = {},
): Promise<{ items: SeoCatalogItem[]; total: number }> {
  const qs = new URLSearchParams();
  if (params.pageType) qs.set('pageType', params.pageType);
  if (params.q) qs.set('q', params.q);
  if (params.indexable !== undefined) qs.set('indexable', String(params.indexable));
  if (params.limit !== undefined) qs.set('limit', String(params.limit));
  if (params.offset !== undefined) qs.set('offset', String(params.offset));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiFetch(`/api/seo/catalog${suffix}`);
}

/** Admin-only: toggle search-engine indexing for one page. */
export async function setIndexable(
  pageType: SeoPageType,
  id: string,
  isIndexable: boolean,
): Promise<void> {
  await apiFetch('/api/admin/indexing', {
    method: 'PATCH',
    body: { pageType, id, isIndexable },
  });
}

/** Admin-only: register an additional language. */
export async function addLanguage(input: {
  code: string;
  englishName: string;
  nativeName: string;
  flag?: string;
  rtl?: boolean;
}): Promise<void> {
  await apiFetch('/api/admin/languages', { method: 'POST', body: input });
}

/** Admin-only: translate the English UI locale file into the given locales. */
export async function translateLocales(
  locales: string[],
): Promise<Record<string, Record<string, unknown>>> {
  const { files } = await apiFetch<{ files: Record<string, Record<string, unknown>> }>(
    '/api/admin/translate-locales',
    { method: 'POST', body: { locales } },
  );
  return files;
}

/** Admin-only: save a generated locale JSON as the PG source. */
export async function saveLanguageResources(
  code: string,
  resources: Record<string, unknown>,
): Promise<string> {
  const { version } = await apiFetch<{ version: string }>(
    `/api/admin/language-resources/${code}`,
    { method: 'PUT', body: { resources } },
  );
  return version;
}

/** Admin-only: publish a stored locale to Storage (versioned file + manifest). */
export async function publishLanguageResources(code: string): Promise<void> {
  await apiFetch(`/api/admin/language-resources/${code}/publish`, { method: 'POST' });
}

/** Admin-only: republish every stored locale + the manifest. */
export async function publishAllLanguageResources(): Promise<string[]> {
  const { codes } = await apiFetch<{ codes: string[] }>(
    '/api/admin/language-resources/publish-all',
    { method: 'POST' },
  );
  return codes;
}
