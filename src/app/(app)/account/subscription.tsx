import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useFocusEffect } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { applyAccountSubscription, getAccountSubscription, type AccountSubscription } from '@/lib/api/account';
import { startSubscriptionRedirect, mockPaySubscription } from '@/lib/api/payment';
import { getPaymentProviderName } from '@/lib/payment';
import { openPaymentUrl } from '@/lib/payment/redirect';
import { supabase } from '@/lib/supabase';
import { RequireRole } from '@/lib/guards';
import type { Tables } from '@/types/database';

type Plan = Tables<'subscription_plans'>;

export default function AccountSubscriptionScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const [subscription, setSubscription] = useState<AccountSubscription | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [upgrading, setUpgrading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      Promise.all([
        getAccountSubscription(),
        supabase.from('subscription_plans').select('*').order('sort_order').then((r) => r.data ?? []),
      ])
        .then(([sub, plansData]) => {
          setSubscription(sub);
          setPlans(plansData);
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    }, []),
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

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <ThemedView style={styles.center}><ThemedText>{t('common.loading')}</ThemedText></ThemedView>
      </SafeAreaView>
    );
  }

  const currentTier = subscription?.tier ?? 'free';

  return (
    <RequireRole role="owner">
      <SafeAreaView style={styles.container}>
        <Stack.Screen options={{ title: t('account.subscription') }} />
        <ScrollView contentContainerStyle={styles.scroll}>
          <ThemedText type="title">{t('account.subscription')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">{t('account.subscriptionDesc')}</ThemedText>
          <ThemedText type="small" style={{ marginBottom: Spacing.three }}>
            {t('org.currentPlan', { plan: currentTier === 'premium' ? 'Premium' : 'Free' })}
          </ThemedText>
          {error ? <ThemedText type="small" style={{ color: theme.danger, marginBottom: Spacing.two }}>{error}</ThemedText> : null}

          {plans.map((plan) => {
            const isCurrent = plan.id === currentTier;
            const features = (plan.features as string[]) ?? [];
            return (
              <ThemedView
                key={plan.id}
                style={[styles.planCard, { borderColor: isCurrent ? theme.primary : theme.border }]}
              >
                <ThemedView style={styles.planHeader}>
                  <ThemedText type="subtitle">{plan.name}</ThemedText>
                  {plan.price_monthly > 0 ? (
                    <ThemedText type="subtitle">${plan.price_monthly}/mo</ThemedText>
                  ) : (
                    <ThemedText type="smallBold">{t('home.planFree')}</ThemedText>
                  )}
                </ThemedView>
                {plan.description && <ThemedText type="small">{plan.description}</ThemedText>}
                {plan.price_monthly > 0 && (
                  <ThemedText type="small">
                    {t('org.commissionRate', {
                      rate: (Number(plan.commission_rate) * 100).toFixed(0),
                      fee: Number(plan.flat_fee).toFixed(2),
                    })}
                  </ThemedText>
                )}
                <ThemedView style={{ gap: Spacing.half, marginTop: Spacing.one }}>
                  {features.map((f, i) => (
                    <ThemedText key={i} type="small" style={{ paddingLeft: Spacing.two }}>• {f}</ThemedText>
                  ))}
                </ThemedView>
                {!isCurrent ? (
                  <Button
                    title={upgrading ? t('common.loading') : (plan.price_monthly > 0 ? t('org.upgrade') : t('account.downgrade'))}
                    disabled={upgrading}
                    onPress={() => handleUpgrade(plan.id)}
                  />
                ) : (
                  <ThemedView style={[styles.currentBadge, { backgroundColor: theme.primary }]}>
                    <ThemedText type="smallBold" style={{ color: theme.textOnPrimary }}>{t('account.currentPlan')}</ThemedText>
                  </ThemedView>
                )}
              </ThemedView>
            );
          })}
        </ScrollView>
      </SafeAreaView>
    </RequireRole>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.three, padding: Spacing.four },
  scroll: { padding: Spacing.four, gap: Spacing.two, width: '100%', maxWidth: 800, alignSelf: 'center' },
  planCard: {
    padding: Spacing.three,
    borderRadius: Spacing.three,
    borderWidth: 2,
    gap: Spacing.one,
  },
  planHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  currentBadge: {
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.half,
    borderRadius: 12,
    alignSelf: 'flex-start',
  },
});
