import { lhref } from '@/lib/i18n/href';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';

import { ConsentCheckbox } from '@/components/consent-checkbox';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { authErrorMessage } from '@/lib/auth-utils';

export default function BusinessRegisterScreen() {
  const { t } = useTranslation();
  const { signUp } = useAuth();
  const { locale } = useLocalSearchParams<{ locale?: string }>();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSignUp() {
    if (!email.trim() || !password.trim()) { setError(t('auth.errRequired')); return; }
    if (!acceptedTerms) { setError(t('auth.errTermsRequired')); return; }
    setLoading(true);
    setError(null);
    const { error } = await signUp(email, password, firstName, lastName, true, false, acceptedTerms);
    if (error) setError(authErrorMessage(error, t));
    else router.replace(`${lhref('')}/owner` as any);
    setLoading(false);
  }

  return (
    <SafeAreaView style={styles.container}>
      <ThemedView style={styles.inner}>
        <Pressable onPress={() => router.back()}>
          <ThemedText type="link">{t('common.back')}</ThemedText>
        </Pressable>

        <ThemedText type="title">{t('role.registerAsOwner')}</ThemedText>
        <ThemedText type="small">{t('role.ownerHint')}</ThemedText>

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

        <Pressable
          style={[styles.button, { opacity: acceptedTerms ? 1 : 0.5 }]}
          onPress={handleSignUp}
          disabled={loading || !acceptedTerms}
        >
          <ThemedText style={styles.buttonText}>{loading ? t('common.loading') : t('role.registerAsOwner')}</ThemedText>
        </Pressable>

        <Pressable onPress={() => router.push(lhref('/owner/sign-in') as any)}>
          <ThemedText type="linkPrimary">{t('auth.signIn')}</ThemedText>
        </Pressable>
      </ThemedView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center' },
  inner: { paddingHorizontal: Spacing.four, gap: Spacing.three },
  button: {
    backgroundColor: '#333',
    padding: Spacing.two,
    borderRadius: 8,
    alignItems: 'center',
  },
  buttonText: { color: '#fff', fontWeight: '600' },
  error: { color: 'red' },
});
