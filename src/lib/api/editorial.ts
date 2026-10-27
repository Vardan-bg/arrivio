import { apiFetch } from '@/lib/api-client';
import type { EditorialCountry, EditorialEvent } from '@/lib/editorial';
export type EditorialAdminData = {
  settings: {
    enabled: boolean;
    use_system_models: boolean;
    daily_limit: number;
    daily_attempt_limit: number;
  };
  countries: EditorialCountry[];
  providers: { id: string; provider: string; model: string; enabled: boolean; priority: number }[];
  sources: {
    id: string;
    label: string;
    url: string;
    kind: string;
    country_code: string | null;
    enabled: boolean;
    last_result: string | null;
  }[];
  events: (EditorialEvent & { warnings: string[] })[];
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
export const editorialAdminWrite = (
  path: string,
  body: unknown,
  method: 'POST' | 'PATCH' | 'DELETE' = 'PATCH',
) => apiFetch<unknown>(`/api/admin/editorial/${path}`, { method, body });
