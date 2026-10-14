import { lhref } from '@/lib/i18n/href';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Check } from 'lucide-react-native';

import { ArrivioLogo } from '@/components/arrivio-logo';
import { PremiumButton } from '@/components/premium';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { RefreshableScrollView } from '@/components/refreshable';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useRefresh } from '@/hooks/use-refresh';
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
 * The product this page sells follows the area the user is in — user area →
 * Personal (consumer), owner area → Business (owner) — with `?kind=` as an
 * explicit override (the header menu passes the area's kind). No in-page
 * product tabs: each product lives under its own area/route.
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

  const load = useCallback(() => {
    return Promise.all([getAccountSubscription(kind), getAccountPlans(kind)])
      .then(([account, plansData]) => {
        setSubscription(account.subscription);
        setPlans(plansData);
      })
      .catch(() => {});
  }, [kind]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      void load().finally(() => setLoading(false));
    }, [load]),
  );

  const { refreshing, onRefresh } = useRefresh(load);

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

  // The union of every plan's feature list is the canonical checklist, shown on
  // all cards: ticked on the plans that include it (exact label match), unticked
  // on the free one so the user sees what upgrading adds.
  const featureList = Array.from(
    new Set(plans.flatMap((p) => p.feature_list ?? [])),
  );
  // Show the plan's display name, never its raw id (`consumer_free`).
  const currentPlanName =
    plans.find((p) => p.id === subscription?.plan_id)?.name ??
    subscription?.plan_id ??
    '';

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: t('account.subscription') }} />
      <RefreshableScrollView contentContainerStyle={styles.scroll} refreshing={refreshing} onRefresh={onRefresh}>
        <ThemedText type="title">{t('account.subscription')}</ThemedText>

        <ThemedText type="small" themeColor="textSecondary">
          {t(`account.kindDesc.${kind}`)}
        </ThemedText>

        {loading ? (
          <ThemedView style={styles.center}>
            <ThemedText>{t('common.loading')}</ThemedText>
          </ThemedView>
        ) : (
          <>
            <ThemedText type="small" style={{ marginBottom: Spacing.two }}>
              {t('org.currentPlan', { plan: currentPlanName })}
            </ThemedText>
            {error ? (
              <ThemedText type="small" style={{ color: theme.danger, marginBottom: Spacing.two }}>
                {error}
              </ThemedText>
            ) : null}

            <View style={styles.cards}>
              {plans.map((plan) => {
                const isCurrent = plan.id === subscription?.plan_id;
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
                    <ThemedText type={isPaid ? 'subtitle' : 'smallBold'}>
                      ${isPaid ? plan.price_monthly : 0}/mo
                    </ThemedText>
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

                  <ThemedView style={styles.featureList}>
                    {featureList.map((f, i) => {
                      const included = (plan.feature_list ?? []).includes(f);
                      return (
                        <View key={i} style={styles.featureRow}>
                          <View
                            style={[
                              styles.checkBox,
                              included
                                ? { borderColor: theme.premium, backgroundColor: theme.premium }
                                : { borderColor: theme.border },
                            ]}
                          >
                            {included && <Check size={11} color={theme.textOnPrimary} />}
                          </View>
                          <ThemedText
                            type="small"
                            themeColor={included ? undefined : 'textSecondary'}
                            style={styles.featureText}
                          >
                            {f}
                          </ThemedText>
                        </View>
                      );
                    })}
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
            </View>

            <PremiumButton
              title={t('features.readDetails')}
              fullWidth
              onPress={() => router.push(`${lhref('')}/account/features?kind=${kind}` as any)}
            />
          </>
        )}
      </RefreshableScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { justifyContent: 'center', alignItems: 'center', gap: Spacing.three, padding: Spacing.four },
  scroll: { padding: Spacing.four, gap: Spacing.two, width: '100%', maxWidth: 800, alignSelf: 'center' },
  // Plans flow side by side when each has room, and stack when the text/screen
  // gets tight (flexBasis is the minimum comfortable card width).
  cards: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three },
  planCard: {
    flexGrow: 1,
    flexBasis: 300,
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
  planName: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, flexShrink: 1 },
  featureList: { gap: Spacing.one, marginTop: Spacing.one },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  checkBox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureText: { flex: 1 },
  currentBadge: {
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.half,
    borderRadius: 12,
    alignSelf: 'flex-start',
  },
});
