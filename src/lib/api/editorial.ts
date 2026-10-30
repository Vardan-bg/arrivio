import { apiFetch } from '@/lib/api-client';
import type { EditorialCountry, EditorialEvent } from '@/lib/editorial';
export type EditorialAdminData = {
  settings: {
    enabled: boolean;
    use_system_models: boolean;
    daily_limit: number;
    daily_attempt_limit: number;
    attempts_per_day?: number;
    auto_pace?: boolean;
    indexing_enabled?: boolean;
  };
  cycle?: { id: string; starts_on: string; ends_on: string };
  pace?: {
    remaining: number;
    daysLeft: number;
    recommended: number;
    effective: number;
    days: number | null;
  };
  scores?: {
    source_id: string;
    country_code: string;
    language_code: string;
    score: number;
    successes: number;
    failures: number;
  }[];
  languages?: { code: string; enabled: boolean; published: boolean | null }[];
  countries: EditorialCountry[];
  providers: { id: string; provider: string; model: string; enabled: boolean; priority: number }[];
  sources: {
    id: string;
    label: string;
    url: string;
    kind: string;
    country_code: string | null;
    language_code?: string | null;
    enabled: boolean;
    last_result: string | null;
  }[];
  events: (EditorialEvent & {
    warnings: string[];
    processing_timings?: {
      search_ms: number;
      generation_ms: number;
      search_shared: boolean;
    } | null;
  })[];
  runs: {
    id: string;
    country_code: string;
    status: string;
    reason: string | null;
    started_at: string;
  }[];
  providerOptions: string[];
};
export const getEditorialAdmin = () => apiFetch<EditorialAdminData>('/api/admin/editorial');
export const getEditorialEvents = (filters: { q: string; status: string; offset: number }) =>
  apiFetch<{ events: EditorialAdminData['events']; total: number }>(
    `/api/admin/editorial/events?${new URLSearchParams({ ...filters, offset: String(filters.offset), limit: '20' })}`,
  );
export const editorialAdminWrite = (
  path: string,
  body: unknown,
  method: 'POST' | 'PATCH' | 'DELETE' = 'PATCH',
) => apiFetch<unknown>(`/api/admin/editorial/${path}`, { method, body });

export type EditorialDecision = {
  id: string;
  facts: EditorialEvent['facts'];
  outcome: string;
  reason: string;
  matched_event_id: string | null;
  event_id: string | null;
  event_status?: 'draft' | 'published' | 'disabled' | null;
  evidence: Record<string, unknown>;
  created_at: string;
};
export const getEditorialDecisions = (filters: { outcome: string; q: string; offset: number }) =>
  apiFetch<{ decisions: EditorialDecision[]; total: number }>(
    '/api/admin/editorial/decisions?' +
      new URLSearchParams({ ...filters, offset: String(filters.offset) }),
  );
