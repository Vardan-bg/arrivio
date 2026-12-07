import { Redirect } from 'expo-router';

import { useAuth } from '@/contexts/auth';
import { useLocale } from '@/contexts/locale';
import { lhref } from '@/lib/i18n/href';

/**
 * URL-free entry point (web `/`, native cold start). It waits for the stored
 * choice / account preference / device language resolution so the first URL is
 * the visitor's language instead of a hardcoded default. Static export renders
 * this as an empty shell (the redirect only happens on the client), which is
 * exactly what `generate-web-seo.mjs` expects from the root document.
 */
export default function Index() {
  const { locale, isLocaleResolved } = useLocale();
  const { isLoading } = useAuth();
  if (!isLocaleResolved || isLoading) return null;
  return <Redirect href={lhref('/', locale) as never} />;
}
