import type { FastifyBaseLogger } from 'fastify';

import { currentTextTranslateConfig, type TextTranslatorId } from './ai-runtime';
import { placeholdersMatch } from './translate';
import { mapConfirmationTokens } from './translation-terms';

/**
 * Dedicated text-translation APIs (Google Cloud Translation v2, Azure
 * Translator v3): character-based free tiers, no token spend, one batch
 * request per ~100 strings. Tried in priority order (Google, then Azure)
 * before the AI chain, which stays as the automatic fallback (unsupported
 * language, quota, outage, or no provider configured).
 */
export type { TextTranslatorId } from './ai-runtime';

export type TextTranslator = {
  id: TextTranslatorId;
  /** Translate each text; same order and count returned (empties preserved). */
  translate(
    texts: string[],
    from: string,
    to: string,
    beforeRequest?: () => Promise<void>,
  ): Promise<string[]>;
};

class TextTranslationControlError extends Error {
  constructor(readonly original: unknown) {
    super('translation control interrupted');
  }
}
async function checkControl(callback?: () => Promise<void>) {
  try {
    await callback?.();
  } catch (error) {
    throw new TextTranslationControlError(error);
  }
}
const textCooldowns = new Map<string, number>();
export function clearTextTranslationCooldowns(): void {
  textCooldowns.clear();
}
function rememberQuota(provider: string, response: Response, body: string) {
  if (
    response.status !== 429 &&
    !(response.status === 403 && /quota|limitExceeded|dailyLimit/i.test(body))
  )
    return;
  const retry = response.headers.get('retry-after');
  let delay = retry
    ? Number.isFinite(Number(retry))
      ? Number(retry) * 1000
      : Date.parse(retry) - Date.now()
    : 60_000;
  if (!retry && /daily|per.day/i.test(body)) {
    const next = new Date();
    next.setUTCHours(24, 0, 0, 0);
    delay = next.getTime() - Date.now();
  }
  textCooldowns.set(
    provider,
    Date.now() + Math.max(1000, Math.min(86400000, Number.isFinite(delay) ? delay : 60000)),
  );
}

const REQUEST_TIMEOUT_MS = 60_000;
const MAX_ITEMS = 100;
const MAX_CHARS = 20_000;

/** Provider dialect quirks (BCP-47 → their code). Unmapped codes pass through
 *  and fall back to the AI chain if the provider rejects them. */
const GOOGLE_CODES: Record<string, string> = { fil: 'tl' };
const AZURE_CODES: Record<string, string> = { 'zh-CN': 'zh-Hans', no: 'nb' };

function providerCode(map: Record<string, string>, code: string): string {
  return map[code] ?? code;
}

/** Google v2 returns HTML entities even with `format: 'text'`. */
function decodeEntities(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** Index batches bounded by item count and total characters. */
function batchTexts(texts: string[]): number[][] {
  const batches: number[][] = [];
  let current: number[] = [];
  let chars = 0;
  texts.forEach((text, index) => {
    if (current.length > 0 && (current.length >= MAX_ITEMS || chars + text.length > MAX_CHARS)) {
      batches.push(current);
      current = [];
      chars = 0;
    }
    current.push(index);
    chars += text.length;
  });
  if (current.length > 0) batches.push(current);
  return batches;
}

/**
 * Placeholders cannot be left to the engines. Live probes (2026-10) show
 * Google and Azure both translate the name inside the braces (`{{count}}` →
 * `{{संख्या}}`), rename per language, occasionally drop a token or mangle the
 * braces — and Google strips private-use sentinels entirely. Masking each
 * placeholder as a numbered `{{x0}}` survives both providers and the original
 * token is restored afterwards. A token the provider lost, duplicated or
 * corrupted fails the batch, so the chain falls back to the next provider /
 * the AI chain instead of shipping broken text.
 *
 * The mask carries a letter prefix because a bare number is not opaque:
 * Google's NMT renders `{{0}}` as the numeral `0` inside a translated
 * sentence (`{{0}} draft(s) saved…` → `Сохранено 0 черновиков…`, probed
 * 2026-10-18), which silently drops the braces and fails the restore. Digits
 * alone are still accepted on the way back, since engines may localize them.
 */
function maskPlaceholders(text: string): { masked: string; tokens: string[] } {
  const tokens: string[] = [];
  let masked = text.replace(/\{\{[^{}]*\}\}/g, (token) => {
    tokens.push(token);
    return `{{x${tokens.length - 1}}}`;
  });
  masked = mapConfirmationTokens(masked, (token) => {
    tokens.push(token);
    return `{{x${tokens.length - 1}}}`;
  });
  return { masked, tokens };
}

/** Every Unicode decimal digit (any script — engines may localize `0`). */
const MASK_RE = /\{\{\s*x\s*(\p{Nd}+)\s*\}\}/gu;

/** Decimal digits of any script → their numeric value; null when unmappable. */
function numericValue(digits: string): number | null {
  let value = 0;
  for (const ch of digits) {
    const code = ch.codePointAt(0) ?? 0;
    // Each script's decimal block is 10 consecutive Nd code points; walking
    // down to the block start makes `digit = code - blockStart` script-safe.
    let base = code;
    while (base > 0x2f && /\p{Nd}/u.test(String.fromCodePoint(base - 1))) base -= 1;
    const digit = code - base;
    if (digit < 0 || digit > 9) return null;
    value = value * 10 + digit;
  }
  return value;
}

function restorePlaceholders(text: string, tokens: string[]): string {
  const seen = new Set<number>();
  const restored = text.replace(MASK_RE, (match, digits: string) => {
    const index = numericValue(digits);
    if (index === null || index >= tokens.length || seen.has(index)) {
      throw new Error(`unexpected placeholder mask ${match}`);
    }
    seen.add(index);
    return tokens[index];
  });
  const missing = tokens.filter((_, index) => !seen.has(index));
  if (missing.length > 0) {
    throw new Error(`placeholder lost in translation: ${missing.join(', ')}`);
  }
  return restored;
}

/** Mask placeholders before `run` sees the strings; restore and verify after. */
async function translatePreservingPlaceholders(
  subset: string[],
  run: (masked: string[], html?: boolean) => Promise<string[]>,
): Promise<string[]> {
  const masks = subset.map(maskPlaceholders);
  const out = await run(masks.map((mask) => mask.masked));
  if (out.length !== subset.length)
    throw new Error(`expected ${subset.length} translations, got ${out.length}`);
  const result: string[] = [];
  for (let index = 0; index < out.length; index += 1) {
    try {
      result.push(restorePlaceholders(out[index], masks[index].tokens));
    } catch {
      // Repair only the damaged string. HTML attributes carry stable IDs even if
      // the engine naturalizes {{x0}}; protected spans can move with word order.
      const escape = (value: string) =>
        value
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
      let tokenIndex = 0;
      const html = escape(subset[index]).replace(/\{\{[^{}]*\}\}/g, () => {
        const id = tokenIndex++;
        return `<span translate="no" class="notranslate" data-attndio-placeholder="${id}">x${id}</span>`;
      });
      const repaired = await run([html], true);
      if (repaired.length !== 1) throw new Error('placeholder repair count mismatch');
      const seen = new Set<number>();
      const restored = repaired[0].replace(
        /<span\b([^>]*)>[\s\S]*?<\/span\s*>/gi,
        (_span, attributes: string) => {
          const match = /\bdata-attndio-placeholder\s*=\s*["'](\d+)["']/i.exec(attributes);
          const id = match ? Number(match[1]) : -1;
          if (id < 0 || id >= masks[index].tokens.length || seen.has(id))
            throw new Error('invalid protected placeholder');
          seen.add(id);
          return masks[index].tokens[id];
        },
      );
      if (seen.size !== masks[index].tokens.length || /<\/?[a-z][^>]*>/i.test(restored))
        throw new Error(`placeholder lost in translation: ${masks[index].tokens.join(', ')}`);
      result.push(decodeEntities(restored));
    }
  }
  if (result.some((value, index) => !placeholdersMatch(subset[index], value)))
    throw new Error('translation changed placeholders');
  return result;
}

/** Run `translate` per batch over the non-empty strings, keep order. */
async function translateAll(
  texts: string[],
  run: (subset: string[]) => Promise<string[]>,
): Promise<string[]> {
  const out = [...texts];
  for (const batch of batchTexts(texts)) {
    const filled = batch.filter((index) => texts[index] !== '');
    if (filled.length === 0) continue;
    const subset = filled.map((index) => texts[index]);
    const translated = await run(subset);
    if (translated.length !== subset.length) {
      throw new Error(`expected ${subset.length} translations, got ${translated.length}`);
    }
    filled.forEach((index, i) => {
      out[index] = translated[i];
    });
  }
  return out;
}

export const createGoogleTranslator = (apiKey: string): TextTranslator => ({
  id: 'google',
  async translate(texts, from, to, beforeRequest) {
    try {
      return await translateAll(texts, (subset) =>
        translatePreservingPlaceholders(subset, async (masked, html) => {
          await checkControl(beforeRequest);
          const res = await fetch(
            `https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(apiKey)}`,
            {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                q: masked,
                source: providerCode(GOOGLE_CODES, from),
                target: providerCode(GOOGLE_CODES, to),
                format: html ? 'html' : 'text',
              }),
              signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            },
          );
          if (!res.ok) {
            const body = await res.text().catch(() => '');
            rememberQuota('google', res, body);
            throw new Error(`HTTP ${res.status} ${body.slice(0, 200)}`);
          }
          const data = (await res.json()) as {
            data?: { translations?: { translatedText?: string }[] };
          };
          return (data.data?.translations ?? []).map((row) =>
            html ? (row.translatedText ?? '') : decodeEntities(row.translatedText ?? ''),
          );
        }),
      );
    } catch (err) {
      if (err instanceof TextTranslationControlError) throw err;
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(message.startsWith('google:') ? message : `google: ${message}`);
    }
  },
});

export const createAzureTranslator = (apiKey: string, region: string): TextTranslator => ({
  id: 'azure',
  async translate(texts, from, to, beforeRequest) {
    try {
      return await translateAll(texts, (subset) =>
        translatePreservingPlaceholders(subset, async (masked, html) => {
          const params = new URLSearchParams({
            'api-version': '3.0',
            from: providerCode(AZURE_CODES, from),
            to: providerCode(AZURE_CODES, to),
            ...(html ? { textType: 'html' } : {}),
          });
          await checkControl(beforeRequest);
          const res = await fetch(
            `https://api.cognitive.microsofttranslator.com/translate?${params.toString()}`,
            {
              method: 'POST',
              headers: {
                'content-type': 'application/json',
                'Ocp-Apim-Subscription-Key': apiKey,
                ...(region ? { 'Ocp-Apim-Subscription-Region': region } : {}),
              },
              body: JSON.stringify(masked.map((text) => ({ Text: text }))),
              signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            },
          );
          if (!res.ok) {
            const body = await res.text().catch(() => '');
            rememberQuota('azure', res, body);
            throw new Error(`HTTP ${res.status} ${body.slice(0, 200)}`);
          }
          const rows = (await res.json()) as { translations?: { text?: string }[] }[];
          return rows.map((row) => row.translations?.[0]?.text ?? '');
        }),
      );
    } catch (err) {
      if (err instanceof TextTranslationControlError) throw err;
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(message.startsWith('azure:') ? message : `azure: ${message}`);
    }
  },
});

/** Configured text-translation APIs in their managed priority order. */
export function resolveTextTranslators(): TextTranslator[] {
  const { order, googleApiKey, azureKey, azureRegion } = currentTextTranslateConfig();
  const translators: TextTranslator[] = [];
  for (const id of order) {
    if (id === 'google' && googleApiKey) translators.push(createGoogleTranslator(googleApiKey));
    if (id === 'azure' && azureKey)
      translators.push(createAzureTranslator(azureKey, azureRegion));
  }
  return translators;
}

export type TextTranslationResult = {
  values: string[];
  provider: TextTranslatorId;
  /** Synthetic model tag: a dedicated API, not the AI chain. */
  model: string;
};

/**
 * Try every configured text-translation API in order; the first success wins.
 * Returns null when none is configured. Throws — with every provider's error —
 * when all configured providers fail; the caller's selected policy decides what
 * to do next (UI locales with Use AI disabled must never invoke AI implicitly).
 */
export async function translateTexts(
  texts: string[],
  from: string,
  to: string,
  log?: FastifyBaseLogger,
  onProviderStart?: (provider: TextTranslatorId) => void | Promise<void>,
  beforeRequest?: () => Promise<void>,
  validation?: {
    inputForAttempt: () => string[];
    validate: (result: TextTranslationResult) => Promise<void>;
    shouldFallback?: (error: unknown) => boolean;
  },
): Promise<TextTranslationResult | null> {
  const translators = resolveTextTranslators();
  if (translators.length === 0) return null;
  const failures: string[] = [];
  for (const translator of translators) {
    const retryAt = textCooldowns.get(translator.id) ?? 0;
    if (retryAt > Date.now()) {
      failures.push(`${translator.id}: cooling down until ${new Date(retryAt).toISOString()}`);
      continue;
    }
    await onProviderStart?.(translator.id);
    try {
      const values = await translator.translate(
        validation?.inputForAttempt() ?? texts,
        from,
        to,
        beforeRequest,
      );
      const result = { values, provider: translator.id, model: 'translate-api' };
      await validation?.validate(result);
      return result;
    } catch (err) {
      if (err instanceof TextTranslationControlError) throw err.original;
      if (validation?.shouldFallback?.(err) === false) throw err;
      const message = err instanceof Error ? err.message : String(err);
      failures.push(message);
      log?.warn({ provider: translator.id, err: message }, 'text translate provider failed');
    }
  }
  throw new Error(`all text translation providers failed: ${failures.join(' | ')}`);
}
