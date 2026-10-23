import { lhref } from '@/lib/i18n/href';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, type TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { ThemedInput } from '@/components/themed-input';
import { Button } from '@/components/button';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { authErrorMessage } from '@/lib/auth-utils';
import { getQueueById } from '@/lib/api/queues';
import type { Queue as QueueRow } from '@/types/entities';

export default function MonitorSignInScreen() {
  const { t } = useTranslation();
  const { id, printer } = useLocalSearchParams<{ id: string; printer?: string }>();
  const destination = lhref(`/monitor/${id}${printer === '1' ? '/printer' : ''}`);
  const { activeView, monitorQueueId, signIn, refreshProfile } = useAuth();

  const [queue, setQueue] = useState<QueueRow | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [pageLoading, setPageLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const passwordRef = useRef<TextInput | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      setPageLoading(true);
      getQueueById(id).then((q) => {
        setQueue(q);
        setPageLoading(false);
      });
    }, [id]),
  );

  // Already signed in as monitor for this queue → go straight to console
  if (activeView === 'monitor' && monitorQueueId === id) {
    return <Redirect href={destination as any} />;
  }

  async function handleSignIn() {
    if (loading) return;
    if (!email.trim() || !password.trim()) {
      setError(t('auth.errRequired'));
      return;
    }
    const prefix = `qm-${id.slice(0, 8)}`;
    const acceptedEmails = [`${prefix}@attnd.io`, `${prefix}@arrivio.app`];
    if (!acceptedEmails.includes(email.trim().toLowerCase())) {
      setError(t('monitor.queueAccountOnly'));
      return;
    }
    setLoading(true);
    setError(null);
    const { error: signInErr } = await signIn(email.trim(), password.trim());
    if (signInErr) {
      setError(authErrorMessage(signInErr, t));
      setLoading(false);
      return;
    }
    await refreshProfile();
    setLoading(false);
    router.replace(destination as any);
  }

  if (pageLoading) {
    return (
      <SafeAreaView style={styles.container}>
        <ThemedView style={styles.center}>
          <ThemedText>{t('common.loading')}</ThemedText>
        </ThemedView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ThemedView style={styles.form}>
        {queue && (
          <ThemedText type="small" themeColor="textSecondary">
            {t(`queue.modeName.${queue.mode}`)}
          </ThemedText>
        )}
        <ThemedText type="title">
          {queue?.name ? `“${queue.name}”` : t('monitor.signIn')}
        </ThemedText>
        <ThemedText type="small">{t('monitor.signInHint')}</ThemedText>

        <ThemedInput
          label={t('auth.email')}
          accessibilityLabel={t('auth.email')}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => passwordRef.current?.focus()}
        />
        <ThemedInput
          ref={passwordRef}
          label={t('auth.password')}
          accessibilityLabel={t('auth.password')}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          returnKeyType="go"
          onSubmitEditing={() => void handleSignIn()}
        />

        {error && (
          <ThemedText type="small" style={{ color: 'red' }}>
            {error}
          </ThemedText>
        )}

        <Button
          title={loading ? t('common.loading') : t('auth.signIn')}
          onPress={handleSignIn}
          loading={loading}
          disabled={!email.trim() || !password.trim()}
        />
      </ThemedView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center' },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
  },
  form: {
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
    padding: Spacing.four,
    gap: Spacing.three,
    borderRadius: Spacing.three,
    borderWidth: 1,
    borderColor: 'rgba(128,128,128,0.28)',
  },
});
