import { randomUUID } from 'node:crypto';

import { config } from '../config';

/**
 * Runtime view of the AI/translator credentials. The values come either from
 * env (until an admin imports them) or from the `ai_connections` table. This
 * module has no DB dependency so the provider chain stays importable in pure
 * unit tests; `ai-config-db.ts` owns loading and refreshing the snapshot.
 */

export type AiReasoningTier = 'nonReasoning' | 'light' | 'heavy';

export type AiProviderEntry = {
  apiKey: string;
  model: string;
  chatModel: string;
  baseUrl: string;
  accountId?: string;
  /** OpenAI-style reasoning_effort sent to OpenCode Go / custom endpoints. */
  reasoning?: string;
  /** OpenRouter only: ordered free models grouped by reasoning weight. */
  tiers?: Partial<Record<AiReasoningTier, string[]>>;
};

/** The part of `config.ai` the provider chain depends on (also a test seam). */
export type AiConnectionConfig = AiProviderEntry & {
  /** Stable chain id: provider for legacy rows, provider + suffix for duplicates. */
  id: string;
  provider: string;
  priority: number;
  chatPriority?: number | null;
};

export type AiConfigShape = {
  providerOrder: string[];
  chatProviderOrder: string[];
  providers: Record<string, AiProviderEntry>;
  custom: { apiKey: string; baseUrl: string; model: string };
  /** Multiple rows per provider are supported after the slug migration. */
  connections?: AiConnectionConfig[];
};

export type TextTranslatorId = 'google' | 'azure';

export type TextTranslatorRuntime = {
  order: TextTranslatorId[];
  googleApiKey: string;
  azureKey: string;
  azureRegion: string;
};

export type AiRuntimeConfig = {
  initialized: boolean;
  source: 'env' | 'db';
  ai: AiConfigShape;
  text: TextTranslatorRuntime;
};

/**
 * OpenCode Go requires a non-generic client identity and a stable session id
 * for routing/caching. One process-wide session is acceptable for stateless
 * batch work; it carries no user identity.
 */
export const AI_USER_AGENT = 'attnd.io/1.0';
export const OPENCODE_SESSION = randomUUID();

export const BASE_URLS: Record<string, string> = {
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  opencode: 'https://opencode.ai/inference/go/openai/v1',
  mistral: 'https://api.mistral.ai/v1',
  cohere: 'https://api.cohere.ai/compatibility/v1',
  nvidia: 'https://integrate.api.nvidia.com/v1',
  zai: 'https://api.z.ai/api/paas/v4',
};

export const LABELS: Record<string, string> = {
  gemini: 'Google AI Studio (Gemini)',
  groq: 'Groq',
  openrouter: 'OpenRouter',
  opencode: 'OpenCode Go',
  cloudflare: 'Cloudflare Workers AI',
  mistral: 'Mistral La Plateforme',
  cohere: 'Cohere',
  nvidia: 'NVIDIA NIM',
  zai: 'Z.ai (GLM)',
  custom: 'Custom OpenAI-compatible endpoint',
};

/** Fastest measured first (6KB chunk, 2026-10-20). Providers without a key are skipped. */
export const DEFAULT_PROVIDER_ORDER = [
  'groq',
  'gemini',
  'openrouter',
  'opencode',
  'cloudflare',
  'mistral',
  'cohere',
  'nvidia',
  'zai',
  'custom',
];

export const AI_PROVIDER_IDS = DEFAULT_PROVIDER_ORDER;
export const TEXT_PROVIDER_IDS: TextTranslatorId[] = ['google', 'azure'];

export type AiProviderCatalogEntry = {
  id: string;
  label: string;
  defaultModel: string;
  baseUrl: string;
  needsAccountId: boolean;
  supportsTiers: boolean;
  custom: boolean;
};

export function aiProviderCatalog(): AiProviderCatalogEntry[] {
  const models = (config.ai?.providers ?? {}) as Record<string, AiProviderEntry | undefined>;
  return AI_PROVIDER_IDS.map((id) => ({
    id,
    label: LABELS[id] ?? id,
    defaultModel: models[id]?.model ?? '',
    baseUrl: BASE_URLS[id] ?? '',
    needsAccountId: id === 'cloudflare',
    supportsTiers: id === 'openrouter',
    custom: id === 'custom',
  }));
}

export function textProviderCatalog(): { id: TextTranslatorId; label: string }[] {
  return [
    { id: 'google', label: 'Google Cloud Translation v2' },
    { id: 'azure', label: 'Azure Translator' },
  ];
}

export function effectiveAiOrder(ai: AiConfigShape | null | undefined): string[] {
  return ai?.providerOrder?.length ? ai.providerOrder : DEFAULT_PROVIDER_ORDER;
}

/** The env-backed snapshot used until the admin initializes the managed table. */
export function envSnapshot(): AiRuntimeConfig {
  const source = (config.ai ?? {}) as Partial<AiConfigShape>;
  const order = source.providerOrder?.length ? source.providerOrder : DEFAULT_PROVIDER_ORDER;
  const chatOrder = source.chatProviderOrder?.length ? source.chatProviderOrder : order;
  const providers: Record<string, AiProviderEntry> = {};
  for (const [id, entry] of Object.entries(source.providers ?? {})) {
    providers[id] = { ...entry, tiers: entry.tiers ? { ...entry.tiers } : undefined };
  }
  const custom = {
    apiKey: source.custom?.apiKey ?? '',
    baseUrl: source.custom?.baseUrl ?? '',
    model: source.custom?.model ?? '',
  };
  const connections: AiConnectionConfig[] = [];
  let priority = 0;
  const chatPriorityFor = (id: string) => {
    const index = chatOrder.indexOf(id);
    return index >= 0 ? index : null;
  };
  for (const id of order) {
    if (id === 'custom') {
      if (custom.apiKey && custom.baseUrl && custom.model) {
        connections.push({
          id,
          provider: 'custom',
          apiKey: custom.apiKey,
          baseUrl: custom.baseUrl,
          model: custom.model,
          chatModel: '',
          priority: priority++,
          chatPriority: chatPriorityFor(id),
        });
      }
      continue;
    }
    const entry = providers[id];
    if (!entry?.apiKey) continue;
    connections.push({
      ...entry,
      id,
      provider: id,
      priority: priority++,
      chatPriority: chatPriorityFor(id),
    });
  }
  const text = config.textTranslate ?? { googleApiKey: '', azureKey: '', azureRegion: '' };
  const textOrder = TEXT_PROVIDER_IDS.filter((id) =>
    id === 'google' ? Boolean(text.googleApiKey) : Boolean(text.azureKey),
  );
  return {
    initialized: false,
    source: 'env',
    ai: {
      providerOrder: [...order],
      chatProviderOrder: [...chatOrder],
      providers,
      custom,
      connections,
    },
    text: {
      order: textOrder,
      googleApiKey: text.googleApiKey ?? '',
      azureKey: text.azureKey ?? '',
      azureRegion: text.azureRegion ?? '',
    },
  };
}

let snapshot: AiRuntimeConfig = envSnapshot();

export function aiRuntimeSnapshot(): AiRuntimeConfig {
  return snapshot;
}
export function currentAiConfig(): AiConfigShape {
  // Env is read live (not once at import) so a test or a supervisor-provided
  // value change is reflected without reinitializing the module. The DB
  // snapshot is only used after an admin initializes the managed table.
  return snapshot.source === 'env' ? envSnapshot().ai : snapshot.ai;
}
export function currentTextTranslateConfig(): TextTranslatorRuntime {
  return snapshot.source === 'env' ? envSnapshot().text : snapshot.text;
}
export function setAiRuntimeSnapshot(next: AiRuntimeConfig): void {
  snapshot = next;
}
