import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { router, useLocalSearchParams } from 'expo-router';

export default function SignInScreen() {
  const { t } = useTranslation();
  const { signIn } = useAuth();
  const { error: urlError } = useLocalSearchParams<{ error?: string }>();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const errorShown = useRef(false);

  useEffect(() => {
    if (urlError === 'not_invited' && !errorShown.current) {
      errorShown.current = true;
      // Defer setState to avoid cascading render warning
      const id = setTimeout(() => setError(t('queue.manage.inviteNotFound')), 0);
      return () => clearTimeout(id);
    }
  }, [urlError, t]);

  async function handleSignIn() {
    if (!email.trim() || !password.trim()) { setError(t('auth.errRequired')); return; }
    setLoading(true);
    setError(null);
    const { error } = await signIn(email, password);
    if (error) setError(error.message);
    else router.replace('/(app)' as any);
    setLoading(false);
  }

  return (
    <SafeAreaView style={styles.container}>
      <ThemedView style={styles.inner}>
        <ThemedText type="title">{t('auth.signIn')}</ThemedText>

        <ThemedInput
          style={styles.input}
          placeholder={t('auth.email')}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
        />
        <ThemedInput
          style={styles.input}
          placeholder={t('auth.password')}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
        />

        {error && <ThemedText style={styles.error}>{error}</ThemedText>}

        <Pressable style={styles.button} onPress={handleSignIn} disabled={loading}>
          <ThemedText style={styles.buttonText}>{loading ? t('common.loading') : t('auth.signIn')}</ThemedText>
        </Pressable>

        <Pressable onPress={() => router.push('/(auth)/sign-up' as any)}>
          <ThemedText type="link">{t('auth.signUp')}</ThemedText>
        </Pressable>

        <ThemedText type="small" style={styles.adminText}>
          {t('role.adminAccessQuestion')}
          <ThemedText type="linkPrimary" onPress={() => router.push('/(auth)/business/login' as any)}>
            {' '}{t('role.adminAccess')}
          </ThemedText>
        </ThemedText>
      </ThemedView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center' },
  inner: { paddingHorizontal: Spacing.four, gap: Spacing.three },
  input: {
    borderWidth: 1,
    borderColor: '#ccc',
    borderRadius: 8,
    padding: Spacing.two,
    fontSize: 16,
  },
  button: {
    backgroundColor: '#333',
    padding: Spacing.two,
    borderRadius: 8,
    alignItems: 'center',
  },
  buttonText: { color: '#fff', fontWeight: '600' },
  error: { color: 'red' },
  adminText: { marginTop: Spacing.three, textAlign: 'center' },
});
