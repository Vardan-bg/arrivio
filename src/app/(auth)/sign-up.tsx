import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';

import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';

export default function SignUpScreen() {
  const { t } = useTranslation();
  const { signUp } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSignUp() {
    if (!email.trim() || !password.trim()) { setError(t('auth.errRequired')); return; }
    setLoading(true);
    setError(null);
    const { error } = await signUp(email, password, firstName, lastName);
    if (error) setError(error.message);
    else router.replace('/(app)' as any);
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

        {error && <ThemedText style={styles.error}>{error}</ThemedText>}

        <Pressable style={styles.button} onPress={handleSignUp} disabled={loading}>
          <ThemedText style={styles.buttonText}>{loading ? t('common.loading') : t('auth.signUp')}</ThemedText>
        </Pressable>

        <Pressable onPress={() => router.push('/(auth)/sign-in' as any)}>
          <ThemedText type="link">{t('auth.signIn')}</ThemedText>
        </Pressable>

        <ThemedText type="small" style={styles.businessText}>
          {t('role.runningBusiness')}
          <ThemedText type="linkPrimary" onPress={() => router.push('/(auth)/business/register' as any)}>
            {' '}{t('role.registerAsOwner')}
          </ThemedText>
        </ThemedText>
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
  businessText: { marginTop: Spacing.three, textAlign: 'center' },
});
