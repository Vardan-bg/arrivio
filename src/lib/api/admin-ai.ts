import { apiFetch } from '@/lib/api-client';

/** Admin-only AI/translator credentials. The backend never returns key values. */

export type AdminAiKind = 'ai' | 'text';

export type AdminAiTiers = {
  nonReasoning: string[];
  light: string[];
  heavy: string[];
};

export type AdminAiConnection = {
  id: string;
  kind: AdminAiKind;
  provider: string;
  label: string;
  editable: boolean;
  apiKeySet: boolean;
  apiKey: string | null;
  baseUrl: string | null;
  model: string | null;
  chatModel: string | null;
  accountId: string | null;
  region: string | null;
  reasoning: string | null;
  tiers: AdminAiTiers | null;
  enabled: boolean;
  priority: number;
  chatPriority: number | null;
  updatedAt: string | null;
};

export type AdminAiProviderInfo = {
  id: string;
  label: string;
  defaultModel: string;
  baseUrl: string;
  needsAccountId: boolean;
  supportsTiers: boolean;
  custom: boolean;
};

export type AdminAiConfig = {
  initialized: boolean;
  source: 'env' | 'db';
  connections: AdminAiConnection[];
  catalog: {
    ai: AdminAiProviderInfo[];
    text: { id: string; label: string }[];
  };
};

export type AdminAiProbeModel = {
  id: string;
  name?: string;
  context?: number;
  inputLimit?: number;
  outputLimit?: number;
  pricing?: unknown;
};

export type AdminAiUsageProbe = {
  ok: boolean;
  status: number | null;
  latencyMs: number;
  models: AdminAiProbeModel[];
  model: AdminAiProbeModel | null;
  rateLimits: Record<string, string>;
  usage: Record<string, unknown> | null;
  notes: string[];
  error: string | null;
};

export type AdminAiConnectionInput = {
  kind: AdminAiKind;
  provider: string;
  apiKey?: string;
  baseUrl?: string | null;
  model?: string | null;
  chatModel?: string | null;
  accountId?: string | null;
  region?: string | null;
  reasoning?: string | null;
  tiers?: Partial<AdminAiTiers> | null;
  enabled?: boolean;
  priority?: number;
  chatPriority?: number | null;
  clearKey?: boolean;
};

export const getAdminAiConfig = () => apiFetch<AdminAiConfig>('/api/admin/ai/config');

export const createAdminAiConnection = (input: AdminAiConnectionInput) =>
  apiFetch<AdminAiConfig>('/api/admin/ai/connections', { method: 'POST', body: input });

export const updateAdminAiConnection = (id: string, input: AdminAiConnectionInput) =>
  apiFetch<AdminAiConfig>(`/api/admin/ai/connections/${id}`, { method: 'PATCH', body: input });

export const deleteAdminAiConnection = (id: string) =>
  apiFetch<{ ok: boolean }>(`/api/admin/ai/connections/${id}`, { method: 'DELETE' });

/** Read-only provider probe: model catalog, rate-limit headers and usage. */
export const probeAdminAiConnection = (id: string) =>
  apiFetch<AdminAiUsageProbe>(`/api/admin/ai/connections/${id}/probe`, { method: 'POST' });
