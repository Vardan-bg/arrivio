import { useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import { checkQueueInvitation, redeemInvitation } from '@/lib/api/invitations';

export default function OperatorSignInPage() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { id, email: urlEmail, error: urlError, token: urlToken } = useLocalSearchParams<{ id: string; email?: string; error?: string; token?: string }>();
  const { signIn, refreshProfile } = useAuth();

  const [email, setEmail] = useState(urlEmail ?? '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(
    urlError === 'not_invited' ? t('queue.manage.inviteNotFound') : null,
  );
  const [submitting, setSubmitting] = useState(false);

  async function handleSignIn() {
    if (!email || !password) { setError(t('auth.errRequired')); return; }
    setError(null);
    setSubmitting(true);

    const { error: err } = await signIn(email, password);
    if (err) { setError(err.message); setSubmitting(false); return; }
    setSubmitting(false);

    const ok = await checkQueueInvitation(email, id);
    if (!ok) {
      router.replace(`/queues/${id}/operator/sign-in?email=${encodeURIComponent(email)}&error=not_invited`);
      return;
    }

    if (urlToken) await redeemInvitation(urlToken);
    await refreshProfile();
    router.replace(('/(app)/operator/queues/' + id) as any);
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ title: t('common.appName'), headerShown: false }} />
      <ThemedView style={styles.form}>
        <ThemedText type="title">{t('common.appName')}</ThemedText>
        <ThemedText>{t('auth.signIn')}</ThemedText>
        <ThemedInput value={email} onChangeText={setEmail} placeholder={t('auth.email')} keyboardType="email-address" autoCapitalize="none" />
        <ThemedInput value={password} onChangeText={setPassword} placeholder={t('auth.password')} secureTextEntry />
        {error && <ThemedText style={{ color: 'red' }}>{error}</ThemedText>}
        <Pressable style={[styles.btn, submitting && { opacity: 0.5 }]} onPress={handleSignIn} disabled={submitting}>
          <ThemedText style={styles.btnText}>{submitting ? t('common.loading') : t('auth.signIn')}</ThemedText>
        </Pressable>
      </ThemedView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  form: { flex: 1, justifyContent: 'center', padding: Spacing.four, gap: Spacing.two },
  btn: { backgroundColor: '#333', padding: Spacing.two, borderRadius: 8, alignItems: 'center' },
  btnText: { color: '#fff', fontWeight: '600' },
});
