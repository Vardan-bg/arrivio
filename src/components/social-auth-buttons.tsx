import { LoadingIndicator } from '@/components/loading-indicator';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, StyleSheet, View } from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { router } from 'expo-router';

import { SocialProviderIcon } from '@/components/social-provider-icon';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { buildStartUrl, getEnabledProviders, startOAuth, type SocialProvider } from '@/lib/api/oauth';
import { lhref } from '@/lib/i18n/href';

const LABEL_KEYS: Record<SocialProvider, string> = {
  google: 'auth.continueWithGoogle',
  apple: 'auth.continueWithApple',
  telegram: 'auth.continueWithTelegram',
  linkedin: 'auth.continueWithLinkedIn',
};

/**
 * Compact third-party sign-in: one row of icon buttons, so the auth card does
 * not grow three full-width rows. The list comes from the backend (providers
 * without credentials are not rendered and cannot be reached by URL). On web
 * the page navigates to the provider; on native the redirect returns a one-time
 * code that the callback screen exchanges for the session.
 */
export function SocialAuthButtons({
  redirect,
  locale,
  disabled,
  acceptedTerms = false,
  onError,
}: {
  redirect?: string | null;
  locale?: string | null;
  disabled?: boolean;
  /** Registration consent: only a checked box may create a new account. */
  acceptedTerms?: boolean;
  onError?: (code: string) => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [providers, setProviders] = useState<SocialProvider[]>([]);
  const [busy, setBusy] = useState<SocialProvider | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getEnabledProviders().then((list) => {
      if (!cancelled) setProviders(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (providers.length === 0) return null;

  async function handle(provider: SocialProvider) {
    if (disabled || busy) return;
    setBusy(provider);
    try {
      const result = await startOAuth(provider, { redirect, locale, acceptedTerms });
      if (result.status === 'code') {
        router.replace(
          `${lhref('/oauth-callback', locale ?? undefined)}?code=${encodeURIComponent(result.code)}` as never,
        );
        return;
      }
      if (result.status === 'error') onError?.(result.error);
    } catch {
      onError?.('provider_error');
    } finally {
      setBusy(null);
    }
  }

  return (
    <View style={styles.wrap}>
      <ThemedText type="small" themeColor="textSecondary" style={styles.label}>
        {t('auth.orContinueWith')}
      </ThemedText>

      <View style={styles.buttons}>
        {providers.map((provider) => (
          <Pressable
            key={provider}
            accessibilityRole="button"
            accessibilityLabel={t(LABEL_KEYS[provider])}
            accessibilityState={{ disabled: disabled || busy !== null, busy: busy === provider }}
            disabled={disabled || busy !== null}
            href={
              Platform.OS === 'web'
                ? buildStartUrl(provider, { redirect, locale, acceptedTerms })
                : undefined
            }
            rel={Platform.OS === 'web' ? 'nofollow' : undefined}
            onPress={Platform.OS === 'web' ? undefined : () => void handle(provider)}
            style={({ pressed }) => [
              styles.button,
              {
                borderColor: theme.buttonBorder,
                backgroundColor: pressed ? theme.buttonPressedBackground : 'transparent',
                opacity: disabled || (busy && busy !== provider) ? 0.45 : 1,
              },
            ]}
          >
            {busy === provider ? (
              <LoadingIndicator size="small" color={theme.textSecondary} />
            ) : (
              <SocialProviderIcon
                provider={provider}
                size={20}
                color={provider === 'apple' ? theme.text : undefined}
              />
            )}
          </Pressable>
        ))}
      </View>

      <ThemedText type="small" themeColor="textSecondary" style={styles.notice}>
        {t('auth.socialConsent')}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.two, alignItems: 'center' },
  label: { textAlign: 'center' },
  buttons: { flexDirection: 'row', justifyContent: 'center', gap: Spacing.three },
  button: {
    width: 44,
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notice: { textAlign: 'center', maxWidth: 360 },
});
