import { lhref } from '@/lib/i18n/href';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Check } from '@/components/icons';

import { AttndioLogo } from '@/components/attndio-logo';
import { PremiumButton } from '@/components/premium';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { RefreshableScrollView } from '@/components/refreshable';
import { SubscriptionRegion } from '@/components/subscription-region';
import { Spacing, contentColumn } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useRefresh } from '@/hooks/use-refresh';
import { useAuth } from '@/contexts/auth';
import { useLocation } from '@/contexts/location';
import {
  applyAccountSubscription,
  getAccountSubscription,
  getAccountPlansWithDiscount,
  getAccountRegion,
  getSubscriptionPromotions,
  type AccountSubscription,
  type PaymentsAvailability,
  type SubscriptionKind,
  type SubscriptionPlan,
  type SubscriptionPromotion,
} from '@/lib/api/account';
import { startSubscriptionRedirect, mockPaySubscription } from '@/lib/api/payment';
import { getPaymentProviderName } from '@/lib/payment';
import { openPaymentUrl } from '@/lib/payment/redirect';
import { formatDateTime } from '@/lib/datetime';
import { daysUntil, promoPhase } from '@/lib/subscription-promo';
import { selectedRegion } from '@/lib/location-region';
import type { AccountRegion } from '@/lib/subscription-pricing';

type Plan = SubscriptionPlan;

/**
 * The product this page sells follows the area the user is in — user area →
 * Personal (consumer), owner area → Business (owner) — with `?kind=` as an
 * explicit override (the header menu passes the area's kind). No in-page
 * product tabs: each product lives under its own area/route.
 */
export default function AccountSubscriptionScreen() {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const { activeView } = useAuth();
  const { location, locating, syncRegion, regionConfirmed } = useLocation();
  // An IP suggestion may preview prices without confirming or saving the region.
  const countryHint = selectedRegion({ ...location, confirmed: true })?.countryCode;
  const { kind: kindParam } = useLocalSearchParams<{ kind?: string }>();
  const kind: SubscriptionKind =
    kindParam === 'owner' || kindParam === 'consumer'
      ? kindParam
      : activeView === 'owner'
        ? 'owner'
        : 'consumer';
  const [subscription, setSubscription] = useState<AccountSubscription | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [accountRegion, setAccountRegion] = useState<AccountRegion | null>(null);
  // Optimistic default: an older backend without the field keeps the CTA live.
  const [payments, setPayments] = useState<PaymentsAvailability>({
    available: Platform.OS !== 'android',
    provider: 'ameria',
  });
  const loadRequest = useRef(0);
  const [promotions, setPromotions] = useState<SubscriptionPromotion[]>([]);
  // Captured at load time: React Compiler purity forbids Date.now() in render,
  // and "days left" must be consistent with the data just fetched.
  const [loadedAt, setLoadedAt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [upgrading, setUpgrading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (locating) return;
    const request = ++loadRequest.current;
    setLoading(true);
    setError(null);
    // Promo first: that endpoint syncs a due gift into the subscription row, so
    // reading the subscription afterwards avoids showing a stale free plan.
    // A failure there must never block the plan page (old backend / transient).
    try {
      await syncRegion();
      const promoRows = await getSubscriptionPromotions().catch(
        () => [] as SubscriptionPromotion[],
      );
      const [account, quoteResult, regionData] = await Promise.all([
        getAccountSubscription(kind),
        getAccountPlansWithDiscount(kind, countryHint),
        getAccountRegion(),
      ]);
      if (request !== loadRequest.current) return;
      setSubscription(account.subscription);
      // Android store release is free-only until Play Billing is implemented.
      setPayments(
        Platform.OS === 'android'
          ? { available: false, provider: 'disabled' }
          : (account.payments ?? { available: true, provider: 'ameria' }),
      );
      setPlans(quoteResult.plans);
      setAccountRegion(regionData.region);
      setPromotions(promoRows);
      setLoadedAt(Date.now());
    } catch {
      if (request === loadRequest.current) {
        setPlans([]);
        setAccountRegion(null);
        setError(t('account.regional.errors.load_failed'));
      }
    } finally {
      if (request === loadRequest.current) setLoading(false);
    }
  }, [kind, t, locating, syncRegion, countryHint]);

  useFocusEffect(
    useCallback(() => {
      void load();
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

    if (isPaid && !payments.available) {
      setUpgrading(false);
      return;
    }

    try {
      if (isPaid) {
        if (getPaymentProviderName() === 'mock') {
          const res = await mockPaySubscription({
            planId,
            quote: plan.pricing,
          });
          if (!res.success) {
            if (res.code === 'subscription_price_changed') await load();
            throw new Error(
              t(`account.regional.errors.${res.code ?? 'payment_failed'}`, {
                defaultValue: res.error ?? t('account.regional.errors.payment_failed'),
              }),
            );
          }
          if (res.subscription) setSubscription(res.subscription);
          // A paid plan supersedes a pending gift; refresh both in one pass.
          await load();
        } else {
          const res = await startSubscriptionRedirect({
            planId,
            quote: plan.pricing,
          });
          if (!res.success) {
            if (res.code === 'subscription_price_changed') await load();
            throw new Error(
              t(`account.regional.errors.${res.code ?? 'payment_failed'}`, {
                defaultValue: res.error ?? t('account.regional.errors.payment_failed'),
              }),
            );
          }
          if (res.redirectUrl) openPaymentUrl(res.redirectUrl);
        }
      } else {
        const updated = await applyAccountSubscription(planId);
        if (updated) setSubscription(updated);
        await load();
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
  const featureList = Array.from(new Set(plans.flatMap((p) => p.feature_list ?? [])));
  // Show the plan's display name, never its raw id (`consumer_free`).
  const currentPlan = plans.find((p) => p.id === subscription?.plan_id);
  const currentPlanName = currentPlan?.name ?? subscription?.plan_id ?? '';
  const isPaidPlan = Number(currentPlan?.price_monthly ?? 0) > 0;
  const promo = promotions.find((p) => p.kind === kind) ?? null;
  const promoState = promo ? promoPhase(promo, loadedAt) : null;
  const planEndsAt = subscription?.expires_at ?? null;
  const planEnded =
    loadedAt > 0 && planEndsAt != null && new Date(planEndsAt).getTime() <= loadedAt;
  const planDaysLeft = planEndsAt ? daysUntil(planEndsAt, loadedAt) : 0;
  const promoDaysLeft = promo?.expires_at ? daysUntil(promo.expires_at, loadedAt) : 0;
  const promoGrantIn = promo?.grant_at ? daysUntil(promo.grant_at, loadedAt) : 0;
  const showPromoBilling = promoState === 'pending' || promoState === 'active';
  const money = new Intl.NumberFormat(i18n.resolvedLanguage ?? 'en', {
    style: 'currency',
    currency: 'USD',
  });

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: t('account.subscription') }} />
      <RefreshableScrollView
        contentContainerStyle={styles.scroll}
        refreshing={refreshing}
        onRefresh={onRefresh}
      >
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
            {!payments.available ? (
              <ThemedView
                style={[
                  styles.noticeCard,
                  { borderColor: theme.premium, backgroundColor: theme.premiumSoft },
                ]}
              >
                <ThemedText type="smallBold">{t('account.payments.unavailableTitle')}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {t('account.payments.unavailableBody')}
                </ThemedText>
              </ThemedView>
            ) : null}

            <ThemedText type="small" style={{ marginBottom: Spacing.two }}>
              {t('org.currentPlan', { plan: currentPlanName })}
            </ThemedText>

            <ThemedView
              style={[
                styles.billingCard,
                { borderColor: showPromoBilling ? theme.premium : theme.border },
              ]}
            >
              <ThemedText type="smallBold">{t('account.billing.title')}</ThemedText>
              {loadedAt > 0 && promoState === 'pending' && promo ? (
                <ThemedText type="small" style={{ color: theme.premium }}>
                  {t('account.billing.promoPending', {
                    plan: promo.plan_name,
                    count: promoGrantIn,
                  })}
                </ThemedText>
              ) : null}
              {loadedAt > 0 && promoState === 'active' && promo ? (
                <ThemedText type="small" style={{ color: theme.premium }}>
                  {t('account.billing.promoActive', {
                    plan: promo.plan_name,
                    count: promoDaysLeft,
                    date: promo.expires_at ? formatDateTime(promo.expires_at) : '',
                  })}
                </ThemedText>
              ) : null}
              {loadedAt > 0 && promoState === 'ended' && promo ? (
                <ThemedText type="small" themeColor="textSecondary">
                  {t('account.billing.promoEnded', {
                    plan: promo.plan_name,
                    date: promo.expires_at ? formatDateTime(promo.expires_at) : '',
                  })}
                </ThemedText>
              ) : null}
              {isPaidPlan && promoState !== 'active' ? (
                planEnded ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    {t('account.billing.ended', {
                      date: planEndsAt ? formatDateTime(planEndsAt) : '',
                    })}
                  </ThemedText>
                ) : planEndsAt ? (
                  <ThemedText type="small">
                    {t('account.billing.paid', {
                      count: planDaysLeft,
                      date: formatDateTime(planEndsAt),
                    })}
                  </ThemedText>
                ) : null
              ) : null}
              {!isPaidPlan && !showPromoBilling && promoState !== 'ended' ? (
                <ThemedText type="small" themeColor="textSecondary">
                  {t('account.billing.free')}
                </ThemedText>
              ) : null}
              {isPaidPlan || showPromoBilling || promoState === 'ended' ? (
                <ThemedText type="small" themeColor="textSecondary">
                  {t('account.billing.autoRenewOff')} · {t('account.billing.autoRenewHint')}
                </ThemedText>
              ) : null}
            </ThemedView>

            {accountRegion ? (
              <ThemedView style={[styles.billingCard, { borderColor: theme.border }]}>
                <SubscriptionRegion region={accountRegion} />
              </ThemedView>
            ) : null}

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
                        {isPaid && <AttndioLogo size={20} color={theme.premium} />}
                        <ThemedText type="subtitle">{plan.name}</ThemedText>
                      </ThemedView>
                      <ThemedText type={isPaid ? 'subtitle' : 'smallBold'}>
                        {t('account.regional.monthly', {
                          price: money.format(Number(plan.price_monthly ?? 0)),
                        })}
                      </ThemedText>
                    </ThemedView>
                    {isPaid && plan.pricing && plan.pricing.discountAmount > 0 ? (
                      <ThemedText type="small" style={{ color: theme.success }}>
                        {t('account.discounts.priceBreakdown', {
                          list: money.format(plan.pricing.listAmount),
                          saved: money.format(plan.pricing.discountAmount),
                        })}
                      </ThemedText>
                    ) : null}
                    {isPaid && payments.available && getPaymentProviderName() !== 'mock' && (
                      <ThemedText type="small" themeColor="textSecondary">
                        {t('payment.twoStep.holdConsent', {
                          hold: money.format(
                            Number(
                              plan.pricing?.holdAmount ??
                                plan.base_price_monthly ??
                                plan.price_monthly,
                            ),
                          ),
                          price: money.format(Number(plan.price_monthly)),
                        })}
                      </ThemedText>
                    )}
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

                    {!isCurrent || (isPaid && planEnded) ? (
                      isPaid ? (
                        <PremiumButton
                          title={t(
                            isCurrent && planEnded
                              ? 'account.regional.subscribeAgain'
                              : 'org.upgrade',
                          )}
                          loading={upgrading}
                          disabled={
                            upgrading ||
                            !payments.available ||
                            !accountRegion?.countryCode ||
                            !regionConfirmed ||
                            locating
                          }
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
              href={`${lhref('')}/account/features?kind=${kind}`}
            />
          </>
        )}
      </RefreshableScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: {
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
  },
  scroll: { padding: Spacing.four, gap: Spacing.two, ...contentColumn() },
  noticeCard: {
    borderWidth: 1,
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.one,
    marginBottom: Spacing.two,
  },
  // Plans flow side by side when each has room, and stack when the text/screen
  // gets tight (flexBasis is the minimum comfortable card width).
  billingCard: {
    borderWidth: 1,
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.one,
    marginBottom: Spacing.two,
  },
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
