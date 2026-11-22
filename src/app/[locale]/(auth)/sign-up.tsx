import { lhref } from '@/lib/i18n/href';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { router, useLocalSearchParams } from 'expo-router';

import { AuthRoleTabs } from '@/components/auth-role-tabs';
import { AuthScreen, AuthSwitch } from '@/components/auth-screen';
import { Button } from '@/components/button';
import { ConsentCheckbox } from '@/components/consent-checkbox';
import { LegalFooter } from '@/components/legal-footer';
import { SignedInPanel } from '@/components/signed-in-panel';
import { SocialAuthButtons } from '@/components/social-auth-buttons';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { useAuth } from '@/contexts/auth';
import { safeRedirectPath } from '@/lib/auth-redirect';
import { authErrorCodeMessage, authErrorMessage } from '@/lib/auth-utils';

export default function SignUpScreen() {
  const { t } = useTranslation();
  const { signUp, user, isLoading } = useAuth();
  const { redirect, locale } = useLocalSearchParams<{ redirect?: string; locale?: string }>();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSignUp() {
    if (!email.trim() || !password.trim()) {
      setError(t('auth.errRequired'));
      return;
    }
    if (!acceptedTerms) {
      setError(t('auth.errTermsRequired'));
      return;
    }
    setLoading(true);
    setError(null);
    const { error } = await signUp(
      email,
      password,
      firstName,
      lastName,
      false,
      false,
      acceptedTerms,
    );
    if (error) setError(authErrorMessage(error, t));
    else router.replace((safeRedirectPath(redirect) ?? lhref('/')) as any);
    setLoading(false);
  }

  const tabs = <AuthRoleTabs mode="sign-up" business={false} redirect={redirect} />;
  const chrome = {
    title: t('auth.signUp'),
    subtitle: t('auth.signUpSubtitle'),
    tabs,
    footer: <LegalFooter locale={locale} compact />,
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
        <SignedInPanel business={false} />
      </AuthScreen>
    );
  }

  return (
    <AuthScreen {...chrome}>
      <ThemedInput
        placeholder={t('common.firstName')}
        value={firstName}
        onChangeText={setFirstName}
        autoComplete="given-name"
        textContentType="givenName"
      />
      <ThemedInput
        placeholder={t('common.lastName')}
        value={lastName}
        onChangeText={setLastName}
        autoComplete="family-name"
        textContentType="familyName"
      />
      <ThemedInput
        placeholder={t('auth.email')}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        keyboardType="email-address"
        autoComplete="email"
        textContentType="emailAddress"
        autoCorrect={false}
      />
      <ThemedInput
        placeholder={t('auth.password')}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="new-password"
        textContentType="newPassword"
      />

      <ConsentCheckbox
        value={acceptedTerms}
        onChange={setAcceptedTerms}
        disabled={loading}
        locale={locale}
      />

      {error ? (
        <ThemedText type="small" themeColor="danger">
          {error}
        </ThemedText>
      ) : null}

      <Button
        title={loading ? t('common.loading') : t('auth.signUp')}
        onPress={handleSignUp}
        loading={loading}
        disabled={loading || !acceptedTerms}
        fullWidth
      />

      {acceptedTerms ? (
        <SocialAuthButtons
          redirect={redirect}
          locale={locale}
          disabled={loading}
          acceptedTerms
          onError={(code) => setError(authErrorCodeMessage(code, t))}
        />
      ) : (
        <ThemedText type="small" themeColor="textSecondary" style={{ textAlign: 'center' }}>
          {t('auth.socialSignUpHint')}
        </ThemedText>
      )}

      <AuthSwitch
        question={t('auth.haveAccount')}
        action={{
          label: t('auth.signIn'),
          href: `${lhref('/sign-in')}${redirect ? `?redirect=${encodeURIComponent(String(redirect))}` : ''}`,
        }}
      />
    </AuthScreen>
  );
}
