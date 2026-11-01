import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

import { SocialProviderIcon } from '@/components/social-provider-icon';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { getEnabledProviders, startOAuth, type SocialProvider } from '@/lib/api/oauth';
import { lhref } from '@/lib/i18n/href';

const LABEL_KEYS: Record<SocialProvider, string> = {
  google: 'auth.continueWithGoogle',
  apple: 'auth.continueWithApple',
  telegram: 'auth.continueWithTelegram',
  linkedin: 'auth.continueWithLinkedIn',
};

/**
 * Third-party sign-in buttons. The list comes from the backend, so a provider
 * with no credentials configured is simply not rendered (and cannot be reached
 * by a hand-made URL either). On web the page navigates to the provider; on
 * native the redirect returns a one-time code that the callback screen
 * exchanges for the session.
 */
export function SocialAuthButtons({
  redirect,
  locale,
  disabled,
  onError,
}: {
  redirect?: string | null;
  locale?: string | null;
  disabled?: boolean;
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
      const result = await startOAuth(provider, { redirect, locale });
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
      <View style={styles.divider}>
        <View style={[styles.line, { backgroundColor: theme.border }]} />
        <ThemedText type="small" themeColor="textSecondary">
          {t('auth.orContinueWith')}
        </ThemedText>
        <View style={[styles.line, { backgroundColor: theme.border }]} />
      </View>

      <View style={styles.buttons}>
        {providers.map((provider) => (
          <Pressable
            key={provider}
            accessibilityRole="button"
            accessibilityLabel={t(LABEL_KEYS[provider])}
            accessibilityState={{ disabled: disabled || busy !== null, busy: busy === provider }}
            disabled={disabled || busy !== null}
            onPress={() => void handle(provider)}
            style={({ pressed }) => [
              styles.button,
              {
                borderColor: theme.buttonBorder,
                backgroundColor: pressed ? theme.buttonPressedBackground : 'transparent',
                opacity: disabled || (busy && busy !== provider) ? 0.5 : 1,
              },
            ]}
          >
            <SocialProviderIcon
              provider={provider}
              color={provider === 'apple' ? theme.text : undefined}
            />
            <ThemedText type="default">{t(LABEL_KEYS[provider])}</ThemedText>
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
  wrap: { gap: Spacing.two },
  divider: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  line: { flex: 1, height: 1 },
  buttons: { gap: Spacing.two },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
    minHeight: 44,
  },
  notice: { textAlign: 'center' },
});
