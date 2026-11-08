import { afterEach, describe, expect, it, vi } from 'vitest';

// Mutable stand-in for config.textTranslate so the chain can be driven per test.
const textTranslateConfig = vi.hoisted(() => ({
  googleApiKey: '',
  azureKey: '',
  azureRegion: '',
}));
vi.mock('../src/config', () => ({ config: { textTranslate: textTranslateConfig } }));

import {
  createAzureTranslator,
  clearTextTranslationCooldowns,
  createGoogleTranslator,
  translateTexts,
} from '../src/lib/textTranslate';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  clearTextTranslationCooldowns();
  vi.unstubAllGlobals();
});

describe('google translate api', () => {
  const google = createGoogleTranslator('TEST-KEY');

  it('sends one request, decodes HTML entities and preserves empty strings', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ data: { translations: [{ translatedText: '&quot;Hi&quot; &amp; bye' }] } }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const out = await google.translate(['', 'Hello'], 'en', 'es');
    expect(out).toEqual(['', '"Hi" & bye']);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('translation.googleapis.com');
    expect(url).toContain('key=TEST-KEY');
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(body).toMatchObject({ q: ['Hello'], source: 'en', target: 'es', format: 'text' });
  });

  it('batches large inputs by item count and keeps the order', async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string) as { q: string[] };
      return jsonResponse({
        data: { translations: body.q.map((text) => ({ translatedText: `x:${text}` })) },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const texts = Array.from({ length: 205 }, (_, i) => `s${i}`);
    const out = await google.translate(texts, 'en', 'fr');
    expect(out[0]).toBe('x:s0');
    expect(out[204]).toBe('x:s204');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const sizes = fetchMock.mock.calls.map(
      ([, init]) => (JSON.parse((init as RequestInit).body as string) as { q: string[] }).q.length,
    );
    expect(sizes).toEqual([100, 100, 5]);
  });

  it('prefixes API failures with the provider', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('quota exceeded', { status: 403 })),
    );
    await expect(google.translate(['Hi'], 'en', 'es')).rejects.toThrow(/^google: HTTP 403/);
  });

  it('masks placeholders before the request and restores them verbatim', async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string) as { q: string[] };
      expect(body.q).toEqual(['Step {{x0}}', '{{x0}} waiting']);
      return jsonResponse({
        data: {
          translations: body.q.map((text) => ({ translatedText: text.replace('Step', 'Paso') })),
        },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const out = await google.translate(['Step {{number}}', '{{count}} waiting'], 'en', 'es');
    expect(out).toEqual(['Paso {{number}}', '{{count}} waiting']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps the mask opaque: a provider that renders it as a bare number fails the batch', async () => {
    // Probed live (2026-10-18): Google NMT naturalizes a bare `{{0}}` into the
    // numeral `0` inside a translated sentence (`{{0}} draft(s) saved…` →
    // `Сохранено 0 черновиков…`), silently dropping the braces. The letter
    // prefix keeps the token opaque; a provider that still strips it must fail
    // the batch so the chain falls through instead of shipping broken text.
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string) as { q: string[] };
      if (!body.q[0].includes('<span'))
        expect(body.q).toEqual(['{{x0}} draft(s) saved. Publish to make them live.']);
      return jsonResponse({
        data: {
          translations: body.q.map((text) => ({
            translatedText: text
              .replace(/\{\{x\d+\}\}/g, '0')
              .replace(/<span\b[^>]*>[\s\S]*?<\/span>/g, '0'),
          })),
        },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      google.translate(['{{count}} draft(s) saved. Publish to make them live.'], 'en', 'ru'),
    ).rejects.toThrow('google: placeholder lost in translation: {{count}}');
  });

  it('restores a mask whose digits arrived in another script', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({ data: { translations: [{ translatedText: 'चरण {{x०}}' }] } }),
      ),
    );
    await expect(google.translate(['Step {{number}}'], 'en', 'hi')).resolves.toEqual([
      'चरण {{number}}',
    ]);
  });

  it('fails the batch when the provider drops a placeholder mask', async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string) as { q: string[] };
      return jsonResponse({
        data: {
          translations: body.q.map((text) => ({
            translatedText: text
              .replace(/\{\{x\d+\}\}/g, '')
              .replace(/<span\b[^>]*>[\s\S]*?<\/span>/g, ''),
          })),
        },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    await expect(google.translate(['Step {{number}}'], 'en', 'es')).rejects.toThrow(
      'google: placeholder lost in translation: {{number}}',
    );
  });
});

describe('azure translate api', () => {
  const azure = createAzureTranslator('AZ-KEY', 'westeurope');

  it('sends key/region headers and maps rows back in order', async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string) as { Text: string }[];
      return jsonResponse(body.map(({ Text }) => ({ translations: [{ text: `es:${Text}` }] })));
    });
    vi.stubGlobal('fetch', fetchMock);

    const out = await azure.translate(['Hello', '', 'Bye'], 'en', 'es');
    expect(out).toEqual(['es:Hello', '', 'es:Bye']);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('api.cognitive.microsofttranslator.com/translate');
    expect(url).toContain('api-version=3.0');
    expect(url).toContain('to=es');
    const headers = init.headers as Record<string, string>;
    expect(headers['Ocp-Apim-Subscription-Key']).toBe('AZ-KEY');
    expect(headers['Ocp-Apim-Subscription-Region']).toBe('westeurope');
    expect(JSON.parse(init.body as string)).toEqual([{ Text: 'Hello' }, { Text: 'Bye' }]);
  });

  it('maps zh-CN to zh-Hans', async () => {
    const fetchMock = vi.fn(async () => jsonResponse([{ translations: [{ text: 'x' }] }]));
    vi.stubGlobal('fetch', fetchMock);
    await azure.translate(['Hi'], 'en', 'zh-CN');
    const [url] = fetchMock.mock.calls[0] as unknown as [string];
    expect(url).toContain('to=zh-Hans');
  });

  it('prefixes API failures with the provider', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('nope', { status: 401 })),
    );
    await expect(azure.translate(['Hi'], 'en', 'es')).rejects.toThrow(/^azure: HTTP 401/);
  });

  it('masks placeholders before the request and restores them', async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string) as { Text: string }[];
      expect(body).toEqual([{ Text: 'Open ({{x0}})' }]);
      return jsonResponse([{ translations: [{ text: 'Abierto ({{x0}})' }] }]);
    });
    vi.stubGlobal('fetch', fetchMock);

    const out = await azure.translate(['Open ({{count}})'], 'en', 'es');
    expect(out).toEqual(['Abierto ({{count}})']);
  });

  it('rejects a corrupted placeholder mask', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse([{ translations: [{ text: 'Abierto ({{x3}})' }] }])),
    );
    await expect(azure.translate(['Open ({{count}})'], 'en', 'es')).rejects.toThrow(
      'azure: placeholder lost in translation: {{count}}',
    );
  });
});

describe('text translation chain', () => {
  it.each(['google', 'azure'] as const)(
    'repairs the Chinese minutes/plan failures through %s without changing placeholder names',
    async (provider) => {
      const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(init.body as string);
        const texts: string[] =
          provider === 'google' ? body.q : body.map((row: { Text: string }) => row.Text);
        const values =
          texts.length === 2
            ? ['请稍候', '升级方案'] // The failing plain-text provider response lost both placeholders.
            : [texts[0].match(/<span[^>]*>[\s\S]*?<\/span>/)![0] + ' 分钟或方案'];
        return jsonResponse(
          provider === 'google'
            ? { data: { translations: values.map((translatedText) => ({ translatedText })) } }
            : values.map((text) => ({ translations: [{ text }] })),
        );
      });
      vi.stubGlobal('fetch', fetchMock);
      const translator =
        provider === 'google' ? createGoogleTranslator('g') : createAzureTranslator('a', '');
      expect(
        await translator.translate(
          ['Wait {{minutes}} minutes', 'Upgrade to {{plan}}'],
          'en',
          'zh-CN',
        ),
      ).toEqual(['{{minutes}} 分钟或方案', '{{plan}} 分钟或方案']);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    },
  );

  it.each(['google', 'azure'] as const)(
    'repairs only damaged placeholders with protected HTML using %s',
    async (provider) => {
      const calls: { html: boolean; texts: string[] }[] = [];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init: RequestInit) => {
          const google = provider === 'google';
          const body = JSON.parse(init.body as string);
          const html = google
            ? body.format === 'html'
            : new URL(url).searchParams.get('textType') === 'html';
          const texts: string[] = google ? body.q : body.map((row: { Text: string }) => row.Text);
          calls.push({ html, texts });
          const values = html
            ? texts.map((text) => text.replace('Step', 'Paso'))
            : ['Hola', 'Paso'];
          return jsonResponse(
            google
              ? { data: { translations: values.map((translatedText) => ({ translatedText })) } }
              : values.map((text) => ({ translations: [{ text }] })),
          );
        }),
      );
      const translator =
        provider === 'google' ? createGoogleTranslator('g') : createAzureTranslator('a', '');
      expect(await translator.translate(['Hello', 'Step {{number}}'], 'en', 'es')).toEqual([
        'Hola',
        'Paso {{number}}',
      ]);
      expect(calls).toHaveLength(2);
      expect(calls[1].texts).toHaveLength(1);
      expect(calls[1].texts[0]).toContain('data-attndio-placeholder="0"');
      expect(calls[1].html).toBe(true);
    },
  );

  it('rejects duplicate or missing protected placeholders instead of guessing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(init.body as string);
        const value = body.format === 'html' ? `${body.q[0]} ${body.q[0]}` : 'Paso';
        return jsonResponse({ data: { translations: [{ translatedText: value }] } });
      }),
    );
    await expect(
      createGoogleTranslator('g').translate(['Step {{number}}'], 'en', 'es'),
    ).rejects.toThrow('invalid protected placeholder');
  });

  afterEach(() => {
    textTranslateConfig.googleApiKey = '';
    textTranslateConfig.azureKey = '';
    textTranslateConfig.azureRegion = '';
    vi.unstubAllGlobals();
  });

  it('returns null when no provider is configured', async () => {
    await expect(translateTexts(['Hi'], 'en', 'es')).resolves.toBeNull();
  });

  it('prefers google, then falls back to azure when google fails', async () => {
    textTranslateConfig.googleApiKey = 'G';
    textTranslateConfig.azureKey = 'A';
    textTranslateConfig.azureRegion = 'eastus';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        String(url).includes('googleapis')
          ? new Response('boom', { status: 500 })
          : jsonResponse([{ translations: [{ text: 'hola' }] }]),
      ),
    );

    const result = await translateTexts(['Hi'], 'en', 'es');
    expect(result).toMatchObject({ provider: 'azure', model: 'translate-api' });
    expect(result?.values).toEqual(['hola']);
  });

  it('throws with every provider error when all fail', async () => {
    textTranslateConfig.googleApiKey = 'G';
    textTranslateConfig.azureKey = 'A';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('x', { status: 500 })),
    );

    await expect(translateTexts(['Hi'], 'en', 'es')).rejects.toThrow(
      /all text translation providers failed: google:.*azure:/,
    );
  });

  it('falls back to the next provider when one loses a placeholder', async () => {
    textTranslateConfig.googleApiKey = 'G';
    textTranslateConfig.azureKey = 'A';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        if (String(url).includes('googleapis')) {
          return jsonResponse({ data: { translations: [{ translatedText: 'Paso' }] } });
        }
        const body = JSON.parse(init.body as string) as { Text: string }[];
        return jsonResponse(
          body.map(({ Text }) => ({ translations: [{ text: Text.replace('Step', 'Paso') }] })),
        );
      }),
    );

    const result = await translateTexts(['Step {{number}}'], 'en', 'es');
    expect(result).toMatchObject({ provider: 'azure', model: 'translate-api' });
    expect(result?.values).toEqual(['Paso {{number}}']);
  });
});

it('stops before a text API request without falling through to another service', async () => {
  textTranslateConfig.googleApiKey = 'g';
  textTranslateConfig.azureKey = 'a';
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  const stop = new Error('stop requested');
  await expect(
    translateTexts(['Hello'], 'en', 'zh-CN', undefined, undefined, async () => {
      throw stop;
    }),
  ).rejects.toBe(stop);
  expect(fetchMock).not.toHaveBeenCalled();
});
it('skips a text service after 429 until its retry deadline', async () => {
  textTranslateConfig.googleApiKey = 'g';
  textTranslateConfig.azureKey = 'a';
  const fetchMock = vi.fn(async (url: string) =>
    url.includes('googleapis')
      ? new Response('{}', { status: 429, headers: { 'Retry-After': '600' } })
      : jsonResponse([{ translations: [{ text: 'Hola' }] }]),
  );
  vi.stubGlobal('fetch', fetchMock);
  await translateTexts(['Hello'], 'en', 'es');
  await translateTexts(['Hello'], 'en', 'es');
  expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('googleapis'))).toHaveLength(
    1,
  );
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

it('masks and restores literal confirmation inputs as data', async () => {
  const fetchMock = vi.fn(async () =>
    jsonResponse({ data: { translations: [{ translatedText: '输入 "{{x0}}" 确认' }] } }),
  );
  vi.stubGlobal('fetch', fetchMock);
  expect(
    await createGoogleTranslator('key').translate(['Type "delete" to confirm'], 'en', 'zh-CN'),
  ).toEqual(['输入 "delete" 确认']);
  const body = JSON.parse(
    (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string,
  );
  expect(body.q).toEqual(['Type "{{x0}}" to confirm']);
});

it('sends only rejected text strings to Azure after Google content validation fails', async () => {
  textTranslateConfig.googleApiKey = 'g';
  textTranslateConfig.azureKey = 'a';
  let remaining = ['Hello', 'World'];
  const fetchMock = vi.fn(async (url: string) =>
    url.includes('googleapis')
      ? jsonResponse({
          data: { translations: [{ translatedText: 'Hola' }, { translatedText: 'World' }] },
        })
      : jsonResponse([{ translations: [{ text: 'Mundo' }] }]),
  );
  vi.stubGlobal('fetch', fetchMock);
  const result = await translateTexts(remaining, 'en', 'es', undefined, undefined, undefined, {
    inputForAttempt: () => remaining,
    validate: async (result) => {
      if (result.provider === 'google') {
        remaining = ['World'];
        throw new Error('untranslated text');
      }
    },
  });
  expect(result?.provider).toBe('azure');
  const azureBody = JSON.parse(
    (fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body as string,
  );
  expect(azureBody).toEqual([{ Text: 'World' }]);
});
