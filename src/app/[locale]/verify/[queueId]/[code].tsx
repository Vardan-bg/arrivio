import { NoIndexHead } from '@/components/no-index-head';
import { lhref } from '@/lib/i18n/href';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, Stack, useLocalSearchParams } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { verifyTicket } from '@/lib/api/tickets';

export default function VerifyDeepLinkScreen() {
  const { t } = useTranslation();
  const { queueId, code } = useLocalSearchParams<{ queueId: string; code: string }>();
  const { user } = useAuth();
  const [state, setState] = useState<'verifying' | 'success' | 'fail'>('verifying');
  const [ticketInfo, setTicketInfo] = useState<{
    number?: string | null;
    position?: number | null;
  }>({});

  useEffect(() => {
    if (!user || !queueId || !code) return;
    (async () => {
      const res = await verifyTicket(queueId, code);
      if (res.valid && res.ticket) {
        setState('success');
        setTicketInfo({ number: res.ticket.ticket_number, position: res.ticket.position });
      } else {
        setState('fail');
      }
    })();
  }, [user, queueId, code]);

  function handleGoQueue() {
    router.replace(`${lhref('')}/owner/queues/${queueId}` as any);
  }

  return (
    <SafeAreaView style={styles.container}>
      <NoIndexHead />
      <Stack.Screen options={{ title: t('queue.verify'), headerShown: false }} />
      <ThemedView style={styles.center}>
        {state === 'verifying' && <ThemedText>{t('common.loading')}</ThemedText>}
        {state === 'success' && (
          <>
            <ThemedText
              style={{ color: 'green', fontSize: 24, fontWeight: '700', marginBottom: Spacing.one }}
            >
              ✓
            </ThemedText>
            <ThemedText style={{ fontSize: 18, fontWeight: '600', marginBottom: Spacing.two }}>
              {t('queue.verifySuccess')}
            </ThemedText>
            {ticketInfo.number && (
              <ThemedText>
                {ticketInfo.number} #{ticketInfo.position}
              </ThemedText>
            )}
            <Pressable style={styles.btn} onPress={handleGoQueue}>
              <ThemedText style={styles.btnText}>{t('common.back')}</ThemedText>
            </Pressable>
          </>
        )}
        {state === 'fail' && (
          <>
            <ThemedText
              style={{ color: 'red', fontSize: 24, fontWeight: '700', marginBottom: Spacing.one }}
            >
              ✗
            </ThemedText>
            <ThemedText style={{ fontSize: 18, fontWeight: '600', marginBottom: Spacing.two }}>
              {t('queue.verifyFail')}
            </ThemedText>
            <Pressable style={styles.btn} onPress={() => router.back()}>
              <ThemedText style={styles.btnText}>{t('common.back')}</ThemedText>
            </Pressable>
          </>
        )}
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
    gap: Spacing.two,
    padding: Spacing.four,
  },
  btn: {
    backgroundColor: '#2563eb',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
    marginTop: Spacing.two,
  },
  btnText: { color: '#fff', fontWeight: '600' },
});
