import { lhref } from '@/lib/i18n/href';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, router, useLocalSearchParams } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { Spacing } from '@/constants/theme';
import { completeRedirectBooking } from '@/lib/api/payment';

type Status = 'processing' | 'success' | 'failed';

/**
 * Landing route after a vPOS payment. The backend has already verified the
 * payment with Ameria and finalized the booking; it redirects here with
 * `status`, `orderId`, `queueId`, `ticketId`, `error`. The client only
 * displays the outcome — it is never the source of truth for payment status.
 */
export default function PaymentCallbackScreen() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{
    status?: string;
    orderId?: string;
    queueId?: string;
    ticketId?: string;
    orgId?: string;
    planId?: string;
    kind?: string;
    error?: string;
  }>();

  // Outcome already decided by the backend redirect (derived at render time,
  // no setState in effects — route params are stable for this screen).
  const initial = useMemo(() => {
    if (params.status === 'success' && params.queueId) {
      return { status: 'success' as const, queueId: params.queueId };
    }
    if (params.status === 'success' && params.planId) {
      return { status: 'success' as const, planId: params.planId };
    }
    if (params.status === 'failed') {
      return { status: 'failed' as const, error: params.error ?? null };
    }
    return null;
  }, [params.status, params.queueId, params.planId, params.error]);

  const [status, setStatus] = useState<Status>(initial?.status ?? 'processing');
  const [message, setMessage] = useState<string | null>(
    initial?.status === 'failed' ? initial.error ?? null : null,
  );
  const [ticketQueueId, setTicketQueueId] = useState<string | null>(
    initial?.status === 'success' && 'queueId' in initial ? initial.queueId ?? null : null,
  );
  const [subscriptionPlanId, setSubscriptionPlanId] = useState<string | null>(
    initial?.status === 'success' && 'planId' in initial ? initial.planId ?? null : null,
  );

  const handleDone = useCallback(() => {
    if (subscriptionPlanId) {
      const kind = params.kind === 'owner' ? 'owner' : 'consumer';
      router.replace(`${lhref('')}/account/subscription?kind=${kind}` as any);
    } else if (ticketQueueId) {
      router.replace(`${lhref('/queues/')}${ticketQueueId}` as any);
    } else {
      router.replace(`${lhref('')}` as any);
    }
  }, [ticketQueueId, subscriptionPlanId, params.kind]);

  // Fallback: orderId present but no decided status (e.g. deep link opened
  // before the backend finished). Poll the backend for the outcome.
  useEffect(() => {
    if (initial || !params.orderId) return;
    let cancelled = false;
    (async () => {
      const result = await completeRedirectBooking(params.orderId!);
      if (cancelled) return;
      if (result.success && result.planId) {
        setStatus('success');
        setSubscriptionPlanId(result.planId);
      } else if (result.success && result.ticket) {
        setStatus('success');
        setTicketQueueId(result.ticket.queue_id);
      } else {
        setStatus('failed');
        setMessage(result.error ?? t('payment.callbackUnknown'));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [initial, params.orderId, t]);

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: t('payment.title'), headerBackTitle: t('common.back') }} />
      <ThemedView style={styles.center}>
        {status === 'processing' && (
          <>
            <ThemedText type="subtitle">{t('common.loading')}</ThemedText>
            <ThemedText type="small">{t('payment.processing')}</ThemedText>
          </>
        )}

        {status === 'success' && (
          <>
            <ThemedText type="subtitle">{t('payment.success')}</ThemedText>
            <ThemedText type="small" style={{ textAlign: 'center' }}>
              {t('payment.successHint')}
            </ThemedText>
            <Button title={t('payment.goToQueue')} fullWidth onPress={handleDone} style={styles.button} />
          </>
        )}

        {status === 'failed' && (
          <>
            <ThemedText type="subtitle">{t('payment.failed')}</ThemedText>
            <ThemedText type="small" style={{ textAlign: 'center' }}>
              {message ?? t('payment.failed')}
            </ThemedText>
            <Button title={t('common.back')} fullWidth onPress={handleDone} style={styles.button} />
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
    gap: Spacing.three,
    padding: Spacing.four,
  },
  button: { marginTop: Spacing.three },
});
