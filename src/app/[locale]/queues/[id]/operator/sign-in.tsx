import { NoIndexHead } from '@/components/no-index-head';
import { lhref } from '@/lib/i18n/href';
import { monitorRedirectPath } from '@/lib/auth-redirect';
import { useRef, useState } from 'react';
import { StyleSheet, type TextInput } from 'react-native';
import { useTranslation } from 'react-i18next';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import { authErrorMessage } from '@/lib/auth-utils';
import { checkQueueInvitation, redeemInvitation } from '@/lib/api/invitations';
import { getMyOperatorQueues } from '@/lib/api/queues';

export default function OperatorSignInPage() {
  const { t } = useTranslation();
  const theme = useTheme();
  const {
    id,
    email: urlEmail,
    error: urlError,
    token: urlToken,
  } = useLocalSearchParams<{ id: string; email?: string; error?: string; token?: string }>();
  const { signIn, refreshProfile } = useAuth();

  const [email, setEmail] = useState(urlEmail ?? '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(
    urlError === 'not_invited' ? t('queue.manage.inviteNotFound') : null,
  );
  const [submitting, setSubmitting] = useState(false);
  const passwordRef = useRef<TextInput | null>(null);

  async function handleSignIn() {
    if (submitting) return;
    if (!email.trim() || !password.trim()) {
      setError(t('auth.errRequired'));
      return;
    }
    setError(null);
    setSubmitting(true);

    try {
      const { error: err, monitorQueueId } = await signIn(
        email.trim(),
        password.trim(),
        'operator',
      );
      if (err) {
        setError(authErrorMessage(err, t));
        return;
      }
      if (monitorQueueId) {
        router.replace(monitorRedirectPath(monitorQueueId) as any);
        return;
      }

      let assignedQueues = await getMyOperatorQueues();
      if (!assignedQueues.some((queue) => queue.id === id)) {
        if (!urlToken || !(await checkQueueInvitation(email.trim(), id))) {
          setError(t('queue.manage.inviteNotFound'));
          return;
        }
        await redeemInvitation(urlToken);
        await refreshProfile();
        assignedQueues = await getMyOperatorQueues();
      }

      if (!assignedQueues.some((queue) => queue.id === id)) {
        setError(t('queue.manage.inviteNotFound'));
        return;
      }
      router.replace(`${lhref('')}/operator/queues/${id}` as any);
    } catch {
      setError(t('common.error'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.backgroundElement }]}>
      <NoIndexHead />
      <Stack.Screen options={{ title: t('common.appName'), headerShown: false }} />
      <ThemedView style={styles.form}>
        <ThemedText type="title">{t('common.appName')}</ThemedText>
        <ThemedText>{t('auth.signIn')}</ThemedText>
        <ThemedInput
          value={email}
          onChangeText={setEmail}
          placeholder={t('auth.email')}
          keyboardType="email-address"
          autoCapitalize="none"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => passwordRef.current?.focus()}
        />
        <ThemedInput
          ref={passwordRef}
          value={password}
          onChangeText={setPassword}
          placeholder={t('auth.password')}
          secureTextEntry
          returnKeyType="go"
          onSubmitEditing={() => void handleSignIn()}
        />
        {error && <ThemedText style={{ color: 'red' }}>{error}</ThemedText>}
        <Button
          title={submitting ? t('common.loading') : t('auth.signIn')}
          onPress={handleSignIn}
          loading={submitting}
        />
      </ThemedView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  form: {
    flex: 1,
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
    gap: Spacing.two,
    borderRadius: Spacing.three,
    borderWidth: 1,
    borderColor: 'rgba(128,128,128,0.28)',
  },
});
