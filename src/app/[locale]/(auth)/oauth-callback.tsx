import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { authErrorCodeMessage, authErrorMessage } from '@/lib/auth-utils';
import { monitorRedirectPath, safeRedirectPath } from '@/lib/auth-redirect';
import { lhref } from '@/lib/i18n/href';

/**
 * Landing point of a social sign-in (web and native). The provider callback
 * sends a one-time `code`, which is exchanged for the session here — the token
 * never travels through a URL.
 */
export default function OAuthCallbackScreen() {
  const { t } = useTranslation();
  const { completeOAuth } = useAuth();
  const params = useLocalSearchParams<{ code?: string; error?: string }>();
  const [error, setError] = useState<string | null>(null);
  const handled = useRef(false);
  const missingAccount = params.error === 'terms_required';

  useEffect(() => {
    if (handled.current) return;
    handled.current = true;
    void (async () => {
      if (params.error) {
        setError(
          missingAccount
            ? t('auth.socialAccountMissing')
            : authErrorCodeMessage(params.error, t),
        );
        return;
      }
      if (!params.code) {
        setError(t('auth.errOauthExpired'));
        return;
      }
      const result = await completeOAuth(params.code);
      if (result.error) {
        setError(authErrorMessage(result.error, t));
        return;
      }
      const target = result.monitorQueueId
        ? monitorRedirectPath(result.monitorQueueId, result.redirect)
        : (safeRedirectPath(result.redirect) ?? lhref('/'));
      router.replace(target as never);
    })();
  }, [completeOAuth, missingAccount, params.code, params.error, t]);

  return (
    <SafeAreaView style={styles.container}>
      <ThemedView style={styles.inner}>
        <ThemedText type="title">{t('auth.oauthCallbackTitle')}</ThemedText>
        {error ? (
          <>
            <ThemedText type="small" style={styles.error}>
              {error}
            </ThemedText>
            <Button
              title={missingAccount ? t('auth.signUp') : t('auth.backToSignIn')}
              href={lhref(missingAccount ? '/sign-up' : '/sign-in')}
              replace
            />
          </>
        ) : (
          <ThemedText type="small" themeColor="textSecondary">
            {t('auth.oauthCallbackBody')}
          </ThemedText>
        )}
      </ThemedView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center' },
  inner: {
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
    padding: Spacing.four,
    gap: Spacing.three,
    borderRadius: Spacing.three,
    borderWidth: 1,
    borderColor: 'rgba(128,128,128,0.28)',
  },
  error: { color: 'red' },
});
