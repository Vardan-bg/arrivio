import type { FastifyBaseLogger } from 'fastify';

import { config } from '../config';
import { aiPurposes } from './aiPurposes';

/**
 * Provider-agnostic AI layer. Every free/paid provider that speaks the
 * OpenAI-compatible chat completions API is one registry entry; the env
 * decides which are configured and in which order. Calls fall back to the
 * next configured provider, which keeps free tiers (429s) usable.
 */

export type AiChatMessage = { role: 'system' | 'user'; content: string };

export type AiProvider = {
  id: string;
  label: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  /** Extra request-body fields specific to this provider/model (thinking off, caps). */
  options?: Record<string, unknown>;
};

export type AiChatResult = {
  json: unknown;
  text: string;
  provider: string;
  model: string;
  usage: unknown;
};

/**
 * Purposes are grouped so the same provider keys can serve different goals
 * with different models: translation uses fast, non-reasoning models; chat
 * (later) may use stronger/reasoning ones (`AI_<PROVIDER>_CHAT_MODEL`).
 */
export type AiPurposeGroup = 'translate' | 'chat';

type AiProviderEntry = {
  apiKey: string;
  model: string;
  chatModel: string;
  baseUrl: string;
  accountId?: string;
};

/** The part of `config.ai` the provider chain depends on (also a test seam). */
export type AiConfigShape = {
  providerOrder: string[];
  chatProviderOrder: string[];
  providers: Record<string, AiProviderEntry>;
  custom: { apiKey: string; baseUrl: string; model: string };
};

const BASE_URLS: Record<string, string> = {
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  mistral: 'https://api.mistral.ai/v1',
  cohere: 'https://api.cohere.ai/compatibility/v1',
  nvidia: 'https://integrate.api.nvidia.com/v1',
  zai: 'https://api.z.ai/api/paas/v4',
};

const LABELS: Record<string, string> = {
  gemini: 'Google AI Studio (Gemini)',
  groq: 'Groq',
  openrouter: 'OpenRouter',
  cloudflare: 'Cloudflare Workers AI',
  mistral: 'Mistral La Plateforme',
  cohere: 'Cohere',
  nvidia: 'NVIDIA NIM',
  zai: 'Z.ai (GLM)',
  custom: 'Custom OpenAI-compatible endpoint',
};

/**
 * Per-provider request-body extras. Translation never benefits from thinking
 * tokens (they burn the output budget and produce empty content on some
 * models), so every reasoning-capable provider gets its documented off-switch;
 * if a knob is unsupported the provider 400s fast and the chain moves on.
 * Verified against real 6KB chunks (2026-10).
 */
function providerOptions(id: string, model: string): Record<string, unknown> | undefined {
  switch (id) {
    case 'groq':
      // Qwen disables reasoning ("none"); gpt-oss cannot disable it, "low" is
      // the minimum and keeps reasoning to a few dozen tokens.
      return model.startsWith('qwen/') ? { reasoning_effort: 'none' } : { reasoning_effort: 'low' };
    case 'cloudflare':
      // Workers AI's OpenAI-compat endpoint silently ignores thinking-off
      // knobs for Qwen3 (probed), so the default model here is non-reasoning
      // Llama 3.3; cap output so larger chunks are not truncated.
      return { max_tokens: 8192 };
    case 'zai':
      return { thinking: { type: 'disabled' } };
    case 'openrouter':
      // Unified reasoning param; honored by the pinned free model. Drop if a
      // pinned model ever *mandates* reasoning (it would reject this).
      return { reasoning: { enabled: false } };
    default:
      return undefined;
  }
}

/**
 * Ordered provider chain for a purpose group. Chat may override both the
 * order and the model per provider; translation uses the fast defaults.
 */
export function providerChainForGroup(ai: AiConfigShape, group: AiPurposeGroup): AiProvider[] {
  const order =
    group === 'chat' && ai.chatProviderOrder.length > 0
      ? ai.chatProviderOrder
      : ai.providerOrder.length > 0
        ? ai.providerOrder
        : [
            // Fastest measured first (6KB chunk, 2026-10-20): Groq ~2-4s,
            // Gemini Flash-Lite ~11-30s, OpenRouter free ~12-20s, Cloudflare
            // ~30-90s, Z.ai ~45s. Providers without a key are skipped.
            'groq',
            'gemini',
            'openrouter',
            'cloudflare',
            'mistral',
            'cohere',
            'nvidia',
            'zai',
            'custom',
          ];
  const providers: AiProvider[] = [];
  for (const id of order) {
    if (id === 'custom') {
      const { apiKey, baseUrl, model } = ai.custom;
      if (apiKey && baseUrl && model) {
        providers.push({ id, label: LABELS[id], baseUrl, apiKey, model });
      }
      continue;
    }
    const entry = ai.providers[id];
    if (!entry) continue;
    const model = group === 'chat' && entry.chatModel ? entry.chatModel : entry.model;
    // OpenRouter is configured as a fallback and must never spend money: only
    // the free router or a `:free` variant is allowed through (any group).
    if (id === 'openrouter' && model !== 'openrouter/free' && !model.endsWith(':free')) {
      continue;
    }
    const defaultBase =
      id === 'cloudflare'
        ? entry.accountId
          ? `https://api.cloudflare.com/client/v4/accounts/${entry.accountId}/ai/v1`
          : ''
        : (BASE_URLS[id] ?? '');
    const baseUrl = (entry.baseUrl || defaultBase).replace(/\/$/, '');
    if (entry.apiKey && baseUrl) {
      providers.push({
        id,
        label: LABELS[id] ?? id,
        baseUrl,
        apiKey: entry.apiKey,
        model,
        options: group === 'translate' ? providerOptions(id, model) : undefined,
      });
    }
  }
  return providers;
}

/** The configured provider chain for a purpose group (empty = AI unavailable). */
export function resolveAiProviders(group: AiPurposeGroup = 'translate'): AiProvider[] {
  return providerChainForGroup(config.ai as AiConfigShape, group);
}

/** True when at least one provider is configured for translation. */
export function aiConfigured(): boolean {
  return resolveAiProviders().length > 0;
}

/** Parse model output; tolerates ```json fences and surrounding prose. */
export function parseAiJson(text: string): unknown {
  let trimmed = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  if (fenced) trimmed = fenced[1].trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new Error('ai response was not valid JSON');
  }
}

export async function chatWithProvider(
  provider: AiProvider,
  request: {
    messages: AiChatMessage[];
    json: boolean;
    timeoutMs: number;
    temperature?: number;
    maxTokens?: number;
  },
): Promise<AiChatResult> {
  try {
    const res = await fetch(`${provider.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${provider.apiKey}`,
      },
      body: JSON.stringify({
        model: provider.model,
        ...(request.json ? { response_format: { type: 'json_object' } } : {}),
        ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
        ...(provider.options ?? {}),
        ...(request.maxTokens !== undefined ? { max_tokens: request.maxTokens } : {}),
        messages: request.messages,
      }),
      signal: AbortSignal.timeout(request.timeoutMs),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status} ${body.slice(0, 300)}`);
    }
    const data = (await res.json()) as {
      choices?: { message?: { content?: string }; finish_reason?: string }[];
      usage?: unknown;
    };
    const content = data.choices?.[0]?.message?.content;
    if (data.choices?.[0]?.finish_reason === 'length')
      throw new Error('response truncated by output limit');
    if (!content) throw new Error('empty response');
    return {
      json: request.json ? parseAiJson(content) : content,
      text: content,
      provider: provider.id,
      model: provider.model,
      usage: data.usage ?? null,
    };
  } catch (err) {
    // Prefix every failure (HTTP, timeout, invalid JSON) with the provider so
    // the aggregated fallback error is diagnosable.
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(message.startsWith(`${provider.id}:`) ? message : `${provider.id}: ${message}`);
  }
}

/** Run one AI purpose (prompt registry) with provider fallback. */
export async function aiChat(request: {
  purpose: string;
  input: unknown;
  /** Repair only strings still missing after an earlier provider's partial response. */
  inputForAttempt?: () => unknown;
  log?: FastifyBaseLogger;
  /** Domain validation belongs inside the fallback chain, before accepting a provider. */
  validate?: (result: AiChatResult) => void | Promise<void>;
  timeoutMs?: number;
  /** Public identifiers only: never pass provider credentials into job progress. */
  onProviderStart?: (provider: { id: string; model: string }) => void | Promise<void>;
  /** Storage/control-plane failures must not be treated as bad model output. */
  shouldFallback?: (error: unknown) => boolean;
}): Promise<AiChatResult> {
  const purpose = aiPurposes[request.purpose as keyof typeof aiPurposes];
  if (!purpose) throw new Error(`unknown ai purpose: ${request.purpose}`);
  const providers = resolveAiProviders(purpose.group);
  if (providers.length === 0) throw new Error('ai_not_configured');
  const failures: string[] = [];
  for (const provider of providers) {
    const startedAt = Date.now();
    try {
      await request.onProviderStart?.({ id: provider.id, model: provider.model });
      const result = await chatWithProvider(provider, {
        messages: purpose.messages((request.inputForAttempt?.() ?? request.input) as never),
        json: purpose.json,
        timeoutMs: Math.min(request.timeoutMs ?? config.ai.timeoutMs, config.ai.timeoutMs),
        temperature: purpose.temperature,
        // Without a cap Groq may reject even a one-string repair before it runs
        // (observed: expected 1289 output tokens against a 1000 OTPM limit).
        maxTokens:
          request.purpose === 'translate.locales' && provider.id === 'groq'
            ? config.ai.groqTranslationMaxTokens || 900
            : undefined,
      });
      await request.validate?.(result);
      request.log?.info(
        {
          purpose: request.purpose,
          provider: provider.id,
          model: provider.model,
          ms: Date.now() - startedAt,
        },
        'ai call ok',
      );
      return result;
    } catch (err) {
      if (request.shouldFallback?.(err) === false) throw err;
      const message = err instanceof Error ? err.message : String(err);
      failures.push(message.startsWith(`${provider.id}:`) ? message : `${provider.id}: ${message}`);
      request.log?.warn(
        {
          purpose: request.purpose,
          provider: provider.id,
          model: provider.model,
          ms: Date.now() - startedAt,
          err: message,
        },
        'ai call failed',
      );
    }
  }
  throw new Error(`all ai providers failed: ${failures.join(' | ')}`);
}
