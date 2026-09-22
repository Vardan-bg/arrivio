import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { ArrivioLogo } from '@/components/arrivio-logo';
import { PremiumButton } from '@/components/premium';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import {
  applyAccountSubscription,
  getAccountSubscription,
  getAccountPlans,
  type AccountSubscription,
  type SubscriptionKind,
} from '@/lib/api/account';
import { startSubscriptionRedirect, mockPaySubscription } from '@/lib/api/payment';
import { getPaymentProviderName } from '@/lib/payment';
import { openPaymentUrl } from '@/lib/payment/redirect';

type Plan = Awaited<ReturnType<typeof getAccountPlans>>[number];

/**
 * Which product the subscription page sells is passed in by whoever opens it
 * (`?kind=`), never inferred from the session role: one email can be user +
 * operator + owner, and the persisted `activeView` flag can disagree with the
 * area the user is actually looking at (e.g. a reload lands on a user page while
 * the saved role is still 'owner'). User area → Personal (forecast, reminders);
 * owner area → Business (queues, analytics, commission). Operators have no
 * subscription. The session role is only a fallback for a bare deep link.
 */
export default function AccountSubscriptionScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { activeView } = useAuth();
  const { kind: kindParam } = useLocalSearchParams<{ kind?: string }>();
  const kind: SubscriptionKind =
    kindParam === 'owner' || kindParam === 'consumer'
      ? kindParam
      : activeView === 'owner'
        ? 'owner'
        : 'consumer';
  const [subscription, setSubscription] = useState<AccountSubscription | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [upgrading, setUpgrading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      Promise.all([getAccountSubscription(kind), getAccountPlans(kind)])
        .then(([account, plansData]) => {
          setSubscription(account.subscription);
          setPlans(plansData);
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    }, [kind]),
  );

  async function handleUpgrade(planId: string) {
    setError(null);
    setUpgrading(true);
    const plan = plans.find((p) => p.id === planId);
    if (!plan) {
      setUpgrading(false);
      return;
    }
    const isPaid = Number(plan.price_monthly ?? 0) > 0;

    try {
      if (isPaid) {
        if (getPaymentProviderName() === 'mock') {
          const res = await mockPaySubscription({ planId });
          if (!res.success) throw new Error(res.error ?? 'Payment failed');
          if (res.subscription) setSubscription(res.subscription);
        } else {
          const res = await startSubscriptionRedirect({ planId });
          if (!res.success) throw new Error(res.error ?? 'Payment failed');
          if (res.redirectUrl) openPaymentUrl(res.redirectUrl);
        }
      } else {
        const updated = await applyAccountSubscription(planId);
        if (updated) setSubscription(updated);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setUpgrading(false);
    }
  }

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: t('account.subscription') }} />
      <ScrollView contentContainerStyle={styles.scroll}>
        <ThemedView style={styles.hero}>
          <ArrivioLogo size={56} gradient />
          <ThemedText type="title">{t('account.subscription')}</ThemedText>
        </ThemedView>

        <ThemedText type="small" themeColor="textSecondary">
          {t(`account.kindDesc.${kind}`)}
        </ThemedText>

        <PremiumButton
          title={t('features.learnMore')}
          fullWidth
          onPress={() => router.push('/(app)/account/features' as any)}
        />

        {loading ? (
          <ThemedView style={styles.center}>
            <ThemedText>{t('common.loading')}</ThemedText>
          </ThemedView>
        ) : (
          <>
            <ThemedText type="small" style={{ marginBottom: Spacing.two }}>
              {t('org.currentPlan', { plan: subscription?.plan_id ?? 'free' })}
            </ThemedText>
            {error ? (
              <ThemedText type="small" style={{ color: theme.danger, marginBottom: Spacing.two }}>
                {error}
              </ThemedText>
            ) : null}

            {plans.map((plan) => {
              const isCurrent = plan.id === subscription?.plan_id;
              const features = (plan.feature_list as string[]) ?? [];
              const isPaid = Number(plan.price_monthly ?? 0) > 0;
              return (
                <ThemedView
                  key={plan.id}
                  style={[
                    styles.planCard,
                    {
                      borderColor: isCurrent
                        ? theme.primary
                        : isPaid
                          ? theme.premium
                          : theme.border,
                    },
                  ]}
                >
                  <ThemedView style={styles.planHeader}>
                    <ThemedView style={styles.planName}>
                      {isPaid && <ArrivioLogo size={20} color={theme.premium} />}
                      <ThemedText type="subtitle">{plan.name}</ThemedText>
                    </ThemedView>
                    {isPaid ? (
                      <ThemedText type="subtitle">${plan.price_monthly}/mo</ThemedText>
                    ) : (
                      <ThemedText type="smallBold">{t('home.planFree')}</ThemedText>
                    )}
                  </ThemedView>
                  {plan.description && <ThemedText type="small">{plan.description}</ThemedText>}
                  {/* Commission only exists on owner plans. */}
                  {kind === 'owner' && isPaid && plan.commission_rate != null && (
                    <ThemedText type="small">
                      {t('org.commissionRate', {
                        rate: (Number(plan.commission_rate) * 100).toFixed(0),
                        fee: Number(plan.flat_fee ?? 0).toFixed(2),
                      })}
                    </ThemedText>
                  )}
                  <ThemedView style={{ gap: Spacing.half, marginTop: Spacing.one }}>
                    {features.map((f, i) => (
                      <ThemedText key={i} type="small" style={{ paddingLeft: Spacing.two }}>
                        • {f}
                      </ThemedText>
                    ))}
                  </ThemedView>
                  {!isCurrent ? (
                    isPaid ? (
                      <PremiumButton
                        title={t('org.upgrade')}
                        loading={upgrading}
                        disabled={upgrading}
                        fullWidth
                        onPress={() => handleUpgrade(plan.id)}
                      />
                    ) : (
                      <Button
                        title={t('account.downgrade')}
                        disabled={upgrading}
                        onPress={() => handleUpgrade(plan.id)}
                      />
                    )
                  ) : (
                    <ThemedView style={[styles.currentBadge, { backgroundColor: theme.primary }]}>
                      <ThemedText type="smallBold" style={{ color: theme.textOnPrimary }}>
                        {t('account.currentPlan')}
                      </ThemedText>
                    </ThemedView>
                  )}
                </ThemedView>
              );
            })}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { justifyContent: 'center', alignItems: 'center', gap: Spacing.three, padding: Spacing.four },
  scroll: { padding: Spacing.four, gap: Spacing.two, width: '100%', maxWidth: 800, alignSelf: 'center' },
  tabRow: { flexDirection: 'row', gap: Spacing.two, marginTop: Spacing.two },
  tab: { paddingVertical: Spacing.one, paddingHorizontal: Spacing.three, borderRadius: 16, borderWidth: 1 },
  planCard: {
    padding: Spacing.three,
    borderRadius: Spacing.three,
    borderWidth: 2,
    gap: Spacing.one,
  },
  hero: { alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.three },
  planHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  planName: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, flexShrink: 1 },
  currentBadge: {
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.half,
    borderRadius: 12,
    alignSelf: 'flex-start',
  },
});
