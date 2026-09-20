import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { router } from 'expo-router';

export default function BusinessLoginScreen() {
  const { t } = useTranslation();
  const { signIn, refreshProfile } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSignIn() {
    if (!email.trim() || !password.trim()) { setError(t('auth.errRequired')); return; }
    setLoading(true);
    setError(null);
    const { error } = await signIn(email, password);
    if (error) { setError(error.message); setLoading(false); return; }
    await new Promise((r) => setTimeout(r, 100));
    await refreshProfile();
    router.replace('/(app)/owner' as any);
    setLoading(false);
  }

  return (
    <SafeAreaView style={styles.container}>
      <ThemedView style={styles.inner}>
        <Pressable onPress={() => router.back()}>
          <ThemedText type="link">{t('common.back')}</ThemedText>
        </Pressable>

        <ThemedText type="title">{t('role.adminAccess')}</ThemedText>
        <ThemedText type="small">{t('role.adminHint')}</ThemedText>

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

        <Pressable onPress={() => router.push('/(auth)/owner/register' as any)}>
          <ThemedText type="linkPrimary">{t('role.registerAsOwner')}</ThemedText>
        </Pressable>
      </ThemedView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center' },
  inner: { paddingHorizontal: Spacing.four, gap: Spacing.three },
  input: {
    borderWidth: 1,
    borderColor: 'rgba(128,128,128,0.45)',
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
});
