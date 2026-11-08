/** Shared prompt/validation policy. Exceptions require the same token in source. */
export const PRESERVED_TRANSLATION_TERMS = [
  'iOS',
  'Android',
  'Linux',
  'Windows',
  'macOS',
  'Supabase',
  'Resend',
  'Expo',
  'OpenStreetMap',
  'Nominatim',
  'Apple Maps',
  'Google Maps',
  'ipwho.is',
  'Groq',
  'OpenRouter',
  'Cloudflare',
  'Mistral',
  'Cohere',
  'NVIDIA',
  'Z.ai',
  'bcrypt',
  'ISO',
  'Web app',
  'Webhook',
  'Webhooks',
  'Cookie',
  'Cookies',
  'RSS',
  'IP',
  'Ameria',
  'Ameria Bank',
  'HTTP',
  'HTTPS',
  'HMAC',
  'SHA',
  'iframe',
  'px',
  'Apple',
  'Telegram',
  'LinkedIn',
  'Google',
  'Azure',
  'Crisp',
  'AirPrint',
  'Firefox',
  'Chrome',
  'Edge',
  'App Store',
  'Google Play',
] as const;

const CURRENCY_CODES = new Set(Intl.supportedValuesOf('currency'));

export function sourceTranslationTerms(source: string): Set<string> {
  const normalized = ` ${source.toLowerCase().replace(/[^a-z]+/g, ' ')} `;
  const accepted = new Set(
    PRESERVED_TRANSLATION_TERMS.filter((term) =>
      normalized.includes(` ${term.toLowerCase().replace(/[^a-z]+/g, ' ')} `),
    ).flatMap((term) => term.toLowerCase().match(/[a-z]+/g) ?? []),
  );
  for (const family of [
    ['cookie', 'cookies'],
    ['webhook', 'webhooks'],
  ]) {
    if (family.some((term) => accepted.has(term))) for (const term of family) accepted.add(term);
  }
  if (/\b(?:ISO|country\s+codes?)\b/i.test(source)) {
    for (const code of source.match(/\b[A-Z]{2}\b/g) ?? []) accepted.add(code.toLowerCase());
  }
  if (/\b(?:amount|price|currency|currencies)\b/i.test(source)) {
    for (const code of source.match(/\b[A-Z]{3}\b/g) ?? [])
      if (CURRENCY_CODES.has(code)) accepted.add(code.toLowerCase());
  }
  for (const token of requiredSourceTokens(source)) {
    for (const word of token.toLowerCase().match(/[a-z]+/g) ?? []) accepted.add(word);
  }
  return accepted;
}

/** Literal confirmation inputs are data, even when they look like English prose. */
export function mapConfirmationTokens(source: string, replace: (token: string) => string): string {
  return source.replace(
    /(\btype\s+["'])([A-Za-z0-9_-]+)(["']\s+to confirm\b)/gi,
    (_match, before: string, token: string, after: string) => before + replace(token) + after,
  );
}
export function requiredSourceTokens(source: string): string[] {
  const tokens: string[] = [];
  mapConfirmationTokens(source, (token) => {
    tokens.push(token);
    return token;
  });
  return tokens;
}
