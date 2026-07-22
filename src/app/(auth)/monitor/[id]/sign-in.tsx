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

  // Already signed in as monitor for this queue → go straight to console
  if (activeView === 'monitor' && monitorQueueId === id) {
    return <Redirect href={`/(app)/monitor/${id}` as any} />;
  }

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

  async function handleSignIn() {
    if (!email.trim() || !password.trim()) { setError(t('auth.errRequired')); return; }
    setLoading(true);
    setError(null);
    const { error: signInErr } = await signIn(email.trim(), password.trim());
    if (signInErr) {
      setError(signInErr.message);
      setLoading(false);
    } else {
      await new Promise((r) => setTimeout(r, 100));
      await refreshProfile();
      router.replace(`/(app)/monitor/${id}` as any);
    }
  }

  if (pageLoading) {
    return (
      <SafeAreaView style={styles.container}>
        <ThemedView style={styles.center}><ThemedText>{t('common.loading')}</ThemedText></ThemedView>
      </SafeAreaView>
    );
  }

  if (!queue) {
    return (
      <SafeAreaView style={styles.container}>
        <ThemedView style={styles.center}><ThemedText>{t('common.notFound')}</ThemedText></ThemedView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ThemedView style={styles.body}>
        <ThemedText type="title">{queue.name}</ThemedText>
        <ThemedText>{t('monitor.signInHint')}</ThemedText>

        {error && <ThemedText style={styles.error}>{error}</ThemedText>}

        <ThemedText type="small">{t('auth.email')}</ThemedText>
        <ThemedInput value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" />

        <ThemedText type="small">{t('auth.password')}</ThemedText>
        <ThemedInput value={password} onChangeText={setPassword} secureTextEntry />

        <Button title={loading ? t('common.loading') : t('auth.signIn')} onPress={handleSignIn} loading={loading} />
      </ThemedView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  body: { flex: 1, padding: Spacing.four, gap: Spacing.two, justifyContent: 'center' },
  error: { color: 'red', textAlign: 'center' },
});
