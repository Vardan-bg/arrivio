import { LoadingIndicator } from '@/components/loading-indicator';
import { NoIndexHead } from '@/components/no-index-head';
import { lhref } from '@/lib/i18n/href';
import { useEffect } from 'react';
import { Platform, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import { checkQueueInvitation, redeemInvitation } from '@/lib/api/invitations';
import { getMyOperatorQueues } from '@/lib/api/queues';
import { emailExists } from '@/lib/api/auth';

export default function OperatorEntryPage() {
  const { t } = useTranslation();
  const theme = useTheme();
  const {
    id,
    email: rawEmail,
    token: rawToken,
  } = useLocalSearchParams<{ id: string; email?: string; token?: string }>();
  const urlEmail =
    rawEmail ??
    (Platform.OS === 'web' && typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('email')
      : undefined);
  const urlToken =
    rawToken ??
    (Platform.OS === 'web' && typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('token')
      : undefined);
  const { user, isLoading, refreshProfile } = useAuth();

  useEffect(() => {
    if (isLoading) return;
    const e = urlEmail;
    const t = urlToken;
    if (!e || !id) return;

    (async () => {
      // Public check (optionalAuth): is there a still-usable invitation?
      const inviteOk = await checkQueueInvitation(e, id).catch(() => false);

      if (user && user.email === e) {
        // The invitee is already signed in. Redeem if the invite is still
        // pending, then enter as long as they are (or become) an operator.
        // This makes re-opened / already-accepted links work for members.
        if (inviteOk && t) {
          await redeemInvitation(t).catch(() => {});
          await refreshProfile();
        }
        const queues = await getMyOperatorQueues().catch(() => []);
        if (queues.some((q) => q.id === id)) {
          router.replace((`${lhref('')}/operator/queues/` + id) as any);
          return;
        }
        // Signed in but not (yet) an operator — fall through and let them
        // authenticate again. Never surface a "wrong invitation" error.
      }

      // Send them to auth (existing account → sign in, new → sign up). The
      // token/email ride along, and sign-in/sign-up redeems after authenticating.
      const tokenParam = t ? `&token=${encodeURIComponent(t)}` : '';
      const exists = await emailExists(e).catch(() => false);
      const dest = exists ? 'sign-in' : 'sign-up';
      router.replace(
        lhref(
          '/queues/' + id + '/operator/' + dest + '?email=' + encodeURIComponent(e) + tokenParam,
        ) as any,
      );
    })();
  }, [isLoading, user, id, urlEmail, urlToken, refreshProfile]);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.backgroundElement }]}>
      <NoIndexHead />
      <Stack.Screen options={{ title: t('common.appName'), headerShown: false }} />
      <ThemedView style={styles.center}>
        <LoadingIndicator />
        <ThemedText>{t('common.loading')}</ThemedText>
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
});
