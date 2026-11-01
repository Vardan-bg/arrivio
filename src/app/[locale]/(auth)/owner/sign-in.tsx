import { lhref } from '@/lib/i18n/href';
import { monitorRedirectPath } from '@/lib/auth-redirect';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type TextInput } from 'react-native';

import { AuthRoleTabs } from '@/components/auth-role-tabs';
import { AuthLinks, AuthScreen, AuthSwitch } from '@/components/auth-screen';
import { Button } from '@/components/button';
import { LegalFooter } from '@/components/legal-footer';
import { SignedInPanel } from '@/components/signed-in-panel';
import { SocialAuthButtons } from '@/components/social-auth-buttons';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { useAuth } from '@/contexts/auth';
import { authErrorCodeMessage, authErrorMessage } from '@/lib/auth-utils';
import { router } from 'expo-router';

export default function BusinessLoginScreen() {
  const { t } = useTranslation();
  const { signIn, user, isLoading } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const passwordRef = useRef<TextInput | null>(null);

  async function handleSignIn() {
    if (loading) return;
    if (!email.trim() || !password.trim()) {
      setError(t('auth.errRequired'));
      return;
    }
    setLoading(true);
    setError(null);
    const { error, monitorQueueId } = await signIn(email, password, 'owner');
    if (error) {
      setError(authErrorMessage(error, t));
      setLoading(false);
      return;
    }
    router.replace(
      (monitorQueueId ? monitorRedirectPath(monitorQueueId) : `${lhref('')}/owner`) as any,
    );
    setLoading(false);
  }

  const tabs = <AuthRoleTabs mode="sign-in" business />;
  const chrome = {
    title: t('role.adminAccess'),
    subtitle: t('role.adminHint'),
    back: true,
    tabs,
    footer: <LegalFooter compact />,
  };

  if (isLoading) {
    return (
      <AuthScreen {...chrome}>
        <ThemedText type="small" themeColor="textSecondary">
          {t('common.loading')}
        </ThemedText>
      </AuthScreen>
    );
  }

  if (user) {
    return (
      <AuthScreen {...chrome}>
        <SignedInPanel business />
      </AuthScreen>
    );
  }

  return (
    <AuthScreen {...chrome}>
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
        redirect={lhref('/owner')}
        disabled={loading}
        onError={(code) => setError(authErrorCodeMessage(code, t))}
      />

      <AuthLinks
        items={[
          {
            label: t('auth.forgotPassword'),
            onPress: () => router.push(lhref('/forgot-password') as any),
          },
          {
            label: t('role.registerAsOwner'),
            onPress: () => router.push(lhref('/owner/register') as any),
          },
        ]}
      />

      <AuthSwitch
        question={t('auth.operatorQuestion')}
        action={{
          label: t('auth.operatorSignIn'),
          onPress: () => router.push(lhref('/operator/sign-in') as any),
        }}
      />
    </AuthScreen>
  );
}
