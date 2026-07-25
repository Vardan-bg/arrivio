import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { Spacing } from '@/constants/theme';
import { AppColors } from '@/constants/colors';
import { useTheme } from '@/hooks/use-theme';
import { getOrganizationById, updateOrganization } from '@/lib/api/organizations';
import { supabase } from '@/lib/supabase';
import { RequireRole } from '@/lib/guards';
import type { Tables } from '@/types/database';

type Plan = Tables<'subscription_plans'>;

export default function SubscriptionScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [org, setOrg] = useState<Tables<'organizations'> | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [upgrading, setUpgrading] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      setLoading(true);
      Promise.all([
        getOrganizationById(id),
        supabase.from('subscription_plans').select('*').order('sort_order').then((r) => r.data ?? []),
      ]).then(([orgData, plansData]) => {
        setOrg(orgData);
        setPlans(plansData);
        setLoading(false);
      });
    }, [id]),
  );

  async function handleUpgrade(planId: string) {
    if (!org) return;
    setUpgrading(true);
    const plan = plans.find((p) => p.id === planId);
    if (!plan) return;
    const now = new Date();
    const end = new Date(now.getTime() + 30 * 86400000);
    await updateOrganization(org.id, {
      subscription_tier: planId,
      commission_rate: plan.commission_rate,
      flat_fee: plan.flat_fee,
      subscription_start: now.toISOString(),
      subscription_end: planId === 'free' ? null : end.toISOString(),
    });
    const updated = await getOrganizationById(id!);
    if (updated) setOrg(updated);
    setUpgrading(false);
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <ThemedView style={styles.center}><ThemedText>{t('common.loading')}</ThemedText></ThemedView>
      </SafeAreaView>
    );
  }

  if (!org) {
    return (
      <SafeAreaView style={styles.container}>
        <ThemedView style={styles.center}><ThemedText>{t('common.notFound')}</ThemedText></ThemedView>
      </SafeAreaView>
    );
  }

  const currentTier = org.subscription_tier;

  return (
    <RequireRole role="owner">
      <SafeAreaView style={styles.container}>
        <Stack.Screen options={{ title: t('org.subscription') }} />
        <ScrollView contentContainerStyle={styles.scroll}>
          <ThemedText type="title">{t('org.subscription')}</ThemedText>
          <ThemedText type="small" style={{ marginBottom: Spacing.three }}>{t('org.currentPlan', { plan: currentTier === 'premium' ? 'Premium' : 'Free' })}</ThemedText>

          {plans.map((plan) => {
            const isCurrent = plan.id === currentTier;
            const features = (plan.features as string[]) ?? [];
            return (
              <ThemedView
                key={plan.id}
                style={[styles.planCard, { borderColor: isCurrent ? AppColors.primary : theme.border }]}
              >
                <ThemedView style={styles.planHeader}>
                  <ThemedText type="subtitle">{plan.name}</ThemedText>
                  {plan.price_monthly > 0 ? (
                    <ThemedText type="subtitle">${plan.price_monthly}/mo</ThemedText>
                  ) : (
                    <ThemedText type="smallBold">Free</ThemedText>
                  )}
                </ThemedView>
                {plan.description && <ThemedText type="small">{plan.description}</ThemedText>}
                {plan.price_monthly > 0 && (
                  <ThemedText type="small">
                    Commission: {(plan.commission_rate * 100).toFixed(0)}% + ${plan.flat_fee.toFixed(2)}/ticket
                  </ThemedText>
                )}
                <ThemedView style={{ gap: Spacing.half, marginTop: Spacing.one }}>
                  {features.map((f, i) => (
                    <ThemedText key={i} type="small" style={{ paddingLeft: Spacing.two }}>✓ {f}</ThemedText>
                  ))}
                </ThemedView>
                {!isCurrent ? (
                  <Button
                    title={upgrading ? t('common.loading') : (plan.price_monthly > 0 ? t('org.upgrade') : 'Downgrade to Free')}
                    disabled={upgrading}
                    onPress={() => handleUpgrade(plan.id)}
                  />
                ) : (
                  <ThemedView style={styles.currentBadge}>
                    <ThemedText type="smallBold" style={{ color: '#fff' }}>Current plan</ThemedText>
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
  scroll: { padding: Spacing.four, gap: Spacing.two },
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
    backgroundColor: AppColors.primary,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.half,
    borderRadius: 12,
    alignSelf: 'flex-start',
  },
});
