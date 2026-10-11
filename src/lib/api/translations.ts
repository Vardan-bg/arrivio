import { apiFetch } from '@/lib/api-client';

export type TranslationRow = {
  locale: string;
  name: string | null;
  description: string | null;
  address?: string | null;
  city?: string | null;
  state_region?: string | null;
  postcode?: string | null;
  country?: string | null;
  country_code?: string | null;
  latitude?: number | null;
  longitude?: number | null;
};

export type TranslationBundle = {
  defaultLocale: string;
  canonical: TranslationRow;
  translations: TranslationRow[];
};

export type TranslationInput = {
  name?: string;
  description?: string;
  address?: string;
  city?: string;
  state_region?: string;
  postcode?: string;
  country?: string;
  country_code?: string;
  latitude?: number | null;
  longitude?: number | null;
};

export function getOrgTranslations(orgId: string): Promise<TranslationBundle> {
  return apiFetch(`/api/orgs/${orgId}/translations`);
}

export function saveOrgTranslation(
  orgId: string,
  locale: string,
  body: TranslationInput,
): Promise<{ ok: true }> {
  return apiFetch(`/api/orgs/${orgId}/translations/${locale}`, { method: 'PUT', body });
}

export function getQueueTranslations(queueId: string): Promise<TranslationBundle> {
  return apiFetch(`/api/queues/${queueId}/translations`);
}

export function saveQueueTranslation(
  queueId: string,
  locale: string,
  body: TranslationInput,
): Promise<{ ok: true }> {
  return apiFetch(`/api/queues/${queueId}/translations/${locale}`, { method: 'PUT', body });
}
