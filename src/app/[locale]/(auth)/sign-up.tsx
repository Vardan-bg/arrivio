import { lhref } from '@/lib/i18n/href';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';

import { ConsentCheckbox } from '@/components/consent-checkbox';
import { SocialAuthButtons } from '@/components/social-auth-buttons';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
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
    const { error } = await signUp(email, password, firstName, lastName, false, false, acceptedTerms);
    if (error) setError(authErrorMessage(error, t));
    else router.replace((safeRedirectPath(redirect) ?? lhref('/')) as any);
    setLoading(false);
  }

  return (
    <SafeAreaView style={styles.container}>
      <ThemedView style={styles.inner}>
        <ThemedText type="title">{t('auth.signUp')}</ThemedText>

        <ThemedInput
          placeholder={t('common.firstName') ?? 'First name'}
          value={firstName}
          onChangeText={setFirstName}
        />
        <ThemedInput
          placeholder={t('common.lastName') ?? 'Last name'}
          value={lastName}
          onChangeText={setLastName}
        />
        <ThemedInput
          placeholder={t('auth.email')}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
        />
        <ThemedInput
          placeholder={t('auth.password')}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
        />

        <ConsentCheckbox
          value={acceptedTerms}
          onChange={setAcceptedTerms}
          disabled={loading}
          locale={locale}
        />

        {error && <ThemedText style={styles.error}>{error}</ThemedText>}

        <Button
          title={loading ? t('common.loading') : t('auth.signUp')}
          onPress={handleSignUp}
          loading={loading}
          disabled={loading || !acceptedTerms}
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

        <ThemedText type="small" style={styles.businessText}>
          {t('role.runningBusiness')}
          <ThemedText type="linkPrimary" onPress={() => router.push(lhref('/owner/register') as any)}>
            {' '}
            {t('role.registerAsOwner')}
          </ThemedText>
        </ThemedText>
      </ThemedView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center' },
  inner: { paddingHorizontal: Spacing.four, gap: Spacing.three },
  error: { color: 'red' },
  businessText: { marginTop: Spacing.three, textAlign: 'center' },
});
