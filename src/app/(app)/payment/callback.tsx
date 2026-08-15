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
import { getPaymentProviderName } from '@/lib/payment';

type Status = 'processing' | 'success' | 'failed';

export default function PaymentCallbackScreen() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{
    paymentID?: string;
    orderID?: string;
    resposneCode?: string;
    opaque?: string;
  }>();
  const paymentId = params.paymentID ?? params.opaque ?? '';
  const bankCode = params.resposneCode ?? '';

  const [status, setStatus] = useState<Status>('processing');
  const [message, setMessage] = useState<string | null>(null);
  const [ticketQueueId, setTicketQueueId] = useState<string | null>(null);

  const providerName = useMemo(() => getPaymentProviderName(), []);

  // Sync validation derived at render time (no setState in effect).
  const validationError = useMemo(() => {
    if (providerName === 'mock') {
      return t('payment.callbackUnsupported');
    }
    if (!paymentId) {
      return t('payment.callbackMissing');
    }
    if (bankCode && bankCode !== '00') {
      return t('payment.declined');
    }
    return null;
  }, [providerName, paymentId, bankCode, t]);

  const handleDone = useCallback(() => {
    if (ticketQueueId) {
      router.replace(`/(app)/user/queues/${ticketQueueId}` as any);
    } else {
      router.replace('/(app)' as any);
    }
  }, [ticketQueueId]);

  useEffect(() => {
    if (validationError) return;

    let cancelled = false;
    (async () => {
      const result = await completeRedirectBooking(paymentId);
      if (cancelled) return;
      if (result.success && result.ticket) {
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
  }, [paymentId, validationError, t]);

  const failedMessage = message ?? validationError;

  return (
    <SafeAreaView style={styles.container}>
      <Stack.Screen options={{ title: t('payment.title'), headerBackTitle: t('common.back') }} />
      <ThemedView style={styles.center}>
        {status === 'processing' && !validationError && (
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

        {(status === 'failed' || validationError) && (
          <>
            <ThemedText type="subtitle">{t('payment.failed')}</ThemedText>
            <ThemedText type="small" style={{ textAlign: 'center' }}>
              {failedMessage ?? t('payment.failed')}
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
