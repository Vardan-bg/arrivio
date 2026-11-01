import { lhref } from '@/lib/i18n/href';
import { monitorRedirectPath } from '@/lib/auth-redirect';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type TextInput } from 'react-native';

import { AuthLinks, AuthScreen, AuthSwitch } from '@/components/auth-screen';
import { Button } from '@/components/button';
import { LegalFooter } from '@/components/legal-footer';
import { SocialAuthButtons } from '@/components/social-auth-buttons';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { useAuth } from '@/contexts/auth';
import { authErrorCodeMessage, authErrorMessage } from '@/lib/auth-utils';
import { router, useLocalSearchParams } from 'expo-router';

export default function OperatorSignInScreen() {
  const { t } = useTranslation();
  const { queueId } = useLocalSearchParams<{ queueId?: string }>();
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const passwordRef = useRef<TextInput | null>(null);
  const operatorHome = queueId
    ? `${lhref('')}/operator/queues/${queueId}`
    : `${lhref('')}/operator`;

  async function handleSignIn() {
    if (loading) return;
    if (!email.trim() || !password.trim()) {
      setError(t('auth.errRequired'));
      return;
    }
    setLoading(true);
    setError(null);
    const { error, profile, monitorQueueId } = await signIn(email, password, 'operator');
    if (error) {
      setError(authErrorMessage(error, t));
      setLoading(false);
      return;
    }
    if (monitorQueueId) {
      router.replace(monitorRedirectPath(monitorQueueId) as any);
    } else if (profile?.is_operator) {
      router.replace(operatorHome as any);
    } else {
      setError(t('role.operatorOnly'));
    }
    setLoading(false);
  }

  return (
    <AuthScreen
      title={t('auth.operatorSignInTitle')}
      subtitle={t('role.operatorSignInHint')}
      back
      footer={<LegalFooter compact />}
    >
      <ThemedInput
        placeholder={t('auth.email')}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        keyboardType="email-address"
        autoComplete="username"
        textContentType="username"
        autoCorrect={false}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => passwordRef.current?.focus()}
      />
      <ThemedInput
        ref={passwordRef}
        placeholder={t('auth.password')}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={() => void handleSignIn()}
      />

      {error ? (
        <ThemedText type="small" themeColor="danger">
          {error}
        </ThemedText>
      ) : null}

      <Button
        title={loading ? t('common.loading') : t('auth.signIn')}
        onPress={handleSignIn}
        loading={loading}
        fullWidth
      />

      <SocialAuthButtons
        redirect={operatorHome}
        disabled={loading}
        onError={(code) => setError(authErrorCodeMessage(code, t))}
      />

      <AuthLinks
        items={[
          {
            label: t('auth.forgotPassword'),
            onPress: () => router.push(lhref('/forgot-password') as any),
          },
        ]}
      />

      <AuthSwitch
        question={t('auth.personalAccount')}
        action={{
          label: t('auth.personalSignIn'),
          onPress: () => router.push(lhref('/sign-in') as any),
        }}
      />
    </AuthScreen>
  );
}
