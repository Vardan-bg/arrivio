import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { ThemedInput } from '@/components/themed-input';
import { Button } from '@/components/button';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { getQueueById } from '@/lib/api/queues';
import type { Tables } from '@/types/database';

type QueueRow = Tables<'queues'>;

export default function MonitorSignInScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { activeView, monitorQueueId, signIn, refreshProfile } = useAuth();

  const [queue, setQueue] = useState<QueueRow | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [pageLoading, setPageLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      setPageLoading(true);
      getQueueById(id).then((q) => {
        setQueue(q);
        setPageLoading(false);
      });
    }, [id])
  );

  // Already signed in as monitor for this queue → go straight to console
  if (activeView === 'monitor' && monitorQueueId === id) {
    return <Redirect href={`/(app)/monitor/${id}` as any} />;
  }

  async function handleSignIn() {
    if (!email.trim() || !password.trim()) { setError(t('auth.errRequired')); return; }
    setLoading(true);
    setError(null);
    const { error: signInErr } = await signIn(email.trim(), password.trim());
    if (signInErr) { setError(signInErr.message); setLoading(false); return; }
    await refreshProfile();
    setLoading(false);
    router.replace(`/(app)/monitor/${id}` as any);
  }

  if (pageLoading) {
    return (
      <SafeAreaView style={styles.container}>
        <ThemedView style={styles.center}><ThemedText>{t('common.loading')}</ThemedText></ThemedView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ThemedView style={styles.form}>
        <ThemedText type="title">{queue?.name ?? t('monitor.signIn')}</ThemedText>
        <ThemedText type="small">{t('monitor.useCredentials')}</ThemedText>

        <ThemedInput
          label={t('auth.email')}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
        />
        <ThemedInput
          label={t('auth.password')}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
        />

        {error && <ThemedText type="small" style={{ color: 'red' }}>{error}</ThemedText>}

        <Button title={loading ? t('common.loading') : t('auth.signIn')} onPress={handleSignIn} loading={loading} disabled={!email.trim() || !password.trim()} />
      </ThemedView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.three, padding: Spacing.four },
  form: { padding: Spacing.four, gap: Spacing.three },
});
