import { AI_USER_AGENT, OPENCODE_SESSION, aiProviderCatalog } from './ai-runtime';
import type { AiConnectionRow } from './ai-config-db';

/**
 * Best-effort usage/limit discovery for the admin AI screen. Providers expose
 * different surfaces: model catalogs, rate-limit response headers, credit
 * endpoints, or nothing beyond a dashboard. Results are advisory; a failed
 * probe never changes the stored connection.
 */

export type ProbeModel = {
  id: string;
  name?: string;
  context?: number;
  inputLimit?: number;
  outputLimit?: number;
  pricing?: unknown;
};

export type AiUsageProbe = {
  ok: boolean;
  status: number | null;
  latencyMs: number;
  models: ProbeModel[];
  model: ProbeModel | null;
  rateLimits: Record<string, string>;
  usage: Record<string, unknown> | null;
  notes: string[];
  error: string | null;
};

const TIMEOUT_MS = 12_000;
const BASE_URLS: Record<string, string> = Object.fromEntries(
  aiProviderCatalog()
    .filter((entry) => entry.baseUrl)
    .map((entry) => [entry.id, entry.baseUrl]),
);

function rateLimitHeaders(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  headers.forEach((value, key) => {
    if (/^(x-)?rate.?limit|^retry-after$/i.test(key)) out[key] = value;
  });
  return out;
}

function number(value: unknown): number | undefined {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function openAiModels(value: unknown): ProbeModel[] {
  if (!value || typeof value !== 'object') return [];
  const data = Array.isArray(value)
    ? value
    : (value as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) return [];
  return data.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const item = row as Record<string, unknown>;
    const id = typeof item.id === 'string' ? item.id : null;
    if (!id) return [];
    return [
      {
        id,
        name: typeof item.name === 'string' ? item.name : undefined,
        context:
          number(item.context_length) ??
          number(item.context_window) ??
          number((item.top_provider as Record<string, unknown> | undefined)?.context_length),
        pricing: item.pricing,
      },
    ];
  });
}

function geminiModels(value: unknown): ProbeModel[] {
  if (!value || typeof value !== 'object') return [];
  const rows = (value as { models?: unknown }).models;
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const item = row as Record<string, unknown>;
    const rawName = typeof item.name === 'string' ? item.name : '';
    const id = rawName.replace(/^models\//, '');
    if (!id) return [];
    return [
      {
        id,
        name: typeof item.displayName === 'string' ? item.displayName : undefined,
        inputLimit: number(item.inputTokenLimit),
        outputLimit: number(item.outputTokenLimit),
      },
    ];
  });
}

async function request(
  url: string,
  init: RequestInit = {},
): Promise<{
  ok: boolean;
  status: number | null;
  latencyMs: number;
  json: unknown;
  headers: Headers | null;
  error: string | null;
}> {
  const startedAt = Date.now();
  try {
    const response = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await response.text().catch(() => '');
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* Non-JSON error pages. */
    }
    return {
      ok: response.ok,
      status: response.status,
      latencyMs: Date.now() - startedAt,
      json,
      headers: response.headers,
      error: response.ok ? null : text.slice(0, 300) || `HTTP ${response.status}`,
    };
  } catch (error) {
    return {
      ok: false,
      status: null,
      latencyMs: Date.now() - startedAt,
      json: null,
      headers: null,
      error: error instanceof Error ? error.message.slice(0, 300) : 'request failed',
    };
  }
}

function modelFor(models: ProbeModel[], configured: string | null): ProbeModel | null {
  if (!configured) return null;
  return (
    models.find((model) => model.id === configured) ??
    models.find((model) => model.id.endsWith(configured) || configured.endsWith(model.id)) ??
    null
  );
}

async function probeOpenAiCompatible(
  row: AiConnectionRow,
  apiKey: string,
  notes: string[],
): Promise<AiUsageProbe> {
  const baseUrl = (row.base_url || BASE_URLS[row.provider] || '').replace(/\/$/, '');
  if (!baseUrl) return emptyProbe(notes.concat('No base URL is configured.'), 'missing_base_url');
  const result = await request(`${baseUrl}/models`, {
    headers: { authorization: `Bearer ${apiKey}` },
  });
  const models = openAiModels(result.json);
  let rateLimits = result.headers ? rateLimitHeaders(result.headers) : {};
  let latencyMs = result.latencyMs;
  const probeNotes = [...notes];
  if (row.provider === 'groq') {
    probeNotes.push(
      'Groq: request headers are daily (RPD) and token headers are per-minute (TPM).',
    );
  }
  // Several providers only attach rate-limit headers to inference requests.
  // One minimal completion (max 1 token) reveals them; it runs only on demand.
  if (Object.keys(rateLimits).length === 0 && row.model && result.ok) {
    const ping = await request(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: row.model,
        messages: [{ role: 'user', content: 'ping' }],
        max_tokens: 1,
        temperature: 0,
      }),
    });
    latencyMs = Math.max(latencyMs, ping.latencyMs);
    if (ping.headers) rateLimits = rateLimitHeaders(ping.headers);
    probeNotes.push(
      ping.ok
        ? 'A one-token completion supplied the rate-limit headers.'
        : 'A one-token completion did not return rate-limit headers.',
    );
  }
  return {
    ok: result.ok,
    status: result.status,
    latencyMs,
    models,
    model: modelFor(models, row.model),
    rateLimits,
    usage: null,
    notes: probeNotes,
    error: result.error,
  };
}

async function probeOpenCode(row: AiConnectionRow, apiKey: string): Promise<AiUsageProbe> {
  const base = (row.base_url || BASE_URLS.opencode).replace(/\/$/, '');
  // The OpenAI-compatible base ends in /openai/v1; catalog/usage live one level up.
  const root = base.endsWith('/openai/v1')
    ? `${base.slice(0, -'/openai/v1'.length)}/v1`
    : base;
  const headers = {
    authorization: `Bearer ${apiKey}`,
    'user-agent': AI_USER_AGENT,
    'x-opencode-session': OPENCODE_SESSION,
  };
  const [modelsResult, usageResult] = await Promise.all([
    request(`${root}/models`, { headers }),
    request(`${root}/usage`, { headers }),
  ]);
  const models = openAiModels(modelsResult.json);
  const rawUsage = usageResult.json;
  const usage =
    rawUsage && typeof rawUsage === 'object'
      ? ((rawUsage as { data?: unknown }).data && typeof (rawUsage as { data?: unknown }).data === 'object'
          ? ((rawUsage as { data: unknown }).data as Record<string, unknown>)
          : (rawUsage as Record<string, unknown>))
      : null;
  return {
    ok: modelsResult.ok && usageResult.ok,
    status: usageResult.status,
    latencyMs: Math.max(modelsResult.latencyMs, usageResult.latencyMs),
    models,
    model: modelFor(models, row.model),
    rateLimits: usageResult.headers ? rateLimitHeaders(usageResult.headers) : {},
    usage,
    notes: [
      'OpenCode Go reports monthly usage limits through its usage endpoint.',
      'The backend sends the required x-opencode-session header and an attnd.io user agent.',
      'The key must belong to a workspace with an active Go or Go Plus subscription.',
    ],
    error: usageResult.error ?? modelsResult.error,
  };
}

async function probeGemini(row: AiConnectionRow, apiKey: string): Promise<AiUsageProbe> {
  const result = await request('https://generativelanguage.googleapis.com/v1beta/models', {
    headers: { 'x-goog-api-key': apiKey },
  });
  const models = geminiModels(result.json);
  return {
    ok: result.ok,
    status: result.status,
    latencyMs: result.latencyMs,
    models,
    model: modelFor(models, row.model),
    rateLimits: result.headers ? rateLimitHeaders(result.headers) : {},
    usage: null,
    notes: [
      'Gemini reports per-model input/output token limits, but not remaining daily quota through the API.',
      'Quota and billing usage are visible in Google AI Studio / Google Cloud quotas.',
    ],
    error: result.error,
  };
}

async function probeOpenRouter(row: AiConnectionRow, apiKey: string): Promise<AiUsageProbe> {
  const baseUrl = (row.base_url || BASE_URLS.openrouter).replace(/\/$/, '');
  const [keyInfo, credits, catalog] = await Promise.all([
    request(`${baseUrl}/key`, { headers: { authorization: `Bearer ${apiKey}` } }),
    request(`${baseUrl}/credits`, { headers: { authorization: `Bearer ${apiKey}` } }),
    request(`${baseUrl}/models`, { headers: { authorization: `Bearer ${apiKey}` } }),
  ]);
  const models = openAiModels(catalog.json);
  const usage: Record<string, unknown> = {};
  if (keyInfo.json && typeof keyInfo.json === 'object') {
    const data = (keyInfo.json as { data?: unknown }).data;
    if (data && typeof data === 'object') usage.key = data;
  }
  if (credits.json && typeof credits.json === 'object') {
    const data = (credits.json as { data?: unknown }).data;
    if (data && typeof data === 'object') usage.credits = data;
  }
  return {
    ok: keyInfo.ok,
    status: keyInfo.status,
    latencyMs: Math.max(keyInfo.latencyMs, credits.latencyMs, catalog.latencyMs),
    models,
    model: modelFor(models, row.model),
    rateLimits: keyInfo.headers ? rateLimitHeaders(keyInfo.headers) : {},
    usage,
    notes: [
      'OpenRouter reports key credit limits, remaining credit, spend windows and free-model daily requests.',
      'Successful inference responses do not carry X-RateLimit-* headers; the key/credits endpoints are the source.',
    ],
    error: keyInfo.error,
  };
}

async function probeCloudflare(row: AiConnectionRow, apiKey: string): Promise<AiUsageProbe> {
  if (!row.account_id) {
    return emptyProbe(
      ['Add the Cloudflare account ID to discover models and usage.'],
      'missing_account_id',
    );
  }
  const base = `https://api.cloudflare.com/client/v4/accounts/${row.account_id}`;
  const [modelsResult, usageResult] = await Promise.all([
    request(`${base}/ai/models/search?per_page=100`, {
      headers: { authorization: `Bearer ${apiKey}` },
    }),
    request(`${base}/billable-usage`, { headers: { authorization: `Bearer ${apiKey}` } }),
  ]);
  const rows = (modelsResult.json as { result?: unknown } | null)?.result;
  const models = Array.isArray(rows)
    ? rows.flatMap((raw) => {
        if (!raw || typeof raw !== 'object') return [];
        const item = raw as Record<string, unknown>;
        const id = typeof item.name === 'string' ? item.name : null;
        if (!id) return [];
        return [
          {
            id,
            name: typeof item.name === 'string' ? item.name : undefined,
            context: number(
              (item.properties as Record<string, unknown> | undefined)?.context_window,
            ),
          },
        ];
      })
    : [];
  const usageRows = (usageResult.json as { result?: unknown } | null)?.result;
  const notes = [
    'Workers AI usage is billed in Neurons; the free allocation is 10,000 Neurons per day.',
    usageResult.ok
      ? 'Billable usage was returned for the current billing period.'
      : 'Billable usage requires a Cloudflare API token with Account Billing Read; the Workers AI key may not have it.',
  ];
  return {
    ok: modelsResult.ok,
    status: modelsResult.status,
    latencyMs: Math.max(modelsResult.latencyMs, usageResult.latencyMs),
    models,
    model: modelFor(models, row.model),
    rateLimits: modelsResult.headers ? rateLimitHeaders(modelsResult.headers) : {},
    usage: Array.isArray(usageRows) ? { billableUsage: usageRows.slice(0, 50) } : null,
    notes,
    error: modelsResult.error,
  };
}

async function probeGoogleText(apiKey: string): Promise<AiUsageProbe> {
  const result = await request(
    `https://translation.googleapis.com/language/translate/v2/languages?key=${encodeURIComponent(
      apiKey,
    )}&target=en`,
  );
  const languages = (result.json as { data?: { languages?: unknown[] } } | null)?.data?.languages;
  return {
    ok: result.ok,
    status: result.status,
    latencyMs: result.latencyMs,
    models: [],
    model: null,
    rateLimits: result.headers ? rateLimitHeaders(result.headers) : {},
    usage: {
      supportedLanguages: Array.isArray(languages) ? languages.length : null,
    },
    notes: [
      'The API key validates and lists supported languages; it does not expose remaining characters.',
      'Quota and usage are visible in Google Cloud Translation quotas/billing.',
    ],
    error: result.error,
  };
}

async function probeAzureText(row: AiConnectionRow, apiKey: string): Promise<AiUsageProbe> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'Ocp-Apim-Subscription-Key': apiKey,
  };
  if (row.region) headers['Ocp-Apim-Subscription-Region'] = row.region;
  const result = await request(
    'https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&from=en&to=es',
    { method: 'POST', headers, body: JSON.stringify([{ Text: 'a' }]) },
  );
  const metered = result.headers?.get('x-metered-usage') ?? null;
  return {
    ok: result.ok,
    status: result.status,
    latencyMs: result.latencyMs,
    models: [],
    model: null,
    rateLimits: result.headers ? rateLimitHeaders(result.headers) : {},
    usage: { meteredCharacters: metered },
    notes: [
      'A one-character probe validates the key and region; it does not expose the remaining hourly quota.',
      'Azure Translator limits are tier-based (F0: 2M characters/hour); usage metrics are in the Azure portal.',
    ],
    error: result.error,
  };
}

function emptyProbe(notes: string[], error: string): AiUsageProbe {
  return {
    ok: false,
    status: null,
    latencyMs: 0,
    models: [],
    model: null,
    rateLimits: {},
    usage: null,
    notes,
    error,
  };
}

const GENERIC_NOTES = [
  'This probe lists the model catalog and any rate-limit response headers.',
  'Most providers do not expose account spend or remaining balance through the inference key; check their dashboard.',
];

export async function probeConnection(
  row: AiConnectionRow,
  apiKey: string,
): Promise<AiUsageProbe> {
  if (row.kind === 'text') {
    if (row.provider === 'google') return probeGoogleText(apiKey);
    if (row.provider === 'azure') return probeAzureText(row, apiKey);
    return emptyProbe([], 'unknown_provider');
  }
  if (row.provider === 'opencode') return probeOpenCode(row, apiKey);
  if (row.provider === 'gemini') return probeGemini(row, apiKey);
  if (row.provider === 'openrouter') return probeOpenRouter(row, apiKey);
  if (row.provider === 'cloudflare') return probeCloudflare(row, apiKey);
  return probeOpenAiCompatible(row, apiKey, GENERIC_NOTES);
}
