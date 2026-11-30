import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  aiChat,
  clearAiProviderCooldowns,
  chatWithProvider,
  parseAiJson,
  providerChainForGroup,
  type AiConfigShape,
  type AiProvider,
} from '../src/lib/ai';
import {
  chunkLocaleLeaves,
  flattenLocale,
  localeChunkEntries,
  pathKey,
  readEnglishLocale,
  rehydrateLocale,
  scriptIssue,
} from '../src/lib/translate';

vi.mock('../src/config', () => ({
  config: {
    ai: {
      timeoutMs: 1000,
      providerOrder: ['gemini', 'groq'],
      chatProviderOrder: [],
      providers: {
        gemini: { apiKey: 'g', model: 'g', chatModel: '', baseUrl: 'https://gemini.test' },
        groq: { apiKey: 'g', model: 'g', chatModel: '', baseUrl: 'https://groq.test' },
      },
      custom: { apiKey: '', baseUrl: '', model: '' },
    },
  },
}));

describe('AI provider fallback validates content', () => {
  it('propagates checkpoint errors instead of trying another provider', async () => {
    const fetchMock = vi.fn(async () => chatResponse('{"title":"Hola"}'));
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      aiChat({
        purpose: 'translate.locales',
        input: { entries: { title: 'Hello' }, locale: 'es', languageName: 'Spanish' },
        validate: () => {
          throw new Error('checkpoint unavailable');
        },
        shouldFallback: () => false,
      }),
    ).rejects.toThrow('checkpoint unavailable');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('does not resend accepted strings to the next provider', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(chatResponse('{"good":"Hola"}'))
      .mockResolvedValueOnce(chatResponse('{"bad":"Mundo"}'));
    vi.stubGlobal('fetch', fetchMock);
    const remaining: Record<string, string> = { good: 'Hello', bad: 'World' };
    const attempts = vi.fn(async (_provider: { id: string; model: string }) => {});
    await aiChat({
      purpose: 'translate.locales',
      input: {},
      onProviderStart: attempts,
      inputForAttempt: () => ({ entries: { ...remaining }, locale: 'es', languageName: 'Spanish' }),
      validate: (result) => {
        const json = result.json as Record<string, string>;
        for (const key of Object.keys(remaining)) if (json[key]) delete remaining[key];
        if (Object.keys(remaining).length) throw new Error('missing strings');
      },
    });
    const second = JSON.parse(
      (fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body as string,
    );
    expect(second.messages[1].content).toContain('"bad":"World"');
    expect(second.messages[1].content).not.toContain('"good"');
    expect(second.max_tokens).toBe(900);
    expect(attempts.mock.calls.map(([provider]) => provider.id)).toEqual(['gemini', 'groq']);
    expect(Object.keys(attempts.mock.calls[0][0]).sort()).toEqual(['id', 'model']);
  });
  it('tries the next AI provider after a parseable but incomplete translation', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(chatResponse('{"wrong":"Hola"}'))
      .mockResolvedValueOnce(chatResponse('{"title":"Hola"}'));
    vi.stubGlobal('fetch', fetchMock);
    const validate = vi.fn((result) => {
      if (!result.json.title) throw new Error('missing title');
    });
    const result = await aiChat({
      purpose: 'translate.locales',
      input: { entries: { title: 'Hello' }, locale: 'es', languageName: 'Spanish' },
      validate,
    });
    expect(result.provider).toBe('groq');
    expect(validate).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it.each(['malformed', 'timeout'])(
    'falls back after %s without accepting damaged output',
    async (failure) => {
      const fetchMock = vi.fn();
      if (failure === 'timeout')
        fetchMock.mockRejectedValueOnce(new Error('operation aborted due to timeout'));
      else fetchMock.mockResolvedValueOnce(chatResponse('{"title":}'));
      fetchMock.mockResolvedValueOnce(chatResponse('{"title":"Hola"}'));
      vi.stubGlobal('fetch', fetchMock);
      const result = await aiChat({
        purpose: 'translate.locales',
        input: { entries: { title: 'Hello' }, locale: 'es', languageName: 'Spanish' },
      });
      expect(result.provider).toBe('groq');
    },
  );
});

const provider: AiProvider = {
  id: 'test',
  label: 'Test',
  baseUrl: 'https://ai.test/v1',
  apiKey: 'test-key',
  model: 'test-model',
};

function chatResponse(content: string, status = 200) {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content } }],
      usage: { total_tokens: 5 },
    }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

afterEach(() => {
  clearAiProviderCooldowns();
  vi.unstubAllGlobals();
});

describe('parseAiJson', () => {
  it('parses plain JSON', () => {
    expect(parseAiJson('{"a":1}')).toEqual({ a: 1 });
  });

  it('parses fenced JSON', () => {
    expect(parseAiJson('```json\n{"a":"b"}\n```')).toEqual({ a: 'b' });
  });

  it('parses JSON embedded in prose', () => {
    expect(parseAiJson('Here you go: {"a":2} enjoy')).toEqual({ a: 2 });
  });

  it('rejects input without JSON', () => {
    expect(() => parseAiJson('no json here')).toThrow();
  });
});

describe('chatWithProvider', () => {
  it('rejects output-limit truncation even if the returned prefix is valid JSON', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ choices: [{ message: { content: '{}' }, finish_reason: 'length' }] }),
          ),
      ),
    );
    await expect(
      chatWithProvider(provider, { messages: [], json: true, timeoutMs: 1000 }),
    ).rejects.toThrow('response truncated by output limit');
  });
  it('sends an OpenAI-compatible request and parses the reply', async () => {
    const fetchMock = vi.fn(async () => chatResponse('{"a":1}'));
    vi.stubGlobal('fetch', fetchMock);

    const out = await chatWithProvider(provider, {
      messages: [{ role: 'system', content: 'sys' }],
      json: true,
      timeoutMs: 1000,
    });

    expect(out.json).toEqual({ a: 1 });
    expect(out.provider).toBe('test');
    expect(out.model).toBe('test-model');
    expect(out.usage).toEqual({ total_tokens: 5 });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://ai.test/v1/chat/completions');
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(body.model).toBe('test-model');
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.messages).toEqual([{ role: 'system', content: 'sys' }]);
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer test-key');
  });

  it('omits the JSON response format when the purpose is not JSON', async () => {
    const fetchMock = vi.fn(async () => chatResponse('plain text'));
    vi.stubGlobal('fetch', fetchMock);
    const out = await chatWithProvider(provider, {
      messages: [{ role: 'user', content: 'hi' }],
      json: false,
      timeoutMs: 1000,
    });
    expect(out.json).toBe('plain text');
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string)).not.toHaveProperty('response_format');
  });

  it('throws with the provider and status on failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('rate limited', { status: 429 })),
    );
    await expect(
      chatWithProvider(provider, { messages: [], json: false, timeoutMs: 1000 }),
    ).rejects.toThrow(/test: HTTP 429/);
  });

  it('throws when the reply carries no content', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ choices: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
      ),
    );
    await expect(
      chatWithProvider(provider, { messages: [], json: false, timeoutMs: 1000 }),
    ).rejects.toThrow(/empty response/);
  });

  it('prefixes invalid-JSON failures with the provider', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => chatResponse('not json at all')),
    );
    await expect(
      chatWithProvider(provider, { messages: [], json: true, timeoutMs: 1000 }),
    ).rejects.toThrow(/^test: ai response was not valid JSON$/);
  });

  it('includes temperature when the purpose sets one', async () => {
    const fetchMock = vi.fn(async () => chatResponse('{"a":1}'));
    vi.stubGlobal('fetch', fetchMock);
    await chatWithProvider(provider, { messages: [], json: true, timeoutMs: 1000, temperature: 0 });
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string).temperature).toBe(0);
  });

  it('sends provider routing headers and a stable client identity', async () => {
    const fetchMock = vi.fn(async () => chatResponse('{"a":1}'));
    vi.stubGlobal('fetch', fetchMock);
    await chatWithProvider(
      {
        ...provider,
        headers: { 'x-opencode-session': 'session-1', 'user-agent': 'attnd.io/1.0' },
      },
      { messages: [], json: true, timeoutMs: 1000 },
    );
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer test-key');
    expect(headers['user-agent']).toBe('attnd.io/1.0');
    expect(headers['x-opencode-session']).toBe('session-1');
  });

  it('merges per-provider options into the request body', async () => {
    const fetchMock = vi.fn(async () => chatResponse('{"a":1}'));
    vi.stubGlobal('fetch', fetchMock);
    await chatWithProvider(
      { ...provider, options: { reasoning_effort: 'none', max_tokens: 8192 } },
      { messages: [], json: true, timeoutMs: 1000 },
    );
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(body.reasoning_effort).toBe('none');
    expect(body.max_tokens).toBe(8192);
  });
});

describe('providerChainForGroup', () => {
  const groupConfig: AiConfigShape = {
    providerOrder: ['groq', 'gemini'],
    chatProviderOrder: [],
    providers: {
      groq: { apiKey: 'k1', model: 'fast', chatModel: '', baseUrl: '' },
      gemini: { apiKey: 'k2', model: 'flash', chatModel: 'pro', baseUrl: '' },
    },
    custom: { apiKey: '', baseUrl: '', model: '' },
  };

  it('uses the translation order and models by default', () => {
    expect(
      providerChainForGroup(groupConfig, 'translate').map((p) => `${p.id}:${p.model}`),
    ).toEqual(['groq:fast', 'gemini:flash']);
  });

  it('defaults to the fastest-first chain when AI_PROVIDER_ORDER is empty', () => {
    const fastestFirst: AiConfigShape = {
      providerOrder: [],
      chatProviderOrder: [],
      providers: {
        groq: { apiKey: 'k', model: 'openai/gpt-oss-20b', chatModel: '', baseUrl: '' },
        gemini: { apiKey: 'k', model: 'gemini-3.1-flash-lite', chatModel: '', baseUrl: '' },
        openrouter: { apiKey: 'k', model: 'free:free', chatModel: '', baseUrl: '' },
        cloudflare: {
          apiKey: 'k',
          model: 'llama',
          chatModel: '',
          baseUrl: '',
          accountId: 'acct',
        },
        zai: { apiKey: 'k', model: 'glm', chatModel: '', baseUrl: '' },
      },
      custom: { apiKey: '', baseUrl: '', model: '' },
    };
    expect(
      providerChainForGroup(fastestFirst, 'translate').map((p) => `${p.id}:${p.model}`),
    ).toEqual([
      'groq:openai/gpt-oss-20b',
      'gemini:gemini-3.1-flash-lite',
      'openrouter:free:free',
      'cloudflare:llama',
      'zai:glm',
    ]);
  });

  it('falls back to the shared order but swaps chat models', () => {
    expect(providerChainForGroup(groupConfig, 'chat').map((p) => `${p.id}:${p.model}`)).toEqual([
      'groq:fast',
      'gemini:pro',
    ]);
  });

  it('uses the chat order when configured', () => {
    const chatConfig = { ...groupConfig, chatProviderOrder: ['gemini'] };
    expect(providerChainForGroup(chatConfig, 'chat').map((p) => `${p.id}:${p.model}`)).toEqual([
      'gemini:pro',
    ]);
  });

  it('adds the OpenCode Go routing headers', () => {
    const opencode: AiConfigShape = {
      ...groupConfig,
      providerOrder: ['opencode'],
      providers: {
        opencode: {
          apiKey: 'oc_sk_test',
          model: 'deepseek-v4.1-flash',
          chatModel: '',
          baseUrl: '',
        },
      },
    };
    const [provider] = providerChainForGroup(opencode, 'translate');
    expect(provider.headers?.['user-agent']).toBe('attnd.io/1.0');
    expect(provider.headers?.['x-opencode-session']).toBeTruthy();
    expect(provider.baseUrl).toBe('https://opencode.ai/inference/go/openai/v1');
    expect(provider.options).toBeUndefined();
  });

  it('forwards the configured OpenCode Go reasoning effort', () => {
    const opencode: AiConfigShape = {
      ...groupConfig,
      providerOrder: ['opencode'],
      providers: {
        opencode: {
          apiKey: 'oc_sk_test',
          model: 'hy4-flash',
          chatModel: '',
          baseUrl: '',
          reasoning: 'none',
        },
      },
    };
    expect(providerChainForGroup(opencode, 'translate')[0].options).toEqual({
      reasoning_effort: 'none',
    });
    expect(providerChainForGroup(opencode, 'chat')[0].options).toEqual({
      reasoning_effort: 'none',
    });
  });

  it('enforces the OpenRouter free guard on chat models too', () => {
    const orConfig: AiConfigShape = {
      ...groupConfig,
      providerOrder: ['openrouter'],
      providers: {
        openrouter: { apiKey: 'k', model: 'cheap:free', chatModel: 'paid/model', baseUrl: '' },
      },
    };
    expect(providerChainForGroup(orConfig, 'translate')).toHaveLength(1);
    expect(providerChainForGroup(orConfig, 'chat')).toHaveLength(0);
  });

  it('expands OpenRouter tiers non-reasoning → light → heavy', () => {
    const orConfig: AiConfigShape = {
      ...groupConfig,
      providerOrder: ['openrouter'],
      providers: {
        openrouter: {
          apiKey: 'k',
          model: 'ignored:free',
          chatModel: '',
          baseUrl: '',
          tiers: {
            nonReasoning: ['light:free'],
            light: ['mandatory:free'],
            heavy: ['big:free', 'openrouter/free'],
          },
        },
      },
    };
    const chain = providerChainForGroup(orConfig, 'translate');
    expect(chain.map((p) => p.model)).toEqual([
      'light:free',
      'mandatory:free',
      'big:free',
      'openrouter/free',
    ]);
    expect(chain[0].options).toEqual({ reasoning: { enabled: false } });
    expect(chain[1].options).toEqual({ reasoning: { effort: 'low' } });
    expect(chain[2].options).toEqual({ reasoning: { effort: 'low' } });
  });

  it('drops non-free and duplicate OpenRouter tier models', () => {
    const orConfig: AiConfigShape = {
      ...groupConfig,
      providerOrder: ['openrouter'],
      providers: {
        openrouter: {
          apiKey: 'k',
          model: '',
          chatModel: '',
          baseUrl: '',
          tiers: {
            nonReasoning: ['a:free', 'a:free', 'paid/model'],
            light: ['b:free'],
            heavy: [],
          },
        },
      },
    };
    expect(providerChainForGroup(orConfig, 'translate').map((p) => p.model)).toEqual([
      'a:free',
      'b:free',
    ]);
    // Tiers are free-only in every purpose group.
    expect(providerChainForGroup(orConfig, 'chat').map((p) => p.model)).toEqual([
      'a:free',
      'b:free',
    ]);
  });

  it('adds translation thinking-off options per provider/model', () => {
    const qwenConfig: AiConfigShape = {
      ...groupConfig,
      providerOrder: ['groq'],
      providers: { groq: { apiKey: 'k', model: 'qwen/qwen3.8-27b', chatModel: '', baseUrl: '' } },
    };
    expect(providerChainForGroup(qwenConfig, 'translate')[0].options).toEqual({
      reasoning_effort: 'none',
    });

    const gptOssConfig: AiConfigShape = {
      ...groupConfig,
      providerOrder: ['groq'],
      providers: { groq: { apiKey: 'k', model: 'openai/gpt-oss-20b', chatModel: '', baseUrl: '' } },
    };
    expect(providerChainForGroup(gptOssConfig, 'translate')[0].options).toEqual({
      reasoning_effort: 'low',
    });

    // Chat keeps model defaults (reasoning may be wanted there).
    expect(providerChainForGroup(qwenConfig, 'chat')[0].options).toBeUndefined();
  });
});

describe('locale flatten/chunk/rehydrate', () => {
  it('flattens nested locale objects to string leaves in document order', () => {
    const source = { a: 'one', b: { c: 'two', d: { e: 'three' } }, num: 5, empty: null };
    expect(flattenLocale(source)).toEqual([
      { path: ['a'], value: 'one' },
      { path: ['b', 'c'], value: 'two' },
      { path: ['b', 'd', 'e'], value: 'three' },
    ]);
  });

  it('chunks leaves in order without losing any', () => {
    const leaves = Array.from({ length: 30 }, (_, i) => ({
      path: [`key${i}`],
      value: 'x'.repeat(500),
    }));
    const chunks = chunkLocaleLeaves(leaves, 2000);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.flat()).toEqual(leaves);
  });

  it('never emits an empty trailing chunk for one oversized value', () => {
    const leaves = [{ path: ['a'], value: 'x'.repeat(5000) }];
    expect(chunkLocaleLeaves(leaves, 2000)).toEqual([leaves]);
  });

  it('rehydrates translated values by path and leaves the source untouched', () => {
    const source = { a: 'one', b: { c: 'two', keep: 3 } };
    const translated = rehydrateLocale(source, new Map([[pathKey(['b', 'c']), 'dos']]));
    expect(translated).toEqual({ a: 'one', b: { c: 'dos', keep: 3 } });
    expect(source.b.c).toBe('two');
  });

  it('keys chunk entries by dot-joined path', () => {
    expect(
      localeChunkEntries([
        { path: ['book', 'title'], value: 'Book' },
        { path: ['days', 'sun'], value: 'Sun' },
      ]),
    ).toEqual({ 'book.title': 'Book', 'days.sun': 'Sun' });
  });

  it('keeps every English locale key dot-free so the path join is unambiguous', () => {
    for (const leaf of flattenLocale(readEnglishLocale())) {
      for (const segment of leaf.path) expect(segment).not.toContain('.');
    }
  });
});

describe('translation script guard', () => {
  it('allows explicit source language-code examples without allowing arbitrary English', () => {
    expect(scriptIssue('رمز، مثلاً hy', 'ar', 'code, e.g. hy')).toBeNull();
    expect(scriptIssue('رمز hy', 'ar', 'Language code')).toContain('untranslated Latin words');
    expect(scriptIssue('رمز frobnicate', 'ar', 'Search indexing is disabled.')).toContain(
      'untranslated Latin words',
    );
  });
  it('accepts technical acronyms and source provider names without accepting untranslated prose', () => {
    expect(scriptIssue('下次 SEO 导出', 'zh-CN', 'the next SEO export')).toBeNull();
    expect(scriptIssue('FAQ देखें', 'hi', 'View FAQ')).toBeNull();
    expect(scriptIssue('Google/Azure 翻译', 'zh-CN', 'Google/Azure translation')).toBeNull();
    expect(scriptIssue('Google/Azure अनुवाद', 'hi', 'Google/Azure translation')).toBeNull();
    expect(scriptIssue('Pro 套餐', 'zh-CN', 'Pro plan')).toBeNull();
    expect(scriptIssue('Premium में अपग्रेड करें', 'hi', 'Upgrade to Premium')).toBeNull();
    expect(
      scriptIssue(
        'attnd.io Business: безлимитные очереди и аналитика',
        'ru',
        'attnd.io Business: unlimited queues and analytics',
      ),
    ).toBeNull();
    expect(
      scriptIssue(
        'attnd.io Personal: напоминания и освободившиеся слоты',
        'ru',
        'attnd.io Personal: reminders and freed slots',
      ),
    ).toBeNull();
    expect(
      scriptIssue(
        'В режиме What-if строка остаётся фактической',
        'ru',
        'In What-if this line stays factual',
      ),
    ).toBeNull();
    expect(scriptIssue('what if', 'ru', 'No named mode here')).toContain(
      'untranslated Latin words',
    );
    expect(scriptIssue('Google अनुवाद', 'hi', 'Translation')).toContain('untranslated Latin words');
    expect(scriptIssue('SEO frobnicate देखें', 'hi', 'View SEO export')).toContain('frobnicate');
  });
  it('accepts Latin source tokens kept verbatim (units, brands, services)', () => {
    // Source-passthrough: a Latin word that occurs in the English source is a
    // brand/unit/service name the translation may keep. Real prod failures
    // (zh-CN 2026-11-10, attempts 21-23 across every provider): providers
    // correctly keep these tokens and the old guard failed the whole locale.
    expect(scriptIssue('最近 GitHub 操作', 'zh-CN', 'Recent GitHub Actions')).toBeNull();
    expect(
      scriptIssue('负载均值 / vCPU 数量', 'zh-CN', 'load average / vCPU count'),
    ).toBeNull();
    expect(scriptIssue('最大桶容量 / 10 GB-月', 'zh-CN', 'Largest bucket / 10 GB-month')).toBeNull();
    expect(scriptIssue('Servitro · 预配 VPS', 'zh-CN', 'Servitro · provisioned VPS')).toBeNull();
    expect(scriptIssue('Healthchecks.io · 检查', 'zh-CN', 'Healthchecks.io · checks')).toBeNull();
    expect(scriptIssue('Хранилище Supabase', 'ru', 'Supabase storage')).toBeNull();
    expect(scriptIssue('OpenStreetMap (Nominatim)', 'ar', 'OpenStreetMap (Nominatim)')).toBeNull();
    expect(scriptIssue('iOS / Android', 'ko', 'iOS / Android')).toBeNull();
    // Restic (backup tool): a plain Capitalized product name the allowlist
    // must know — the brand passthrough only covers camelCase/ALL-CAPS.
    expect(scriptIssue('Розмір репозиторію Restic', 'uk', 'Restic repository size')).toBeNull();
  });
  it('flags a wrong-language candidate: Latin-script prose is never Thai', () => {
    // Prod case (th job, 2026-11): a provider answered in Hiligaynon — the
    // guard correctly rejected it even though every word is a valid word in
    // *some* language.
    expect(
      scriptIssue(
        'Ang pagtipig amo ang pinakadaku nga kadakuon sang balde',
        'th',
        'Storage is the largest observed bucket size',
      ),
    ).toContain('untranslated Latin words');
  });
  it('still flags English prose that is absent from the source', () => {
    // Source-passthrough must not become an echo loophole for novel leaks.
    expect(scriptIssue('翻译 frobnicate 文本', 'zh-CN', 'Translate the source text')).toContain(
      'frobnicate',
    );
    expect(scriptIssue('Սա test է', 'hy', 'This is fine')).toContain('test');
  });
  it('accepts native script, Latin brand tokens and placeholders', () => {
    expect(scriptIssue('लोड हो रहा है…', 'hi')).toBeNull();
    expect(scriptIssue('attnd.io में आपका स्वागत है', 'hi')).toBeNull();
    expect(scriptIssue('{{count}} प्रतीक्षा कर रहे हैं', 'hi')).toBeNull();
  });

  it('flags mixed scripts and untranslated English words', () => {
    expect(scriptIssue('पूर्валोकन', 'hi')).toContain('unexpected script');
    expect(scriptIssue('लोड हो रहा है loading', 'hi')).toContain('untranslated Latin words');
  });

  it('accepts email as a technical token in non-Latin locales', () => {
    // Probed live (2026-10-18): providers translate `auth.email` keeping the
    // Latin word "email" ("Ваш email…"), which is the standard Russian UI
    // term — the guard must not fail the locale over it.
    expect(scriptIssue('Ваш email подтверждён', 'ru')).toBeNull();
    expect(scriptIssue('لطفاً email خود را وارد کنید', 'fa')).toBeNull();
  });

  it('accepts a distance unit kept as km', () => {
    expect(scriptIssue('{{distance}} km', 'ru', '{{distance}} km')).toBeNull();
    expect(scriptIssue('{{distance}} км', 'ru', '{{distance}} km')).toBeNull();
  });

  it('is a no-op for Latin-script and unknown locales', () => {
    expect(scriptIssue('Loading…', 'fr')).toBeNull();
    expect(scriptIssue('anything goes', 'zz')).toBeNull();
  });
});

it('skips a rate-limited provider across subsequent requests until Retry-After expires', async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(new Response('{}', { status: 429, headers: { 'Retry-After': '600' } }))
    .mockImplementation(async () => chatResponse('{"title":"Hola"}'));
  vi.stubGlobal('fetch', fetchMock);
  const request = {
    purpose: 'translate.locales',
    input: { entries: { title: 'Hello' }, locale: 'es', languageName: 'Spanish' },
  };
  await aiChat(request);
  await aiChat(request);
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(String(fetchMock.mock.calls[2][0])).toContain('groq.test');
});
