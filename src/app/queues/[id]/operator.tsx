import { useEffect } from 'react';
import { ActivityIndicator, Platform, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import { checkQueueInvitation, redeemInvitation } from '@/lib/api/invitations';
import { supabase } from '@/lib/supabase';

export default function OperatorEntryPage() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { id, email: rawEmail, token: rawToken } = useLocalSearchParams<{ id: string; email?: string; token?: string }>();
  const urlEmail = rawEmail ?? (Platform.OS === 'web' && typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('email')
    : undefined);
  const urlToken = rawToken ?? (Platform.OS === 'web' && typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('token')
    : undefined);
  const { user, isLoading, refreshProfile } = useAuth();

  useEffect(() => {
    if (isLoading) return;
    const e = urlEmail;
    const t = urlToken;
    if (!e || !id) return;

    if (user && user.email === e) {
      checkQueueInvitation(e, id).then(async (ok) => {
        if (!ok) { router.replace(`/queues/${id}/operator/sign-in?error=not_invited`); return; }
        if (t) { await redeemInvitation(t); await refreshProfile(); }
        router.replace(('/(app)/operator/queues/' + id) as any);
      });
      return;
    }

    checkQueueInvitation(e, id).then((inviteOk) => {
      if (!inviteOk) {
        router.replace(`/queues/${id}/operator/sign-in?error=not_invited`);
        return;
      }
      (supabase.rpc as any)('check_email_exists', { p_email: e }).then((r: any) => {
        const exists = !!r.data;
        const tokenParam = t ? `&token=${encodeURIComponent(t)}` : '';
        if (exists) {
          router.replace(`/queues/${id}/operator/sign-in?email=${encodeURIComponent(e)}${tokenParam}`);
        } else {
          router.replace(`/queues/${id}/operator/sign-up?email=${encodeURIComponent(e)}${tokenParam}`);
        }
      });
    });
  }, [isLoading, user, id, urlEmail, urlToken, refreshProfile]);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ title: t('common.appName'), headerShown: false }} />
      <ThemedView style={styles.center}><ActivityIndicator /><ThemedText>{t('common.loading')}</ThemedText></ThemedView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.three, padding: Spacing.four },
});
