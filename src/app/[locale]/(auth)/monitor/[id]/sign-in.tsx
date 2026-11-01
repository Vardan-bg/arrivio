import { lhref } from '@/lib/i18n/href';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type TextInput } from 'react-native';
import { Redirect, router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { AuthScreen } from '@/components/auth-screen';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/button';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { authErrorMessage } from '@/lib/auth-utils';
import { monitorEmailMatchesQueue, monitorRedirectPath } from '@/lib/auth-redirect';
import { getQueueById } from '@/lib/api/queues';
import type { Queue as QueueRow } from '@/types/entities';

export default function MonitorSignInScreen() {
  const { t } = useTranslation();
  const { id, printer } = useLocalSearchParams<{ id: string; printer?: string }>();
  const destination = lhref(`/monitor/${id}${printer === '1' ? '/printer' : ''}`);
  const { monitorQueueId, user, signIn } = useAuth();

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

  // Only a verified queue binding can admit or redirect an existing account.
  if (user && monitorQueueId) {
    return <Redirect href={monitorRedirectPath(monitorQueueId, destination) as any} />;
  }

  async function handleSignIn() {
    if (loading) return;
    if (!email.trim() || !password.trim()) {
      setError(t('auth.errRequired'));
      return;
    }
    if (!monitorEmailMatchesQueue(email, id)) {
      setError(t('monitor.queueAccountOnly'));
      return;
    }
    setLoading(true);
    setError(null);
    const { error: signInErr, monitorQueueId } = await signIn(email.trim(), password.trim());
    if (signInErr) {
      setError(authErrorMessage(signInErr, t));
      setLoading(false);
      return;
    }
    setLoading(false);
    if (!monitorQueueId) {
      setError(t('monitor.queueAccountOnly'));
      return;
    }
    router.replace(monitorRedirectPath(monitorQueueId, destination) as any);
  }

  if (pageLoading) {
    return (
      <AuthScreen title={t('monitor.signIn')} compact>
        <ThemedText type="small" themeColor="textSecondary">
          {t('common.loading')}
        </ThemedText>
      </AuthScreen>
    );
  }

  return (
    <AuthScreen
      title={queue?.name ? `“${queue.name}”` : t('monitor.signIn')}
      subtitle={t('monitor.signInHint')}
      compact
    >
      {queue ? (
        <ThemedText type="small" themeColor="textSecondary">
          {t(`queue.modeName.${queue.mode}`)}
        </ThemedText>
      ) : null}

      <ThemedInput
        label={t('auth.email')}
        accessibilityLabel={t('auth.email')}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        keyboardType="email-address"
        autoComplete="username"
        textContentType="username"
        autoCorrect={false}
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
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={() => void handleSignIn()}
      />

      {error ? (
        <ThemedText type="small" themeColor="danger">
          {error}
        </ThemedText>
      ) : null}

      <Button
        title={loading ? t('common.loading') : t('auth.signIn')}
        onPress={handleSignIn}
        loading={loading}
        disabled={!email.trim() || !password.trim()}
        fullWidth
      />

      <ThemedText type="small" themeColor="textSecondary" style={{ marginTop: Spacing.one }}>
        {t('monitor.queueAccountOnly')}
      </ThemedText>
    </AuthScreen>
  );
}
