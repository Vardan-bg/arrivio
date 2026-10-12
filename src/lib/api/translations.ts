import { apiFetch } from '@/lib/api-client';

export type TranslationStatus = 'ai' | 'ai_outdated' | 'manual' | 'manual_outdated' | 'empty';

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
  /** Lifecycle state of the translation (absent on the canonical row). */
  status?: TranslationStatus;
  /** Canonical fields that changed after the last AI translation. */
  stale_fields?: string[];
  ai_translated_at?: string | null;
  manual_edited_at?: string | null;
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

/** `changed: false` means the save was a no-op (content identical). */
export type SaveTranslationResult = { ok: true; changed: boolean };

export function getOrgTranslations(orgId: string): Promise<TranslationBundle> {
  return apiFetch(`/api/orgs/${orgId}/translations`);
}

export function saveOrgTranslation(
  orgId: string,
  locale: string,
  body: TranslationInput,
): Promise<SaveTranslationResult> {
  return apiFetch(`/api/orgs/${orgId}/translations/${locale}`, { method: 'PUT', body });
}

export type AiTranslateInput = {
  locales: string[];
  overwrite?: boolean;
  /** false = dedicated text-translation APIs only (no AI tokens); default true. */
  useAi?: boolean;
};

export function aiTranslateOrg(
  orgId: string,
  body: AiTranslateInput,
): Promise<{ jobId: string }> {
  return apiFetch(`/api/orgs/${orgId}/translations/ai`, { method: 'POST', body });
}

export function getQueueTranslations(queueId: string): Promise<TranslationBundle> {
  return apiFetch(`/api/queues/${queueId}/translations`);
}

export function saveQueueTranslation(
  queueId: string,
  locale: string,
  body: TranslationInput,
): Promise<SaveTranslationResult> {
  return apiFetch(`/api/queues/${queueId}/translations/${locale}`, { method: 'PUT', body });
}

export function aiTranslateQueue(
  queueId: string,
  body: AiTranslateInput,
): Promise<{ jobId: string }> {
  return apiFetch(`/api/queues/${queueId}/translations/ai`, { method: 'POST', body });
}

/**
 * Create-time auto-translation: translate a freshly created org/queue into
 * every other enabled language, using the dedicated text APIs only (no AI
 * tokens, and therefore unmetered). Never throws — creation must not fail
 * because translation is unavailable; returns the job id, or null when
 * nothing was queued (no targets, or no text API configured).
 */
export async function generateCreateTranslations(
  kind: 'org' | 'queue',
  id: string,
  locales: string[],
): Promise<string | null> {
  if (locales.length === 0) return null;
  try {
    const { jobId } =
      kind === 'org'
        ? await aiTranslateOrg(id, { locales, useAi: false })
        : await aiTranslateQueue(id, { locales, useAi: false });
    return jobId;
  } catch {
    return null;
  }
}
