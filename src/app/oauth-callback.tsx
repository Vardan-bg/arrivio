import { Redirect, useLocalSearchParams } from 'expo-router';
import { Fragment } from 'react';

import { NoIndexHead } from '@/components/no-index-head';
import { lhref } from '@/lib/i18n/href';

/**
 * Native deep-link entry: when the OS reopens the app with
 * `attndio://oauth-callback?code=…` (for example after the auth session lost
 * focus), forward it into the locale tree where the exchange happens. The
 * in-app `openAuthSessionAsync` result path normally handles this without a
 * deep link. Never indexable — it carries a one-time credential.
 */
export default function OAuthDeepLinkScreen() {
  const params = useLocalSearchParams<{ code?: string; error?: string }>();
  const query: string[] = [];
  if (params.code) query.push(`code=${encodeURIComponent(params.code)}`);
  if (params.error) query.push(`error=${encodeURIComponent(params.error)}`);
  const suffix = query.length > 0 ? `?${query.join('&')}` : '';
  return (
    <Fragment>
      <NoIndexHead />
      <Redirect href={`${lhref('/oauth-callback')}${suffix}` as never} />
    </Fragment>
  );
}
