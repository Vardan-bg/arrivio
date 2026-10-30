import { lhref } from '@/lib/i18n/href';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { LocationChip } from '@/components/location-chip';
import { useSupport } from '@/contexts/support';
import { Spacing } from '@/constants/theme';
import { completeRedirectBooking } from '@/lib/api/payment';

type Outcome = Awaited<ReturnType<typeof completeRedirectBooking>>;

/** All money outcomes come from the authenticated status endpoint, never redirect parameters. */
export default function PaymentCallbackScreen() {
  const { t, i18n } = useTranslation();
  const openSupport = useSupport();
  const params = useLocalSearchParams<{ orderId?: string; kind?: string; planId?: string }>();
  const [result, setResult] = useState<Outcome | null>(null);
  const [supportError, setSupportError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!params.orderId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      const outcome = await completeRedirectBooking(params.orderId!);
      if (cancelled) return;
      setResult(outcome);
      if (outcome.pending) timer = setTimeout(() => void poll(), 2000);
    };
    void poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [params.orderId, attempt]);
  const pending = !!params.orderId && (!result || result.pending);
  const mismatch =
    result?.twoStep && result.holdReleased && result.code === 'bank_country_mismatch';
  const done = () => {
    if (result?.success && result.ticket)
      router.replace(`${lhref('/queues/')}${result.ticket.queue_id}` as any);
    else if (params.planId || result?.planId)
      router.replace(
        `${lhref('')}/account/subscription?kind=${params.kind === 'owner' ? 'owner' : 'consumer'}` as any,
      );
    else router.replace(lhref('') as any);
  };
  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: t('payment.title'), headerBackTitle: t('common.back') }} />
      <ThemedView style={styles.center}>
        <ThemedText type="subtitle">
          {t(
            pending
              ? 'payment.twoStep.processing'
              : result?.success
                ? 'payment.success'
                : mismatch
                  ? 'payment.twoStep.mismatchTitle'
                  : 'payment.failed',
          )}
        </ThemedText>
        {pending ? (
          <>
            <ThemedText style={styles.text}>
              {t(
                result?.code === 'refund_pending'
                  ? 'payment.twoStep.refundPending'
                  : result?.code === 'bank_country_mismatch'
                    ? 'payment.twoStep.releasePending'
                    : 'payment.twoStep.processingHint',
              )}
            </ThemedText>
            <Button title={t('common.refresh')} onPress={() => setAttempt((v) => v + 1)} />
          </>
        ) : result?.success ? (
          <ThemedText style={styles.text}>{t('payment.successHint')}</ThemedText>
        ) : mismatch ? (
          <>
            <ThemedText style={styles.text}>
              {t('payment.twoStep.mismatch', {
                selected: result.selectedCountry,
                bank: result.issuerCountry,
              })}
            </ThemedText>
            <ThemedText style={styles.text}>{t('payment.twoStep.released')}</ThemedText>
            <LocationChip labelOverride={t('payment.twoStep.changeCountry')} />
          </>
        ) : (
          <ThemedText style={styles.text}>
            {t(
              result?.twoStep
                ? result.holdReleased
                  ? 'payment.twoStep.releasedFailure'
                  : 'payment.twoStep.reviewRequired'
                : 'payment.callbackUnknown',
            )}
          </ThemedText>
        )}
        {!pending && (
          <Button
            title={t(mismatch ? 'payment.twoStep.tryAgain' : 'common.back')}
            fullWidth
            onPress={done}
          />
        )}
        {!result?.success && (
          <Button
            title={t('support.contact')}
            variant="secondary"
            fullWidth
            onPress={async () => {
              setSupportError(false);
              try {
                await openSupport(i18n.resolvedLanguage ?? i18n.language);
              } catch {
                setSupportError(true);
              }
            }}
          />
        )}
        {supportError && (
          <ThemedText accessibilityRole="alert">{t('support.unavailable')}</ThemedText>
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
  text: { textAlign: 'center' },
});
