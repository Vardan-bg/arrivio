import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config';
import { sql } from '../db';
import { chatWithProvider, resolveAiProviders } from './ai';
import { aiPurposes } from './aiPurposes';
import { containsSupportSecret } from './support-intent';

export const SUPPORT_LANGUAGE_KEY = 'attndio-language';
const names = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });
export function normalizeSupportLocale(value: unknown): string | undefined {
  if (
    typeof value !== 'string' ||
    value.length > 35 ||
    !/^[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(value)
  )
    return;
  try {
    const locale = Intl.getCanonicalLocales(value)[0];
    if (!['und', 'mul', 'zxx'].includes(locale) && names.of(locale.split('-')[0])) return locale;
  } catch {
    /* Invalid language tag. */
  }
}
const mac = (value: string, website = config.crispBot.websiteId) =>
  createHmac('sha256', config.crispBot.encryptionKey)
    .update(`attndio.support-language.v1\n${website}\n${value}`)
    .digest();

/** Only this endpoint-facing function accepts an account ID; none leaves the backend. */
export async function supportLanguageContext(
  userId: string | null,
  visitor: string,
  appLocale: string,
  website = config.crispBot.websiteId,
) {
  const candidate = mac(`${userId ? 'user:' + userId : 'visitor:' + visitor}`, website).toString(
    'base64url',
  );
  await sql`insert into support_language_preferences(subject_key,user_id) values (${candidate},${userId}) on conflict do nothing`;
  const [row] = userId
    ? await sql`select subject_key,locale from support_language_preferences where user_id=${userId}`
    : await sql`select subject_key,locale from support_language_preferences where subject_key=${candidate}`;
  const subject = String(row.subject_key);
  const locale = normalizeSupportLocale(appLocale) ?? 'en';
  await sql`update support_language_preferences set app_locale=${locale} where subject_key=${subject} and app_locale is distinct from ${locale}`;
  const body = Buffer.from(JSON.stringify([subject, locale, Date.now()])).toString('base64url');
  return {
    token: `${body}.${mac(body, website).toString('base64url')}`,
    locale: row.locale ?? locale,
  };
}
export function verifySupportLanguageContext(
  token: unknown,
  website = config.crispBot.websiteId,
): { subject: string; appLocale: string } | undefined {
  if (typeof token !== 'string' || token.length > 200) return;
  const [body, signature, extra] = token.split('.');
  if (!body || !signature || extra) return;
  const actual = Buffer.from(signature, 'base64url'),
    expected = mac(body, website);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return;
  try {
    const value: unknown = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (
      !Array.isArray(value) ||
      value.length !== 3 ||
      !/^[A-Za-z0-9_-]{43}$/.test(value[0]) ||
      !normalizeSupportLocale(value[1]) ||
      !Number.isSafeInteger(value[2]) ||
      value[2] > Date.now() + 60000 ||
      value[2] < Date.now() - 24 * 60 * 60_000
    )
      return;
    return { subject: value[0], appLocale: value[1] };
  } catch {
    return;
  }
}

export async function detectSupportLanguage(
  text: string,
  fallback: string,
  mode: 'initial' | 'switch',
): Promise<string | undefined> {
  if (containsSupportSecret(text) || !/\p{L}/u.test(text))
    return mode === 'initial' ? fallback : undefined;
  if (
    mode === 'switch' &&
    /^(?:hi|hello|hey|thanks|thank you|next|back|repeat|done|continue|all steps)[.!? ]*$/i.test(
      text,
    )
  )
    return;
  const sample = text.replace(/https?:\/\/\S+/gi, '').replace(/[\w.+-]+@[\w.-]+\.[\w.-]+/g, '');
  if (!/\p{L}/u.test(sample)) return mode === 'initial' ? fallback : undefined;
  const deadline = Date.now() + 10_000;
  for (const provider of resolveAiProviders('chat').slice(0, 3)) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    try {
      const result = await chatWithProvider(provider, {
        messages: aiPurposes['support.language'].messages({
          text: sample.slice(0, 2000),
          fallback,
          mode,
        }),
        json: true,
        temperature: 0,
        maxTokens: mode === 'switch' ? 256 : 128,
        timeoutMs: Math.min(4000, remaining),
      });
      const selection = result.json as {
        locale?: unknown;
        requested?: unknown;
        quote?: unknown;
      } | null;
      if (mode === 'switch') {
        if (selection?.requested === false && selection.locale === null) return;
        if (
          selection?.requested !== true ||
          typeof selection.quote !== 'string' ||
          selection.quote.trim().length < 3 ||
          !sample.toLowerCase().includes(selection.quote.trim().toLowerCase())
        )
          throw new Error('invalid_support_language_request');
      }
      const locale = normalizeSupportLocale(selection?.locale);
      if (locale) return locale;
      if ((result.json as { locale?: unknown } | null)?.locale === null)
        return mode === 'initial' ? fallback : undefined;
      throw new Error('invalid_support_language_result');
    } catch {
      /* A language-provider outage must not silently change an existing preference. */
    }
  }
  return undefined;
}

/** Shared initializer for today's visitor-first chats and future bot-first campaigns. First write wins. */
export async function initializeSupportLanguage(
  subject: string,
  first: { speaker: 'user' | 'bot'; text: string; appLocale?: string },
) {
  const [saved] =
    await sql`select locale,app_locale from support_language_preferences where subject_key=${subject}`;
  if (saved?.locale) return String(saved.locale);
  const appLocale = normalizeSupportLocale(first.appLocale ?? saved?.app_locale) ?? 'en';
  const [claimed] =
    await sql`update support_language_preferences set first_speaker=coalesce(first_speaker,${first.speaker}) where subject_key=${subject} returning first_speaker,locale`;
  if (claimed?.locale) return String(claimed.locale);
  if (claimed?.first_speaker !== first.speaker) return appLocale;
  const locale =
    first.speaker === 'bot'
      ? appLocale
      : await detectSupportLanguage(first.text, appLocale, 'initial');
  if (!locale) return appLocale; // A provider outage must not permanently save a guessed language.
  const [row] =
    await sql`update support_language_preferences set locale=coalesce(locale,${normalizeSupportLocale(locale) ?? 'en'}),updated_at=now() where subject_key=${subject} returning locale`;
  return String(row?.locale ?? appLocale);
}
export async function changeSupportLanguage(subject: string, locale: string) {
  const normalized = normalizeSupportLocale(locale);
  if (!normalized) throw new Error('invalid_support_language');
  await sql`update support_language_preferences set locale=${normalized},updated_at=now() where subject_key=${subject}`;
}

const translations = new Map<string, string>();
/** Translate only assistant copy, retaining all route URLs and exact navigation commands. */
export async function localizeSupportReply(text: string, locale: string): Promise<string> {
  if (locale.split('-')[0] === 'en') return text;
  const cacheKey = locale + '\n' + text;
  if (translations.has(cacheKey)) return translations.get(cacheKey)!;
  const urls = text.match(/https?:\/\/\S+/g) ?? [];
  const deadline = Date.now() + 12_000;
  for (const provider of resolveAiProviders('chat').slice(0, 3)) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    try {
      const result = await chatWithProvider(provider, {
        messages: aiPurposes['support.localize'].messages({ text, locale }),
        json: true,
        temperature: 0,
        maxTokens: Math.min(
          provider.id === 'groq' ? config.ai.groqTranslationMaxTokens || 900 : 2500,
          Math.ceil(text.length * 1.1) + 128,
        ),
        timeoutMs: Math.min(6000, remaining),
      });
      const output = (result.json as { text?: unknown } | null)?.text;
      if (
        typeof output !== 'string' ||
        !output.trim() ||
        output.length > 12000 ||
        /<[^>]+>/.test(output)
      )
        continue;
      if (!/[{}]/.test(text) && /[{}]/.test(output)) continue;
      const actual = output.match(/https?:\/\/\S+/g) ?? [];
      if (JSON.stringify(actual) !== JSON.stringify(urls)) continue;
      const commands = ['next', 'back', 'repeat', 'all steps', 'walk me through it', 'human'];
      if (
        commands.some(
          (command) =>
            (text.includes('“' + command + '”') || text.includes('"' + command + '"')) &&
            !output.includes(command),
        )
      )
        continue;
      if (translations.size >= 128) translations.delete(translations.keys().next().value!);
      translations.set(cacheKey, output);
      return output;
    } catch {
      /* Preserve reviewed help if translation is temporarily unavailable. */
    }
  }
  return text;
}
