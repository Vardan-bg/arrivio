import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { config } from '../config';

export type LocaleJson = Record<string, unknown>;

/**
 * Read the app's English UI locale file. The backend normally runs from
 * `backend/`, so the file lives one directory up; a couple of candidate paths
 * keep it working when started from the repo root.
 */
export function readEnglishLocale(): LocaleJson {
  const candidates = [
    resolve(process.cwd(), '..', 'src/i18n/locales/en.json'),
    resolve(process.cwd(), 'src/i18n/locales/en.json'),
  ];
  for (const path of candidates) {
    try {
      return JSON.parse(readFileSync(path, 'utf8')) as LocaleJson;
    } catch {
      // try the next candidate
    }
  }
  throw new Error('en.json not found (expected src/i18n/locales/en.json)');
}

/** Replaceable translation provider (K1). */
export interface TranslationProvider {
  translate(source: LocaleJson, locale: string, englishName: string): Promise<LocaleJson>;
}

/** Dev/test default: echo the source so the download plumbing is testable. */
const noopProvider: TranslationProvider = {
  async translate(source) {
    return structuredClone(source);
  },
};

/** OpenAI-compatible chat completions with JSON output. */
const openaiProvider: TranslationProvider = {
  async translate(source, locale, englishName) {
    if (!config.translate.apiKey) {
      throw new Error('TRANSLATE_API_KEY is not set');
    }
    const res = await fetch(`${config.translate.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.translate.apiKey}`,
      },
      body: JSON.stringify({
        model: config.translate.model,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'You translate UI locale JSON files. Translate every string value into the target language. Keep all JSON keys and the structure identical. Do not translate interpolation placeholders such as {{count}} or {{name}}, the brand name Arrivio, or ISO/technical codes. Return only the JSON object.',
          },
          {
            role: 'user',
            content: `Target language: ${englishName} (${locale}).\n\n${JSON.stringify(source)}`,
          },
        ],
      }),
    });
    if (!res.ok) {
      throw new Error(`translate provider failed: HTTP ${res.status}`);
    }
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new Error('translate provider returned no content');
    return JSON.parse(content) as LocaleJson;
  },
};

export function getTranslationProvider(): TranslationProvider {
  return config.translate.provider === 'openai' ? openaiProvider : noopProvider;
}

export async function translateLocale(
  source: LocaleJson,
  locale: string,
  englishName: string,
): Promise<LocaleJson> {
  return getTranslationProvider().translate(source, locale, englishName);
}
