import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { router, useLocalSearchParams } from 'expo-router';

import { AuthScreen } from '@/components/auth-screen';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/button';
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
    <AuthScreen title={t('auth.resetTitle')} subtitle={t('auth.resetBody')}>
      {done ? (
        <>
          <ThemedText>{t('auth.resetDone')}</ThemedText>
          <Button
            title={t('auth.backToSignIn')}
            onPress={() => router.replace(lhref('/sign-in') as never)}
            fullWidth
          />
        </>
      ) : (
        <>
          <ThemedInput
            label={t('auth.newPassword')}
            placeholder={t('auth.newPassword')}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete="new-password"
            textContentType="newPassword"
          />
          <ThemedInput
            label={t('auth.confirmPassword')}
            placeholder={t('auth.confirmPassword')}
            value={confirm}
            onChangeText={setConfirm}
            secureTextEntry
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="go"
            onSubmitEditing={() => void handleSubmit()}
          />
          {error ? (
            <ThemedText type="small" themeColor="danger">
              {error}
            </ThemedText>
          ) : null}
          <Button
            title={loading ? t('common.loading') : t('auth.resetPassword')}
            onPress={handleSubmit}
            loading={loading}
            disabled={loading}
            fullWidth
          />
          <ThemedText type="small" themeColor="textSecondary">
            {t('auth.resetExpiry')}
          </ThemedText>
        </>
      )}
    </AuthScreen>
  );
}
