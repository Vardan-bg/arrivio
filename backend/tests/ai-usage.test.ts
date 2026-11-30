import { afterEach, expect, it, vi } from 'vitest';

import { probeConnection } from '../src/lib/ai-usage';
import type { AiConnectionRow } from '../src/lib/ai-config-db';

afterEach(() => vi.unstubAllGlobals());

const row: AiConnectionRow = {
  id: '00000000-0000-4000-8000-000000000001',
  kind: 'ai',
  provider: 'opencode',
  slug: 'opencode',
  api_key_encrypted: null,
  base_url: 'https://opencode.ai/inference/go/openai/v1',
  model: 'deepseek-v4.1-flash',
  chat_model: null,
  account_id: null,
  region: null,
  reasoning: null,
  tiers: null,
  enabled: true,
  priority: -1,
  chat_priority: null,
  updated_at: new Date().toISOString(),
};

it('probes OpenCode Go usage with its required session and client headers', async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [{ id: 'deepseek-v4.1-flash', context_length: 200000 }] }), {
        status: 200,
      }),
    )
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({ data: { monthly: { limit: 1000, used: 25, remaining: 975 } } }),
        { status: 200 },
      ),
    );
  vi.stubGlobal('fetch', fetchMock);

  const probe = await probeConnection(row, 'oc_sk_test');

  expect(probe.ok).toBe(true);
  expect(probe.model).toMatchObject({ id: 'deepseek-v4.1-flash', context: 200000 });
  expect(probe.usage).toMatchObject({ monthly: { limit: 1000, used: 25, remaining: 975 } });
  expect(String(fetchMock.mock.calls[0][0])).toBe(
    'https://opencode.ai/inference/go/v1/models',
  );
  expect(String(fetchMock.mock.calls[1][0])).toBe(
    'https://opencode.ai/inference/go/v1/usage',
  );
  for (const call of fetchMock.mock.calls) {
    const headers = (call[1] as RequestInit).headers as Record<string, string>;
    expect(headers['user-agent']).toBe('attnd.io/1.0');
    expect(headers['x-opencode-session']).toBeTruthy();
    expect(headers.authorization).toBe('Bearer oc_sk_test');
  }
});
