import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { Button } from '@/components/button';
import { Segmented } from '@/components/segmented';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  createAdminPricingDiscount,
  createAdminPricingOverride,
  deleteAdminPricingDiscount,
  deleteAdminPricingOverride,
  getAdminPricing,
  saveAdminPricingBands,
  saveAdminPricingPlans,
  updateAdminPricingConfig,
  updateAdminPricingDiscount,
  updateAdminPricingOverride,
  type AdminPricing as AdminPricingData,
  type AdminPricingBand,
  type AdminPricingDiscount,
  type AdminPricingOverride,
} from '@/lib/api/admin';

type BandDraft = AdminPricingBand & { countries: string };

function parseCountries(value: string): string[] {
  return Array.from(
    new Set(
      value
        .split(/[\s,;]+/)
        .map((code) => code.trim().toUpperCase())
        .filter(Boolean),
    ),
  );
}

/**
 * Admin control surface for the database-backed price policy. Band edits and
 * country assignments replace the whole map atomically; overrides and discount
 * codes are individual rows so a mistake can be disabled without redeploying.
 */
export function AdminPricing() {
  const { t } = useTranslation();
  const theme = useTheme();
  const [data, setData] = useState<AdminPricingData | null>(null);
  const [bands, setBands] = useState<BandDraft[]>([]);
  const [planPrices, setPlanPrices] = useState<
    { id: string; name: string; kind: string; price: string }[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Captured once: React Compiler purity forbids reading the clock in render.
  const [today] = useState(() => new Date().toISOString().slice(0, 10));

  const [overridePlan, setOverridePlan] = useState('');
  const [overrideCountry, setOverrideCountry] = useState('');
  const [overrideAmount, setOverrideAmount] = useState('');
  const [overrideLabel, setOverrideLabel] = useState('');
  const [overrideStart, setOverrideStart] = useState('');
  const [overrideEnd, setOverrideEnd] = useState('');

  const [discountLabel, setDiscountLabel] = useState('');
  const [discountKind, setDiscountKind] = useState<'percent' | 'amount'>('percent');
  const [discountValue, setDiscountValue] = useState('');
  const [discountPlan, setDiscountPlan] = useState('');
  const [discountProduct, setDiscountProduct] = useState<'both' | 'owner' | 'consumer'>('both');
  const [discountCountries, setDiscountCountries] = useState('');
  const [discountMax, setDiscountMax] = useState('');
  const [discountPriority, setDiscountPriority] = useState('0');
  const [discountStart, setDiscountStart] = useState('');
  const [discountEnd, setDiscountEnd] = useState('');

  const load = useCallback(async () => {
    const next = await getAdminPricing();
    setData(next);
    setBands(
      next.bands.map((band) => ({
        ...band,
        countries: Object.entries(next.countryBands)
          .filter(([, bandId]) => bandId === band.id)
          .map(([code]) => code)
          .sort()
          .join(', '),
      })),
    );
    setPlanPrices(
      next.plans.map((plan) => ({
        id: plan.id,
        name: plan.name,
        kind: plan.kind,
        price: String(plan.price_monthly),
      })),
    );
    setOverridePlan((current) => current || next.plans[0]?.id || '');
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setLoading(true);
      load()
        .catch(() => active && setError(t('adminPricing.loadFailed')))
        .finally(() => active && setLoading(false));
      return () => {
        active = false;
      };
    }, [load, t]),
  );

  const plans = data?.plans ?? [];
  const productOptions = useMemo(
    () => [
      { value: 'both' as const, label: t('adminPricing.bothProducts') },
      { value: 'consumer' as const, label: t('adminPricing.consumerProduct') },
      { value: 'owner' as const, label: t('adminPricing.ownerProduct') },
    ],
    [t],
  );

  function patchBand(index: number, patch: Partial<BandDraft>) {
    setBands((current) => current.map((band, i) => (i === index ? { ...band, ...patch } : band)));
  }

  function addBand() {
    setBands((current) => [
      ...current,
      {
        id: `band_${current.length + 1}_${Date.now().toString(36)}`,
        label: 'New band',
        coefficient: 1,
        isDefault: false,
        sortOrder: current.length,
        countries: '',
      },
    ]);
  }

  function removeBand(index: number) {
    setBands((current) => current.filter((_, i) => i !== index));
  }

  function setDefault(index: number) {
    setBands((current) => current.map((band, i) => ({ ...band, isDefault: i === index })));
  }

  async function savePlans() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await saveAdminPricingPlans(
        planPrices.map((plan) => ({ id: plan.id, priceMonthly: Number(plan.price) || 0 })),
      );
      setNotice(t('adminPricing.savedVersion', { version: result.version }));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('adminPricing.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function saveBands() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const countryBands: Record<string, string> = {};
      for (const band of bands) {
        for (const code of parseCountries(band.countries)) countryBands[code] = band.id;
      }
      const result = await saveAdminPricingBands({
        bands: bands.map(({ countries: _countries, ...band }, index) => ({
          ...band,
          sortOrder: index,
        })),
        countryBands,
      });
      setNotice(t('adminPricing.savedVersion', { version: result.version }));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('adminPricing.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function addOverride() {
    if (!overridePlan || !overrideAmount) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await createAdminPricingOverride({
        planId: overridePlan,
        countryCode: overrideCountry.trim().toUpperCase() || null,
        amount: Number(overrideAmount),
        label: overrideLabel || null,
        startsAt: overrideStart || null,
        endsAt: overrideEnd || null,
        enabled: true,
      });
      setOverrideAmount('');
      setOverrideLabel('');
      setOverrideCountry('');
      setOverrideStart('');
      setOverrideEnd('');
      setNotice(t('adminPricing.overrideAdded'));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('adminPricing.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function toggleOverride(row: AdminPricingOverride) {
    setBusy(true);
    try {
      await updateAdminPricingOverride(row.id, { enabled: !row.enabled });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('adminPricing.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function removeOverride(row: AdminPricingOverride) {
    setBusy(true);
    try {
      await deleteAdminPricingOverride(row.id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('adminPricing.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function addDiscount() {
    if (!discountLabel.trim() || !discountValue) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await createAdminPricingDiscount({
        label: discountLabel.trim(),
        kind: discountKind,
        value: Number(discountValue),
        planId: discountPlan || null,
        subscriptionKind: discountProduct === 'both' ? null : discountProduct,
        countryCodes: parseCountries(discountCountries),
        maxRedemptions: discountMax ? Number(discountMax) : null,
        priority: Number(discountPriority) || 0,
        startsAt: discountStart || null,
        endsAt: discountEnd || null,
        enabled: true,
      });
      setDiscountLabel('');
      setDiscountValue('');
      setDiscountCountries('');
      setDiscountMax('');
      setDiscountPriority('0');
      setDiscountStart('');
      setDiscountEnd('');
      setNotice(t('adminPricing.discountAdded'));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('adminPricing.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function toggleDiscountsEnabled() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await updateAdminPricingConfig({
        discountsEnabled: !(data?.discountsEnabled ?? true),
      });
      setNotice(t('adminPricing.savedVersion', { version: result.version }));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('adminPricing.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function toggleDiscount(row: AdminPricingDiscount) {
    setBusy(true);
    try {
      await updateAdminPricingDiscount(row.id, { enabled: !row.enabled });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('adminPricing.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function removeDiscount(row: AdminPricingDiscount) {
    setBusy(true);
    try {
      await deleteAdminPricingDiscount(row.id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('adminPricing.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <ThemedView style={styles.center}>
        <ThemedText>{t('common.loading')}</ThemedText>
      </ThemedView>
    );
  }

  return (
    <View style={styles.root}>
      <ThemedText type="title">{t('adminPricing.title')}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {t('adminPricing.intro')}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {t('adminPricing.version', { version: data?.version ?? '' })}
      </ThemedText>
      {error ? (
        <ThemedText type="small" style={{ color: theme.danger }}>
          {error}
        </ThemedText>
      ) : null}
      {notice ? (
        <ThemedText type="small" style={{ color: theme.success }}>
          {notice}
        </ThemedText>
      ) : null}

      <ThemedView style={[styles.card, { borderColor: theme.border }]}>
        <ThemedText type="subtitle">{t('adminPricing.catalogTitle')}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {t('adminPricing.catalogHint')}
        </ThemedText>
        {planPrices.map((plan, index) => (
          <View key={plan.id} style={styles.inlineFields}>
            <ThemedText type="small" style={styles.grow}>
              {plan.name} · {plan.kind} · {plan.id}
            </ThemedText>
            <ThemedInput
              style={styles.shortField}
              keyboardType="decimal-pad"
              value={plan.price}
              onChangeText={(price) =>
                setPlanPrices((current) =>
                  current.map((row, i) => (i === index ? { ...row, price } : row)),
                )
              }
            />
          </View>
        ))}
        <Button
          title={busy ? t('common.loading') : t('adminPricing.saveCatalog')}
          onPress={savePlans}
          loading={busy}
          disabled={busy}
        />
      </ThemedView>

      <ThemedView style={[styles.card, { borderColor: theme.border }]}>
        <ThemedText type="subtitle">{t('adminPricing.bandsTitle')}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {t('adminPricing.bandsHint')}
        </ThemedText>
        {bands.map((band, index) => (
          <ThemedView key={band.id} style={[styles.rowCard, { borderColor: theme.border }]}>
            <View style={styles.bandHeader}>
              <ThemedText type="smallBold">{band.id}</ThemedText>
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected: band.isDefault }}
                onPress={() => setDefault(index)}
                style={[
                  styles.radio,
                  {
                    borderColor: band.isDefault ? theme.primary : theme.buttonBorder,
                    backgroundColor: band.isDefault ? theme.primary : 'transparent',
                  },
                ]}
              />
              <ThemedText type="small">{t('adminPricing.defaultBand')}</ThemedText>
              {!band.isDefault ? (
                <Button
                  title={t('adminPricing.remove')}
                  variant="ghost"
                  onPress={() => removeBand(index)}
                />
              ) : null}
            </View>
            <View style={styles.inlineFields}>
              <ThemedInput
                style={styles.field}
                placeholder={t('adminPricing.label')}
                value={band.label}
                onChangeText={(label) => patchBand(index, { label })}
              />
              <ThemedInput
                style={styles.shortField}
                placeholder="0.70"
                keyboardType="decimal-pad"
                value={String(band.coefficient)}
                onChangeText={(value) => patchBand(index, { coefficient: Number(value) || 0 })}
              />
            </View>
            <ThemedInput
              style={styles.countryField}
              placeholder={t('adminPricing.countriesPlaceholder')}
              value={band.countries}
              onChangeText={(countries) => patchBand(index, { countries })}
              multiline
            />
          </ThemedView>
        ))}
        <View style={styles.actions}>
          <Button title={t('adminPricing.addBand')} variant="secondary" onPress={addBand} />
          <Button
            title={busy ? t('common.loading') : t('adminPricing.saveBands')}
            onPress={saveBands}
            loading={busy}
            disabled={busy}
          />
        </View>
      </ThemedView>

      <ThemedView style={[styles.card, { borderColor: theme.border }]}>
        <ThemedText type="subtitle">{t('adminPricing.overridesTitle')}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {t('adminPricing.overridesHint')}
        </ThemedText>
        <View style={styles.chipRow}>
          {plans.map((plan) => (
            <Pressable
              key={plan.id}
              onPress={() => setOverridePlan(plan.id)}
              style={[
                styles.chip,
                {
                  borderColor: overridePlan === plan.id ? theme.primary : theme.buttonBorder,
                  backgroundColor:
                    overridePlan === plan.id ? theme.backgroundSelected : 'transparent',
                },
              ]}
            >
              <ThemedText type="small">{plan.name}</ThemedText>
            </Pressable>
          ))}
        </View>
        <View style={styles.inlineFields}>
          <ThemedInput
            style={styles.shortField}
            placeholder={t('adminPricing.countryPlaceholder')}
            value={overrideCountry}
            onChangeText={setOverrideCountry}
            autoCapitalize="characters"
          />
          <ThemedInput
            style={styles.shortField}
            placeholder={t('adminPricing.amount')}
            keyboardType="decimal-pad"
            value={overrideAmount}
            onChangeText={setOverrideAmount}
          />
          <ThemedInput
            style={styles.field}
            placeholder={t('adminPricing.label')}
            value={overrideLabel}
            onChangeText={setOverrideLabel}
          />
        </View>
        <View style={styles.inlineFields}>
          <ThemedInput
            style={styles.shortField}
            placeholder={t('adminPricing.startsAt', { date: today })}
            value={overrideStart}
            onChangeText={setOverrideStart}
          />
          <ThemedInput
            style={styles.shortField}
            placeholder={t('adminPricing.endsAt')}
            value={overrideEnd}
            onChangeText={setOverrideEnd}
          />
          <Button
            title={t('adminPricing.addOverride')}
            onPress={addOverride}
            disabled={busy || !overrideAmount}
          />
        </View>
        {data?.overrides.map((row) => (
          <View key={row.id} style={styles.listRow}>
            <ThemedText type="small" style={styles.grow}>
              {row.planId} · {row.countryCode ?? t('adminPricing.allCountries')} · {row.amount} USD
              · {row.label ?? ''}
            </ThemedText>
            <Button
              title={row.enabled ? t('adminPricing.disable') : t('adminPricing.enable')}
              variant="secondary"
              onPress={() => void toggleOverride(row)}
              disabled={busy}
            />
            <Button
              title={t('adminPricing.remove')}
              variant="ghost"
              onPress={() => void removeOverride(row)}
              disabled={busy}
            />
          </View>
        ))}
      </ThemedView>

      <ThemedView style={[styles.card, { borderColor: theme.border }]}>
        <ThemedText type="subtitle">{t('adminPricing.discountsTitle')}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {t('adminPricing.discountsHint')}
        </ThemedText>
        <Pressable
          accessibilityRole="switch"
          accessibilityState={{ checked: data?.discountsEnabled ?? true }}
          onPress={() => void toggleDiscountsEnabled()}
          style={styles.checkRow}
          disabled={busy}
        >
          <View
            style={[
              styles.checkbox,
              {
                borderColor: (data?.discountsEnabled ?? true) ? theme.primary : theme.buttonBorder,
                backgroundColor: (data?.discountsEnabled ?? true) ? theme.primary : 'transparent',
              },
            ]}
          />
          <ThemedText type="small">{t('adminPricing.discountsEnabled')}</ThemedText>
        </Pressable>
        <ThemedText type="small" themeColor="textSecondary">
          {t('adminPricing.discountsEnabledHint')}
        </ThemedText>
        <View style={styles.inlineFields}>
          <ThemedInput
            style={styles.field}
            placeholder={t('adminPricing.policyName')}
            value={discountLabel}
            onChangeText={setDiscountLabel}
          />
          <ThemedInput
            style={styles.shortField}
            placeholder={t('adminPricing.value')}
            keyboardType="decimal-pad"
            value={discountValue}
            onChangeText={setDiscountValue}
          />
        </View>
        <Segmented
          options={[
            { value: 'percent', label: t('adminPricing.percent') },
            { value: 'amount', label: t('adminPricing.fixedAmount') },
          ]}
          value={discountKind}
          onChange={(value) => setDiscountKind(value as 'percent' | 'amount')}
        />
        <Segmented
          options={productOptions}
          value={discountProduct}
          onChange={(value) => setDiscountProduct(value as typeof discountProduct)}
        />
        <View style={styles.chipRow}>
          {plans.map((plan) => (
            <Pressable
              key={plan.id}
              onPress={() => setDiscountPlan(discountPlan === plan.id ? '' : plan.id)}
              style={[
                styles.chip,
                {
                  borderColor: discountPlan === plan.id ? theme.primary : theme.buttonBorder,
                  backgroundColor:
                    discountPlan === plan.id ? theme.backgroundSelected : 'transparent',
                },
              ]}
            >
              <ThemedText type="small">{plan.name}</ThemedText>
            </Pressable>
          ))}
        </View>
        <ThemedInput
          style={styles.countryField}
          placeholder={t('adminPricing.countriesPlaceholder')}
          value={discountCountries}
          onChangeText={setDiscountCountries}
          multiline
        />
        <View style={styles.inlineFields}>
          <ThemedInput
            style={styles.shortField}
            placeholder={t('adminPricing.maxRedemptions')}
            keyboardType="number-pad"
            value={discountMax}
            onChangeText={setDiscountMax}
          />
          <ThemedInput
            style={styles.shortField}
            placeholder={t('adminPricing.priority')}
            keyboardType="number-pad"
            value={discountPriority}
            onChangeText={setDiscountPriority}
          />
          <ThemedInput
            style={styles.shortField}
            placeholder={t('adminPricing.startsAt', { date: today })}
            value={discountStart}
            onChangeText={setDiscountStart}
          />
          <ThemedInput
            style={styles.shortField}
            placeholder={t('adminPricing.endsAt')}
            value={discountEnd}
            onChangeText={setDiscountEnd}
          />
        </View>
        <Button
          title={t('adminPricing.addDiscount')}
          onPress={addDiscount}
          disabled={busy || !discountLabel.trim() || !discountValue}
        />
        {data?.discounts.map((row) => (
          <View key={row.id} style={styles.listRow}>
            <ThemedText type="small" style={styles.grow}>
              {row.label ?? row.code} ·{' '}
              {row.kind === 'percent' ? `${row.value}%` : `${row.value} USD`} ·{' '}
              {row.planId ?? row.subscriptionKind ?? t('adminPricing.allPlans')} ·{' '}
              {row.enabled ? t('adminPricing.enabled') : t('adminPricing.disabled')} ·{' '}
              {t('adminPricing.redemptions', { count: row.redemptions })}
            </ThemedText>
            <Button
              title={row.enabled ? t('adminPricing.disable') : t('adminPricing.enable')}
              variant="secondary"
              onPress={() => void toggleDiscount(row)}
              disabled={busy}
            />
            <Button
              title={t('adminPricing.remove')}
              variant="ghost"
              onPress={() => void removeDiscount(row)}
              disabled={busy}
            />
          </View>
        ))}
      </ThemedView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: Spacing.three, padding: Spacing.three },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.four },
  card: {
    borderWidth: 1,
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  rowCard: { borderWidth: 1, borderRadius: Spacing.two, padding: Spacing.two, gap: Spacing.two },
  bandHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, flexWrap: 'wrap' },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 2 },
  inlineFields: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, alignItems: 'center' },
  field: { flexGrow: 1, flexBasis: 180 },
  shortField: { width: 120 },
  countryField: { minHeight: 54, textAlignVertical: 'top' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: Spacing.two, paddingVertical: 4 },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    flexWrap: 'wrap',
    paddingVertical: Spacing.one,
  },
  grow: { flexGrow: 1, flexBasis: 220 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  checkbox: { width: 18, height: 18, borderRadius: 4, borderWidth: 1 },
});
