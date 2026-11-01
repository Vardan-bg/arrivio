import { lhref } from '@/lib/i18n/href';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { AuthScreen } from '@/components/auth-screen';
import { Button } from '@/components/button';
import { ConsentCheckbox } from '@/components/consent-checkbox';
import { SocialAuthButtons } from '@/components/social-auth-buttons';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { safeRedirectPath } from '@/lib/auth-redirect';
import { authErrorCodeMessage, authErrorMessage } from '@/lib/auth-utils';

export default function SignUpScreen() {
  const { t } = useTranslation();
  const { signUp } = useAuth();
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

  return (
    <AuthScreen title={t('auth.signUp')} subtitle={t('auth.signUpSubtitle')}>
      <ThemedInput
        label={t('common.firstName')}
        placeholder={t('common.firstName')}
        value={firstName}
        onChangeText={setFirstName}
        autoComplete="given-name"
        textContentType="givenName"
      />
      <ThemedInput
        label={t('common.lastName')}
        placeholder={t('common.lastName')}
        value={lastName}
        onChangeText={setLastName}
        autoComplete="family-name"
        textContentType="familyName"
      />
      <ThemedInput
        label={t('auth.email')}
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
        label={t('auth.password')}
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

      <SocialAuthButtons
        redirect={redirect}
        locale={locale}
        disabled={loading || !acceptedTerms}
        onError={(code) =>
          setError(acceptedTerms ? authErrorCodeMessage(code, t) : t('auth.errTermsRequired'))
        }
      />

      <Pressable
        onPress={() =>
          router.push(
            `${lhref('/sign-in')}${redirect ? `?redirect=${encodeURIComponent(String(redirect))}` : ''}` as any,
          )
        }
      >
        <ThemedText type="link">{t('auth.signIn')}</ThemedText>
      </Pressable>

      <ThemedText type="small" style={styles.businessText} themeColor="textSecondary">
        {t('role.runningBusiness')}
        <ThemedText
          type="linkPrimary"
          onPress={() => router.push(lhref('/owner/register') as any)}
        >
          {' '}
          {t('role.registerAsOwner')}
        </ThemedText>
      </ThemedText>
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  businessText: { marginTop: Spacing.one, textAlign: 'center' },
});
