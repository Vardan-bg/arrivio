/** Shared prompt/validation policy. Exceptions require the same token in source. */
export const PRESERVED_TRANSLATION_TERMS = [
  'Webhook',
  'Webhooks',
  'Cookie',
  'Cookies',
  'RSS',
  'IP',
  'Ameria',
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

export function sourceTranslationTerms(source: string): Set<string> {
  const accepted = new Set(
    PRESERVED_TRANSLATION_TERMS.filter((term) =>
      new RegExp(`(?<![A-Za-z])${term}(?![A-Za-z])`, 'i').test(source),
    ).flatMap((term) => term.toLowerCase().split(' ')),
  );
  for (const family of [
    ['cookie', 'cookies'],
    ['webhook', 'webhooks'],
  ]) {
    if (family.some((term) => accepted.has(term))) for (const term of family) accepted.add(term);
  }
  return accepted;
}
