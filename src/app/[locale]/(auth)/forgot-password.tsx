import { Pressable } from '@/components/ui/pressable';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { } from 'react-native';

import { AuthScreen } from '@/components/auth-screen';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/button';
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
    <AuthScreen title={t('auth.forgotTitle')} subtitle={t('auth.forgotBody')}>
      {sent ? (
        <>
          <ThemedText>{t('auth.forgotSent')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('auth.forgotSentHint')}
          </ThemedText>
          <Button
            title={t('auth.backToSignIn')}
            href={lhref('/sign-in')} replace
            fullWidth
          />
        </>
      ) : (
        <>
          <ThemedInput
            placeholder={t('auth.email')}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
            textContentType="emailAddress"
            autoCorrect={false}
            returnKeyType="go"
            onSubmitEditing={() => void handleSubmit()}
          />
          {error ? (
            <ThemedText type="small" themeColor="danger">
              {error}
            </ThemedText>
          ) : null}
          <Button
            title={loading ? t('common.loading') : t('auth.sendResetLink')}
            onPress={handleSubmit}
            loading={loading}
            disabled={loading}
            fullWidth
          />
          <Pressable href={lhref('/sign-in')} replace>
            <ThemedText type="link">{t('auth.backToSignIn')}</ThemedText>
          </Pressable>
        </>
      )}
    </AuthScreen>
  );
}
