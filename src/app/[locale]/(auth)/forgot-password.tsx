import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';

import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { Spacing } from '@/constants/theme';
import { requestPasswordReset } from '@/lib/api/auth';
import { authErrorMessage } from '@/lib/auth-utils';
import { lhref } from '@/lib/i18n/href';

/** Request a reset link. The response never reveals whether the email exists. */
export default function ForgotPasswordScreen() {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit() {
    if (!email.trim()) {
      setError(t('auth.errRequired'));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await requestPasswordReset(email.trim());
      setSent(true);
    } catch (e) {
      setError(authErrorMessage(e, t));
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={styles.container}>
      <ThemedView style={styles.inner}>
        <ThemedText type="title">{t('auth.forgotTitle')}</ThemedText>
        {sent ? (
          <>
            <ThemedText>{t('auth.forgotSent')}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {t('auth.forgotSentHint')}
            </ThemedText>
            <Button
              title={t('auth.backToSignIn')}
              onPress={() => router.replace(lhref('/sign-in') as never)}
            />
          </>
        ) : (
          <>
            <ThemedText type="small" themeColor="textSecondary">
              {t('auth.forgotBody')}
            </ThemedText>
            <ThemedInput
              placeholder={t('auth.email')}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              autoComplete="email"
              textContentType="emailAddress"
            />
            {error && <ThemedText style={styles.error}>{error}</ThemedText>}
            <Button
              title={loading ? t('common.loading') : t('auth.sendResetLink')}
              onPress={handleSubmit}
              loading={loading}
              disabled={loading}
            />
            <Pressable onPress={() => router.replace(lhref('/sign-in') as never)}>
              <ThemedText type="link">{t('auth.backToSignIn')}</ThemedText>
            </Pressable>
          </>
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
