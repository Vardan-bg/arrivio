import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';

import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { Spacing } from '@/constants/theme';
import { confirmPasswordReset } from '@/lib/api/auth';
import { authErrorMessage } from '@/lib/auth-utils';
import { lhref } from '@/lib/i18n/href';

/**
 * Single-use recovery link destination. The token is read from the URL and
 * cleared from the address bar by expo-router's param handling; it is never
 * rendered or logged.
 */
export default function ResetPasswordScreen() {
  const { t } = useTranslation();
  const { token } = useLocalSearchParams<{ token?: string }>();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit() {
    if (!token) {
      setError(t('auth.errInvalidToken'));
      return;
    }
    if (password.length < 6) {
      setError(t('auth.errPasswordTooShort'));
      return;
    }
    if (password !== confirm) {
      setError(t('auth.errPasswordMismatch'));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await confirmPasswordReset(token, password);
      setDone(true);
    } catch (e) {
      setError(authErrorMessage(e, t));
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={styles.container}>
      <ThemedView style={styles.inner}>
        <ThemedText type="title">{t('auth.resetTitle')}</ThemedText>
        {done ? (
          <>
            <ThemedText>{t('auth.resetDone')}</ThemedText>
            <Button
              title={t('auth.backToSignIn')}
              onPress={() => router.replace(lhref('/sign-in') as never)}
            />
          </>
        ) : (
          <>
            <ThemedText type="small" themeColor="textSecondary">
              {t('auth.resetBody')}
            </ThemedText>
            <ThemedInput
              placeholder={t('auth.newPassword')}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoComplete="new-password"
              textContentType="newPassword"
            />
            <ThemedInput
              placeholder={t('auth.confirmPassword')}
              value={confirm}
              onChangeText={setConfirm}
              secureTextEntry
              autoComplete="new-password"
              textContentType="newPassword"
            />
            {error && <ThemedText style={styles.error}>{error}</ThemedText>}
            <Button
              title={loading ? t('common.loading') : t('auth.resetPassword')}
              onPress={handleSubmit}
              loading={loading}
              disabled={loading}
            />
            <ThemedText type="small" themeColor="textSecondary">
              {t('auth.resetExpiry')}
            </ThemedText>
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
