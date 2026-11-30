import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { auth, cleanupFixture, closeApp, createUser, fixtureToken, getApp } from './helpers';
import { sql } from '../src/db';
import { decryptSecret } from '../src/lib/attendance-secrets';
import { refreshAiConfig, initializeAiConnections } from '../src/lib/ai-config-db';
import { envSnapshot, type AiRuntimeConfig } from '../src/lib/ai-runtime';
import { resolveAiProviders } from '../src/lib/ai';
import { resolveTextTranslators } from '../src/lib/textTranslate';

type Snapshot = {
  rows: Record<string, unknown>[];
  initializedAt: string | null;
};

async function resetManagedConfig() {
  await sql`delete from ai_connections`;
  await sql`update ai_config set initialized_at = null, updated_at = now() where id = true`;
  await refreshAiConfig();
}

async function restore(snapshot: Snapshot) {
  await sql`delete from ai_connections`;
  for (const row of snapshot.rows) {
    await sql`
      insert into ai_connections(
        id, kind, provider, slug, api_key_encrypted, base_url, model, chat_model,
        account_id, region, tiers, enabled, priority, chat_priority, created_at, updated_at
      ) values (
        ${row.id as string}, ${row.kind as string}, ${row.provider as string},
        ${row.slug as string},
        ${(row.api_key_encrypted as string | null) ?? null},
        ${(row.base_url as string | null) ?? null}, ${(row.model as string | null) ?? null},
        ${(row.chat_model as string | null) ?? null},
        ${(row.account_id as string | null) ?? null}, ${(row.region as string | null) ?? null},
        ${row.tiers ? sql.json(row.tiers as never) : null},
        ${row.enabled as boolean}, ${row.priority as number},
        ${(row.chat_priority as number | null) ?? null},
        ${row.created_at as string}, ${row.updated_at as string}
      )`;
  }
  await sql`update ai_config set initialized_at = ${snapshot.initializedAt}, updated_at = now() where id = true`;
  await refreshAiConfig();
}

describe('admin AI credentials', () => {
  let snapshot: Snapshot;
  let adminToken = '';
  let adminId = '';
  let plainToken = '';
  let plainId = '';
  let aiId = '';

  beforeAll(async () => {
    await getApp();
    snapshot = {
      rows: await sql`select * from ai_connections`,
      initializedAt:
        (
          await sql<{ initialized_at: string | null }[]>`
          select initialized_at from ai_config where id = true`
        )[0]?.initialized_at ?? null,
    };
    await resetManagedConfig();

    const admin = await createUser(`ai-admin-${Date.now()}@attndio.test`);
    adminId = admin.id;
    await sql`update profiles set is_admin = true where id = ${admin.id}`;
    adminToken = fixtureToken(admin.email);
    const plain = await createUser(`ai-plain-${Date.now()}@attndio.test`);
    plainId = plain.id;
    plainToken = fixtureToken(plain.email);
  });

  afterAll(async () => {
    await restore(snapshot);
    await cleanupFixture({ userIds: [adminId, plainId], orgIds: [], queueIds: [] });
    await closeApp();
  });

  it('refuses non-admin accounts', async () => {
    const app = await getApp();
    for (const request of [
      { method: 'GET' as const, url: '/api/admin/ai/config' },
      {
        method: 'POST' as const,
        url: '/api/admin/ai/connections',
        payload: { kind: 'ai', provider: 'groq', apiKey: 'x', model: 'm' },
      },
    ]) {
      const res = await app.inject({ ...request, headers: auth(plainToken) });
      expect(res.statusCode).toBe(403);
    }
  });

  it('imports the env values on the first admin read and exposes them as editable rows', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'GET',
      url: '/api/admin/ai/config',
      headers: auth(adminToken),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      initialized: boolean;
      source: string;
      connections: { editable: boolean; apiKeySet: boolean }[];
    };
    expect(body.initialized).toBe(true);
    expect(body.source).toBe('db');
    expect(body.connections.every((row) => row.editable === true)).toBe(true);
    expect(body.connections.every((row) => row.apiKeySet === true)).toBe(true);
    const [meta] = await sql<{ initialized_at: string | null }[]>`
      select initialized_at from ai_config where id = true`;
    expect(meta.initialized_at).not.toBeNull();
    // Start the rest of the suite from a deterministic empty list.
    await resetManagedConfig();
    await initializeAiConnections('empty');
  });

  it('manages AI connections without exposing keys', async () => {
    const app = await getApp();
    expect(resolveAiProviders('translate')).toEqual([]);

    const created = await app.inject({
      method: 'POST',
      url: '/api/admin/ai/connections',
      headers: auth(adminToken),
      payload: {
        kind: 'ai',
        provider: 'groq',
        apiKey: 'secret-groq-key',
        model: 'openai/gpt-oss-20b',
        priority: 0,
      },
    });
    expect(created.statusCode).toBe(200);
    const body = created.json() as {
      connections: { id: string; provider: string; apiKeySet: boolean; apiKey: string | null }[];
    };
    const groq = body.connections.find((row) => row.provider === 'groq');
    expect(groq?.apiKeySet).toBe(true);
    expect(groq?.apiKey).toBe('secret-groq-key');
    aiId = groq!.id;

    const [stored] = await sql<{ api_key_encrypted: string | null }[]>`
      select api_key_encrypted from ai_connections where id = ${aiId}`;
    expect(stored.api_key_encrypted).not.toBe('secret-groq-key');
    expect(decryptSecret(stored.api_key_encrypted)).toBe('secret-groq-key');

    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ data: [{ id: 'openai/gpt-oss-20b', context_length: 131072 }] }), {
          status: 200,
          headers: {
            'x-ratelimit-remaining-requests': '42',
            'x-ratelimit-remaining-tokens': '17000',
          },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const probed = await app.inject({
      method: 'POST',
      url: `/api/admin/ai/connections/${aiId}/probe`,
      headers: auth(adminToken),
    });
    vi.unstubAllGlobals();
    expect(probed.statusCode).toBe(200);
    expect(probed.json()).toMatchObject({
      ok: true,
      models: [{ id: 'openai/gpt-oss-20b', context: 131072 }],
      model: { id: 'openai/gpt-oss-20b' },
      rateLimits: {
        'x-ratelimit-remaining-requests': '42',
        'x-ratelimit-remaining-tokens': '17000',
      },
    });

    const chain = resolveAiProviders('translate');
    expect(chain.map((provider) => `${provider.id}:${provider.apiKey}`)).toEqual([
      'groq:secret-groq-key',
    ]);

    const second = await app.inject({
      method: 'POST',
      url: '/api/admin/ai/connections',
      headers: auth(adminToken),
      payload: {
        kind: 'ai',
        provider: 'gemini',
        apiKey: 'secret-gemini',
        model: 'flash',
        priority: 1,
      },
    });
    expect(second.statusCode).toBe(200);
    expect(resolveAiProviders('translate').map((provider) => provider.id)).toEqual([
      'groq',
      'gemini',
    ]);

    const negative = await app.inject({
      method: 'POST',
      url: '/api/admin/ai/connections',
      headers: auth(adminToken),
      payload: {
        kind: 'ai',
        provider: 'mistral',
        apiKey: 'secret-mistral',
        model: 'ministral-8b-latest',
        priority: -1,
      },
    });
    expect(negative.statusCode).toBe(200);
    expect(resolveAiProviders('translate').map((provider) => provider.id)).toEqual([
      'mistral',
      'groq',
      'gemini',
    ]);
    const mistralId = (
      negative.json() as { connections: { id: string; provider: string }[] }
    ).connections.find((row) => row.provider === 'mistral')!.id;
    await app.inject({
      method: 'DELETE',
      url: `/api/admin/ai/connections/${mistralId}`,
      headers: auth(adminToken),
    });

    const opencode = await app.inject({
      method: 'POST',
      url: '/api/admin/ai/connections',
      headers: auth(adminToken),
      payload: {
        kind: 'ai',
        provider: 'opencode',
        apiKey: 'oc_sk_test',
        model: 'hy4-flash',
        reasoning: 'none',
        priority: -2,
      },
    });
    expect(opencode.statusCode).toBe(200);
    const opencodeId = (
      opencode.json() as { connections: { id: string; provider: string; reasoning: string }[] }
    ).connections.find((row) => row.provider === 'opencode')!.id;
    expect(resolveAiProviders('translate')[0].options).toEqual({ reasoning_effort: 'none' });

    const secondOpencode = await app.inject({
      method: 'POST',
      url: '/api/admin/ai/connections',
      headers: auth(adminToken),
      payload: {
        kind: 'ai',
        provider: 'opencode',
        apiKey: 'oc_sk_test',
        model: 'deepseek-v4.1-flash',
        priority: -3,
      },
    });
    expect(secondOpencode.statusCode).toBe(200);
    const secondOpencodeId = (
      secondOpencode.json() as { connections: { id: string; provider: string; model: string }[] }
    ).connections.find((row) => row.model === 'deepseek-v4.1-flash')!.id;
    const opencodeChain = resolveAiProviders('translate').filter((provider) =>
      provider.baseUrl.includes('opencode.ai'),
    );
    expect(opencodeChain.map((provider) => provider.model)).toEqual([
      'deepseek-v4.1-flash',
      'hy4-flash',
    ]);
    expect(opencodeChain.map((provider) => provider.id)).toHaveLength(2);
    expect(new Set(opencodeChain.map((provider) => provider.id)).size).toBe(2);

    for (const id of [opencodeId, secondOpencodeId]) {
      await app.inject({
        method: 'DELETE',
        url: `/api/admin/ai/connections/${id}`,
        headers: auth(adminToken),
      });
    }

    const disabled = await app.inject({
      method: 'PATCH',
      url: `/api/admin/ai/connections/${aiId}`,
      headers: auth(adminToken),
      payload: { enabled: false },
    });
    expect(disabled.statusCode).toBe(200);
    expect(resolveAiProviders('translate').map((provider) => provider.id)).toEqual(['gemini']);

    const rekeyed = await app.inject({
      method: 'PATCH',
      url: `/api/admin/ai/connections/${aiId}`,
      headers: auth(adminToken),
      payload: { enabled: true, apiKey: 'rotated-groq-key' },
    });
    expect(rekeyed.statusCode).toBe(200);
    expect(resolveAiProviders('translate')[0].apiKey).toBe('rotated-groq-key');

    const blankKey = await app.inject({
      method: 'PATCH',
      url: `/api/admin/ai/connections/${aiId}`,
      headers: auth(adminToken),
      payload: { apiKey: '' },
    });
    expect(blankKey.statusCode).toBe(200);
    expect(resolveAiProviders('translate')[0].apiKey).toBe('rotated-groq-key');

    const cleared = await app.inject({
      method: 'PATCH',
      url: `/api/admin/ai/connections/${aiId}`,
      headers: auth(adminToken),
      payload: { clearKey: true },
    });
    expect(cleared.statusCode).toBe(200);
    expect(resolveAiProviders('translate').map((provider) => provider.id)).toEqual(['gemini']);
  });

  it('manages dedicated translators in priority order', async () => {
    const app = await getApp();
    const google = await app.inject({
      method: 'POST',
      url: '/api/admin/ai/connections',
      headers: auth(adminToken),
      payload: { kind: 'text', provider: 'google', apiKey: 'google-key', priority: 0 },
    });
    expect(google.statusCode).toBe(200);
    const azure = await app.inject({
      method: 'POST',
      url: '/api/admin/ai/connections',
      headers: auth(adminToken),
      payload: {
        kind: 'text',
        provider: 'azure',
        apiKey: 'azure-key',
        region: 'westeurope',
        priority: 1,
      },
    });
    expect(azure.statusCode).toBe(200);
    expect(resolveTextTranslators().map((translator) => translator.id)).toEqual([
      'google',
      'azure',
    ]);

    const azureId = (
      azure.json() as { connections: { id: string; provider: string }[] }
    ).connections.find((row) => row.provider === 'azure')!.id;
    const reordered = await app.inject({
      method: 'PATCH',
      url: `/api/admin/ai/connections/${azureId}`,
      headers: auth(adminToken),
      payload: { priority: 0 },
    });
    expect(reordered.statusCode).toBe(200);
    const ids = resolveTextTranslators().map((translator) => translator.id);
    expect(ids[0]).toBe('azure');
    expect(ids).toContain('google');
  });

  it('copies the env snapshot once when imported', async () => {
    await resetManagedConfig();
    const env: AiRuntimeConfig = {
      ...envSnapshot(),
      source: 'env',
      ai: {
        providerOrder: ['groq'],
        chatProviderOrder: ['groq'],
        providers: {
          groq: {
            apiKey: 'imported-key',
            model: 'openai/gpt-oss-20b',
            chatModel: '',
            baseUrl: '',
          },
        },
        custom: { apiKey: '', baseUrl: '', model: '' },
      },
      text: {
        order: ['google'],
        googleApiKey: 'imported-google',
        azureKey: '',
        azureRegion: '',
      },
    };
    await initializeAiConnections('env', env);
    const [row] = await sql<{ api_key_encrypted: string | null }[]>`
      select api_key_encrypted from ai_connections where kind = 'ai' and provider = 'groq'`;
    expect(decryptSecret(row.api_key_encrypted)).toBe('imported-key');
    expect(resolveAiProviders('translate')[0].apiKey).toBe('imported-key');
    expect(resolveTextTranslators().map((translator) => translator.id)).toEqual(['google']);
  });

  it('deletes managed connections', async () => {
    const app = await getApp();
    const [groq] = await sql<{ id: string }[]>`
      select id from ai_connections where kind = 'ai' and provider = 'groq'`;
    const res = await app.inject({
      method: 'DELETE',
      url: `/api/admin/ai/connections/${groq.id}`,
      headers: auth(adminToken),
    });
    expect(res.statusCode).toBe(200);
    expect(resolveAiProviders('translate')).toEqual([]);
  });
});
