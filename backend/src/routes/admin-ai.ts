import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';

import { sql } from '../db';
import { decryptSecret, encryptSecret } from '../lib/attendance-secrets';
import {
  aiAdminConfigView,
  ensureAiInitialized,
  refreshAiConfig,
  type AiConnectionKind,
  type AiConnectionRow,
} from '../lib/ai-config-db';
import { AI_PROVIDER_IDS, TEXT_PROVIDER_IDS, type AiReasoningTier } from '../lib/ai-runtime';
import { probeConnection } from '../lib/ai-usage';
import { isAdmin } from '../lib/orgs';

/**
 * Platform-admin AI credentials: one place for the OpenAI-compatible provider
 * chain and the dedicated text translators. Secrets are encrypted at rest and
 * never returned (the API only reports whether a key is set).
 */

const uuid = { type: 'string', format: 'uuid' } as const;
const MAX_KEY = 4000;
const MAX_TEXT = 500;
const TIER_KEYS: AiReasoningTier[] = ['nonReasoning', 'light', 'heavy'];

const tiersSchema = {
  type: 'object',
  additionalProperties: false,
  properties: Object.fromEntries(
    TIER_KEYS.map((key) => [
      key,
      { type: 'array', items: { type: 'string', maxLength: 200 }, maxItems: 20 },
    ]),
  ),
} as const;

const REASONING_VALUES = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;

const connectionFields = {
  provider: { type: 'string', minLength: 1, maxLength: 60 },
  apiKey: { type: 'string', maxLength: MAX_KEY },
  baseUrl: { type: ['string', 'null'], maxLength: MAX_TEXT },
  model: { type: ['string', 'null'], maxLength: 200 },
  chatModel: { type: ['string', 'null'], maxLength: 200 },
  accountId: { type: ['string', 'null'], maxLength: 200 },
  region: { type: ['string', 'null'], maxLength: 60 },
  reasoning: {
    anyOf: [{ type: 'string', enum: REASONING_VALUES }, { type: 'null' }],
  },
  tiers: { anyOf: [tiersSchema, { type: 'null' }] },
  enabled: { type: 'boolean' },
  priority: { type: 'integer', minimum: -10_000, maximum: 10_000 },
  chatPriority: {
    type: ['integer', 'null'],
    minimum: -10_000,
    maximum: 10_000,
  },
} as const;

type ConnectionBody = {
  kind?: AiConnectionKind;
  provider?: string;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  chatModel?: string;
  accountId?: string;
  region?: string;
  reasoning?: string | null;
  tiers?: Partial<Record<AiReasoningTier, string[]>>;
  enabled?: boolean;
  priority?: number;
  chatPriority?: number | null;
  clearKey?: boolean;
};

const text = (value: unknown): string | null => {
  if (value == null) return null;
  const trimmed = String(value).trim();
  return trimmed || null;
};

function normalizeTiers(value: ConnectionBody['tiers']): Record<string, string[]> | null {
  if (!value) return null;
  const out: Record<string, string[]> = {};
  for (const key of TIER_KEYS) {
    const list = (value[key] ?? []).map((item) => item.trim()).filter(Boolean);
    if (list.length) out[key] = list;
  }
  return Object.keys(out).length ? out : null;
}

function validProvider(kind: AiConnectionKind, provider: string): boolean {
  return kind === 'ai'
    ? AI_PROVIDER_IDS.includes(provider)
    : (TEXT_PROVIDER_IDS as string[]).includes(provider);
}

/**
 * Providers whose row would be unusable (no model for AI, no endpoint for the
 * custom provider) are rejected instead of silently disappearing from the chain.
 */
function validateShape(
  kind: AiConnectionKind,
  provider: string,
  model: string | null,
  baseUrl: string | null,
  tiers: Record<string, string[]> | null,
) {
  if (kind !== 'ai') return true;
  // OpenRouter is normally tier-driven, so a single model pin is optional.
  if (provider === 'openrouter' && tiers) return true;
  if (!model) return false;
  if (provider === 'custom' && !baseUrl) return false;
  return true;
}

export async function adminAiRoutes(app: FastifyInstance) {
  app.addHook('preHandler', async (request, reply) => {
    await app.requireAuth(request, reply);
    if (reply.sent) return;
    if (!(await isAdmin(request.userId))) return reply.code(403).send({ error: 'forbidden' });
  });

  app.get('/api/admin/ai/config', async (_request, reply) => {
    try {
      return await aiAdminConfigView();
    } catch {
      return reply.code(503).send({ error: 'ai_config_unavailable' });
    }
  });

  app.post<{ Params: { id: string } }>(
    '/api/admin/ai/connections/:id/probe',
    { schema: { params: { type: 'object', required: ['id'], properties: { id: uuid } } } },
    async (request, reply) => {
      const [row] = await sql<AiConnectionRow[]>`
        select id, kind, provider, api_key_encrypted, base_url, model, chat_model,
          account_id, region, reasoning, tiers, enabled, priority, chat_priority, slug, updated_at
        from ai_connections where id = ${request.params.id}`;
      if (!row) return reply.code(404).send({ error: 'not_found' });
      const apiKey = decryptSecret(row.api_key_encrypted);
      if (!apiKey) return reply.code(400).send({ error: 'no_key' });
      return probeConnection(row, apiKey);
    },
  );

  app.post<{ Body: ConnectionBody & { kind: AiConnectionKind } }>(
    '/api/admin/ai/connections',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['kind', 'provider', 'apiKey'],
          properties: {
            kind: { type: 'string', enum: ['ai', 'text'] },
            ...connectionFields,
          },
        },
      },
    },
    async (request, reply) => {
      await ensureAiInitialized();
      const kind = request.body.kind;
      const provider = request.body.provider?.trim() ?? '';
      const apiKey = request.body.apiKey?.trim() ?? '';
      const model = text(request.body.model);
      const baseUrl = text(request.body.baseUrl);
      const tiers = normalizeTiers(request.body.tiers);
      if (!validProvider(kind, provider))
        return reply.code(400).send({ error: 'invalid_provider' });
      if (!apiKey) return reply.code(400).send({ error: 'invalid_key' });
      if (!validateShape(kind, provider, model, baseUrl, tiers)) {
        return reply.code(400).send({ error: 'invalid_provider' });
      }
      const [max] = await sql<{ next: number }[]>`
        select coalesce(max(priority), -1) + 1 as next from ai_connections where kind = ${kind}`;
      const [existing] = await sql`
        select 1 from ai_connections where kind = ${kind} and provider = ${provider} limit 1`;
      const slug = existing ? `${provider}-${randomUUID().slice(0, 8)}` : provider;
      try {
        await sql`
          insert into ai_connections(
            kind, provider, api_key_encrypted, base_url, model, chat_model,
            account_id, region, reasoning, tiers, enabled, priority, chat_priority, slug
          ) values (
            ${kind}, ${provider}, ${encryptSecret(apiKey)}, ${baseUrl}, ${model},
            ${text(request.body.chatModel)}, ${text(request.body.accountId)},
            ${text(request.body.region)}, ${text(request.body.reasoning)},
            ${tiers ? sql.json(tiers) : null},
            ${request.body.enabled ?? true}, ${request.body.priority ?? max?.next ?? 0},
            ${request.body.chatPriority ?? null}, ${slug}
          )`;
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          return reply.code(409).send({ error: 'already_exists' });
        }
        throw error;
      }
      await refreshAiConfig();
      return aiAdminConfigView();
    },
  );

  app.patch<{ Params: { id: string }; Body: ConnectionBody }>(
    '/api/admin/ai/connections/:id',
    {
      schema: {
        params: { type: 'object', required: ['id'], properties: { id: uuid } },
        body: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...connectionFields,
            kind: { type: 'string', enum: ['ai', 'text'] },
            clearKey: { type: 'boolean' },
          },
        },
      },
    },
    async (request, reply) => {
      const [row] = await sql<AiConnectionRow[]>`
        select id, kind, provider, api_key_encrypted, base_url, model, chat_model,
          account_id, region, reasoning, tiers, enabled, priority, chat_priority, slug, updated_at
        from ai_connections where id = ${request.params.id}`;
      if (!row) return reply.code(404).send({ error: 'not_found' });

      const body = request.body;
      if (body.kind && body.kind !== row.kind) {
        return reply.code(400).send({ error: 'kind_locked' });
      }
      if (body.provider && body.provider.trim() !== row.provider) {
        return reply.code(400).send({ error: 'provider_locked' });
      }
      const model = body.model === undefined ? row.model : text(body.model);
      const baseUrl = body.baseUrl === undefined ? row.base_url : text(body.baseUrl);
      const nextTiers = (
        body.tiers === undefined ? row.tiers : normalizeTiers(body.tiers)
      ) as Record<string, string[]> | null;
      if (!validateShape(row.kind, row.provider, model, baseUrl, nextTiers)) {
        return reply.code(400).send({ error: 'invalid_provider' });
      }
      let encryptedKey = row.api_key_encrypted;
      if (body.clearKey) encryptedKey = null;
      else if (body.apiKey?.trim()) encryptedKey = encryptSecret(body.apiKey.trim());

      await sql`
        update ai_connections set
          api_key_encrypted = ${encryptedKey},
          base_url = ${baseUrl},
          model = ${model},
          chat_model = ${body.chatModel === undefined ? row.chat_model : text(body.chatModel)},
          account_id = ${body.accountId === undefined ? row.account_id : text(body.accountId)},
          region = ${body.region === undefined ? row.region : text(body.region)},
          reasoning = ${
            body.reasoning === undefined ? row.reasoning : text(body.reasoning)
          },
          tiers = ${nextTiers ? sql.json(nextTiers) : null},
          enabled = ${body.enabled ?? row.enabled},
          priority = ${body.priority ?? row.priority},
          chat_priority = ${
            body.chatPriority === undefined ? row.chat_priority : body.chatPriority
          },
          updated_at = now()
        where id = ${row.id}`;
      await refreshAiConfig();
      return aiAdminConfigView();
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/admin/ai/connections/:id',
    { schema: { params: { type: 'object', required: ['id'], properties: { id: uuid } } } },
    async (request, reply) => {
      await sql`delete from ai_connections where id = ${request.params.id}`;
      await refreshAiConfig();
      return reply.send({ ok: true });
    },
  );
}
