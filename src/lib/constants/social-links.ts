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

/**
 * Live public profile pages used only for `Organization.sameAs` (entity
 * disambiguation). These are not footer links; add a URL only after the public
 * profile exists, so the structured data never advertises a pending/private page.
 */
export const PROFILE_LINKS = [
  'https://www.crunchbase.com/organization/attnd-io',
  'https://www.indiehackers.com/product/attnd-io',
  'https://www.saashub.com/attnd-io',
  'https://www.g2.com/sellers/attnd-io',
  'https://www.g2.com/products/attnd-io/reviews',
  'https://www.capterra.com/p/10296389/attnd-io',
  'https://www.getapp.com/all-software/a/attnd-io',
  'https://www.softwareadvice.com/product/803699-attnd-io/',
];
