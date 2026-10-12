import { apiFetch } from '@/lib/api-client';

/** `ai` = stored text is exactly the AI output, `manual` = edited/written by
 *  hand, `empty` = no text yet. Freshness is not tracked by design. */
export type TranslationStatus = 'ai' | 'manual' | 'empty';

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
  /** Origin of the stored text (absent on the canonical row). */
  status?: TranslationStatus;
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

/**
 * One locale of an atomic batch save. `aiJobId` attaches the draft-only AI job
 * the text was generated from, so the backend can stamp the AI origin (and the
 * manual marker when the user edited the generated text).
 */
export type TranslationSaveEntry = TranslationInput & { locale: string; aiJobId?: string };

export function getOrgTranslations(orgId: string): Promise<TranslationBundle> {
  return apiFetch(`/api/orgs/${orgId}/translations`);
}

/** Save every edited locale in one transaction (all land, or none). */
export function saveOrgTranslations(
  orgId: string,
  translations: TranslationSaveEntry[],
): Promise<SaveTranslationResult> {
  return apiFetch(`/api/orgs/${orgId}/translations/batch`, {
    method: 'POST',
    body: { translations },
  });
}

export type AiTranslateInput = {
  locales: string[];
  /** false = dedicated text-translation APIs only (no AI tokens); default true. */
  useAi?: boolean;
  /**
   * Editor draft generation: translate `source` (the current canonical editor
   * fields, unsaved edits included) and return the generated fields in the job
   * result. Nothing is persisted — the explicit Save confirms the drafts.
   */
  draftOnly?: boolean;
  source?: TranslationInput;
};

export function aiTranslateOrg(orgId: string, body: AiTranslateInput): Promise<{ jobId: string }> {
  return apiFetch(`/api/orgs/${orgId}/translations/ai`, { method: 'POST', body });
}

export function getQueueTranslations(queueId: string): Promise<TranslationBundle> {
  return apiFetch(`/api/queues/${queueId}/translations`);
}

/** Save every edited locale in one transaction (all land, or none). */
export function saveQueueTranslations(
  queueId: string,
  translations: TranslationSaveEntry[],
): Promise<SaveTranslationResult> {
  return apiFetch(`/api/queues/${queueId}/translations/batch`, {
    method: 'POST',
    body: { translations },
  });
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
 * tokens, and therefore unmetered). Applied server-side (the create-time
 * workflow persists translations directly). Never throws — creation must not
 * fail because translation is unavailable; returns the job id, or null when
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
