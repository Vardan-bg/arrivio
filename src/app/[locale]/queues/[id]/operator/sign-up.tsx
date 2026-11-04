import { LoadingIndicator } from '@/components/loading-indicator';
import { NoIndexHead } from '@/components/no-index-head';
import { lhref } from '@/lib/i18n/href';
import { useEffect, useState } from 'react';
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
import { signOutLocal, authErrorMessage } from '@/lib/auth-utils';
import { checkQueueInvitation, redeemInvitation } from '@/lib/api/invitations';

export default function OperatorSignUpPage() {
  const { t } = useTranslation();
  const theme = useTheme();
  const {
    id,
    email: urlEmail,
    token: urlToken,
  } = useLocalSearchParams<{ id: string; email?: string; token?: string }>();
  const { user, signUp, refreshProfile } = useAuth();

  const [password, setPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    if (!id || !urlEmail) {
      router.replace('/');
      return;
    }
    checkQueueInvitation(urlEmail, id)
      .then((ok) => {
        if (!ok) {
          router.replace(
            lhref(
              '/queues/' + id + '/operator/sign-in?email=' + encodeURIComponent(urlEmail),
            ) as any,
          );
        } else {
          setChecking(false);
        }
      })
      .catch(() =>
        router.replace(
          lhref('/queues/' + id + '/operator/sign-in?email=' + encodeURIComponent(urlEmail)) as any,
        ),
      );
  }, [id, urlEmail]);

  async function handleSignUp() {
    if (!urlEmail || !password) {
      setError(t('auth.errRequired'));
      return;
    }
    setError(null);
    setSubmitting(true);

    if (user && user.email !== urlEmail) {
      await signOutLocal();
    }

    const { error: err } = await signUp(urlEmail, password, firstName, lastName, false, true);
    if (err) {
      setError(authErrorMessage(err, t));
      setSubmitting(false);
      return;
    }

    if (urlToken) await redeemInvitation(urlToken);
    await refreshProfile();

    setDone(true);
    setSubmitting(false);
  }

  if (checking) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: theme.backgroundElement }]}>
        <NoIndexHead />
        <ThemedView style={styles.center}>
          <LoadingIndicator />
          <ThemedText>{t('common.loading')}</ThemedText>
        </ThemedView>
      </SafeAreaView>
    );
  }

  if (done) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: theme.backgroundElement }]}>
        <NoIndexHead />
        <Stack.Screen options={{ title: t('common.appName'), headerShown: false }} />
        <ThemedView style={styles.center}>
          <ThemedText type="title">{t('common.appName')}</ThemedText>
          <ThemedText>{t('auth.checkEmail')}</ThemedText>
          {urlEmail && (
            <Pressable
              style={styles.btn}
              onPress={() => {
                const p = urlToken
                  ? `?email=${encodeURIComponent(urlEmail!)}&token=${encodeURIComponent(urlToken)}`
                  : `?email=${encodeURIComponent(urlEmail!)}`;
                router.replace(lhref('/queues/' + id + '/operator/sign-in' + p) as any);
              }}
            >
              <ThemedText style={styles.btnText}>{t('auth.signIn')}</ThemedText>
            </Pressable>
          )}
        </ThemedView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.backgroundElement }]}>
      <NoIndexHead />
      <Stack.Screen options={{ title: t('common.appName'), headerShown: false }} />
      <ThemedView style={styles.form}>
        <ThemedText type="title">{t('common.appName')}</ThemedText>
        <ThemedText>{t('auth.signUp')}</ThemedText>
        <ThemedInput
          value={urlEmail ?? ''}
          editable={false}
          placeholder={t('auth.email')}
          keyboardType="email-address"
          autoCapitalize="none"
        />
        <ThemedInput
          value={password}
          onChangeText={setPassword}
          placeholder={t('auth.password')}
          secureTextEntry
        />
        <ThemedInput
          value={firstName}
          onChangeText={setFirstName}
          placeholder={t('common.firstName')}
        />
        <ThemedInput
          value={lastName}
          onChangeText={setLastName}
          placeholder={t('common.lastName')}
        />
        {error && <ThemedText style={{ color: 'red' }}>{error}</ThemedText>}
        <Pressable
          style={[styles.btn, submitting && { opacity: 0.5 }]}
          onPress={handleSignUp}
          disabled={submitting}
        >
          <ThemedText style={styles.btnText}>
            {submitting ? t('common.loading') : t('auth.signUp')}
          </ThemedText>
        </Pressable>
      </ThemedView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
  },
  form: { flex: 1, justifyContent: 'center', padding: Spacing.four, gap: Spacing.two },
  btn: { backgroundColor: '#333', padding: Spacing.two, borderRadius: 8, alignItems: 'center' },
  btnText: { color: '#fff', fontWeight: '600' },
});
