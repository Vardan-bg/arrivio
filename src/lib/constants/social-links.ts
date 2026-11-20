/**
 * Public social profiles. Kept as build-time env values because the accounts
 * are created/managed outside the repository; an empty value simply omits the
 * link and the Organization `sameAs` entry instead of publishing a dead URL.
 */
function resolve(value: string | undefined): string {
  const trimmed = value?.trim();
  return trimmed && /^https?:\/\//i.test(trimmed) ? trimmed : '';
}

export const LINKEDIN_URL = resolve(process.env.EXPO_PUBLIC_LINKEDIN_URL);
export const TELEGRAM_URL = resolve(process.env.EXPO_PUBLIC_TELEGRAM_URL);

export const SOCIAL_LINKS = [
  { id: 'linkedin', url: LINKEDIN_URL },
  { id: 'telegram', url: TELEGRAM_URL },
].filter((link) => link.url);
