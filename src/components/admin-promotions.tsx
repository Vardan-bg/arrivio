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
import { getAccountPlans, type SubscriptionKind, type SubscriptionPlan } from '@/lib/api/account';
import {
  createAdminPromotion,
  deleteAdminPromotion,
  getAdminPromotions,
  updateAdminPromotion,
  type AdminPromoCampaign,
} from '@/lib/api/admin';

type FormState = {
  label: string;
  kind: SubscriptionKind;
  planId: string;
  delayDays: string;
  durationDays: string;
  title: string;
  body: string;
  enabled: boolean;
};

const EMPTY_FORM: FormState = {
  label: '',
  kind: 'consumer',
  planId: '',
  delayDays: '3',
  durationDays: '50',
  title: '',
  body: '',
  enabled: true,
};

function highestPlan(plans: SubscriptionPlan[]): string {
  // `/api/account/plans` is ordered by the plan's sort order, so the last one
  // is the ceiling of the kind.
  return plans[plans.length - 1]?.id ?? '';
}

/**
 * Admin console tab for the delayed welcome gift. Campaigns are the only
 * source of promo behavior: deleting or disabling one stops gifts that have
 * not activated yet. One campaign can be enabled per product kind; enabling a
 * campaign disables the previous one (the backend does this atomically).
 */
export function AdminPromotions() {
  const { t } = useTranslation();
  const theme = useTheme();
  const [campaigns, setCampaigns] = useState<AdminPromoCampaign[]>([]);
  const [plans, setPlans] = useState<Record<SubscriptionKind, SubscriptionPlan[]>>({
    owner: [],
    consumer: [],
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [campaignRows, ownerPlans, consumerPlans] = await Promise.all([
      getAdminPromotions(),
      getAccountPlans('owner'),
      getAccountPlans('consumer'),
    ]);
    setCampaigns(campaignRows);
    setPlans({ owner: ownerPlans, consumer: consumerPlans });
    setForm((current) =>
      current.planId
        ? current
        : {
            ...current,
            planId: highestPlan(
              current.kind === 'owner' ? ownerPlans : consumerPlans,
            ),
          },
    );
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      load()
        .catch(() => {
          if (active) setError(t('adminPromo.loadFailed'));
        })
        .finally(() => {
          if (active) setLoading(false);
        });
      return () => {
        active = false;
      };
    }, [load, t]),
  );

  const kindPlans = plans[form.kind] ?? [];
  const kindOptions = useMemo(
    () => [
      { value: 'consumer' as const, label: t('adminPromo.kindConsumer') },
      { value: 'owner' as const, label: t('adminPromo.kindOwner') },
    ],
    [t],
  );

  function patchForm(patch: Partial<FormState>) {
    setForm((current) => ({ ...current, ...patch }));
  }

  function changeKind(kind: SubscriptionKind) {
    patchForm({ kind, planId: highestPlan(plans[kind] ?? []) });
  }

  function resetForm() {
    setEditingId(null);
    setError(null);
    // Keep the kind the admin was working on; only the fields reset.
    setForm((current) => ({
      ...EMPTY_FORM,
      kind: current.kind,
      planId: highestPlan(plans[current.kind] ?? []),
    }));
  }

  function startEdit(campaign: AdminPromoCampaign) {
    setEditingId(campaign.id);
    setError(null);
    setConfirmDeleteId(null);
    setForm({
      label: campaign.label,
      kind: campaign.kind,
      planId: campaign.plan_id,
      delayDays: String(campaign.delay_days),
      durationDays: String(campaign.duration_days),
      title: campaign.title ?? '',
      body: campaign.body ?? '',
      enabled: campaign.enabled,
    });
  }

  async function save() {
    const delayText = form.delayDays.trim();
    const durationText = form.durationDays.trim();
    const delayDays = Number(delayText);
    const durationDays = Number(durationText);
    if (
      !delayText ||
      !durationText ||
      !Number.isInteger(delayDays) ||
      delayDays < 0 ||
      delayDays > 365 ||
      !Number.isInteger(durationDays) ||
      durationDays < 1 ||
      durationDays > 3650 ||
      !form.label.trim() ||
      !form.planId
    ) {
      setError(t('adminPromo.invalid'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const input = {
        label: form.label.trim(),
        kind: form.kind,
        planId: form.planId,
        delayDays,
        durationDays,
        title: form.title.trim() || null,
        body: form.body.trim() || null,
        enabled: form.enabled,
      };
      if (editingId) await updateAdminPromotion(editingId, input);
      else await createAdminPromotion(input);
      await load();
      resetForm();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  async function toggle(campaign: AdminPromoCampaign) {
    setError(null);
    try {
      await updateAdminPromotion(campaign.id, { enabled: !campaign.enabled });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function remove(id: string) {
    setError(null);
    try {
      await deleteAdminPromotion(id);
      setConfirmDeleteId(null);
      if (editingId === id) resetForm();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <View style={styles.container}>
      <ThemedText type="small" themeColor="textSecondary">
        {t('adminPromo.intro')}
      </ThemedText>

      <ThemedView
        testID="admin-promo-form"
        style={[styles.card, { borderColor: editingId ? theme.premium : theme.border }]}
      >
        <ThemedText type="smallBold">
          {editingId ? t('adminPromo.editTitle') : t('adminPromo.newTitle')}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {t('adminPromo.activeOne')}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {t('adminPromo.snapshotHint')}
        </ThemedText>

        <ThemedInput
          label={t('adminPromo.label')}
          value={form.label}
          onChangeText={(label) => patchForm({ label })}
          placeholder={t('adminPromo.labelPlaceholder')}
        />

        <ThemedText type="small">{t('adminPromo.kind')}</ThemedText>
        <Segmented options={kindOptions} value={form.kind} onChange={changeKind} />

        <ThemedText type="small">{t('adminPromo.plan')}</ThemedText>
        <View style={styles.chipsRow}>
          {kindPlans.map((plan) => {
            const active = plan.id === form.planId;
            return (
              <Pressable
                key={plan.id}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => patchForm({ planId: plan.id })}
                style={[
                  styles.chip,
                  { borderColor: active ? theme.primary : theme.border },
                  active && { backgroundColor: theme.primary },
                ]}
              >
                <ThemedText type="small" style={active ? { color: theme.textOnPrimary } : undefined}>
                  {plan.name}
                </ThemedText>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.twoCols}>
          <View style={styles.col}>
            <ThemedInput
              label={t('adminPromo.delay')}
              value={form.delayDays}
              onChangeText={(delayDays) => patchForm({ delayDays })}
              keyboardType="number-pad"
              placeholder="3"
            />
          </View>
          <View style={styles.col}>
            <ThemedInput
              label={t('adminPromo.duration')}
              value={form.durationDays}
              onChangeText={(durationDays) => patchForm({ durationDays })}
              keyboardType="number-pad"
              placeholder="50"
            />
          </View>
        </View>

        <ThemedInput
          label={t('adminPromo.titleField')}
          value={form.title}
          onChangeText={(title) => patchForm({ title })}
          placeholder={t('adminPromo.titlePlaceholder')}
        />
        <ThemedInput
          label={t('adminPromo.bodyField')}
          value={form.body}
          onChangeText={(body) => patchForm({ body })}
          placeholder={t('adminPromo.bodyPlaceholder')}
          multiline
          numberOfLines={3}
          style={styles.multiline}
        />
        <ThemedText type="small" themeColor="textSecondary">
          {t('adminPromo.placeholders')}
        </ThemedText>

        <Pressable
          accessibilityRole="switch"
          accessibilityState={{ checked: form.enabled }}
          onPress={() => patchForm({ enabled: !form.enabled })}
          style={[
            styles.chip,
            {
              borderColor: form.enabled ? theme.success : theme.border,
              alignSelf: 'flex-start',
            },
          ]}
        >
          <ThemedText type="small" style={form.enabled ? { color: theme.success } : undefined}>
            {form.enabled ? t('adminPromo.enabled') : t('adminPromo.disabled')}
          </ThemedText>
        </Pressable>

        {error ? (
          <ThemedText type="small" style={{ color: theme.danger }}>
            {error}
          </ThemedText>
        ) : null}

        <View style={styles.actions}>
          <Button
            title={editingId ? t('adminPromo.save') : t('adminPromo.create')}
            loading={saving}
            disabled={saving}
            onPress={() => void save()}
          />
          {editingId ? (
            <Button title={t('adminPromo.cancel')} variant="secondary" onPress={resetForm} />
          ) : null}
        </View>
      </ThemedView>

      {loading ? (
        <ThemedText type="small" themeColor="textSecondary">
          {t('common.loading')}
        </ThemedText>
      ) : campaigns.length === 0 ? (
        <ThemedText type="small" themeColor="textSecondary">
          {t('adminPromo.empty')}
        </ThemedText>
      ) : (
        campaigns.map((campaign) => (
          <ThemedView
            key={campaign.id}
            testID={`admin-promo-${campaign.id}`}
            style={[styles.card, { borderColor: campaign.enabled ? theme.premium : theme.border }]}
          >
            <View style={styles.rowBetween}>
              <ThemedText style={styles.rowTitle} numberOfLines={1}>
                {campaign.label}
              </ThemedText>
              <View
                style={[
                  styles.tag,
                  { borderColor: campaign.enabled ? theme.success : theme.border },
                ]}
              >
                <ThemedText
                  type="small"
                  style={campaign.enabled ? { color: theme.success } : { color: theme.textSecondary }}
                >
                  {campaign.enabled ? t('adminPromo.enabled') : t('adminPromo.disabled')}
                </ThemedText>
              </View>
            </View>
            <ThemedText type="small" themeColor="textSecondary">
              {t(`adminPromo.kind${campaign.kind === 'owner' ? 'Owner' : 'Consumer'}`)}
              {' · '}
              {campaign.plan_name}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {t('adminPromo.timing', {
                delay: campaign.delay_days,
                duration: campaign.duration_days,
              })}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {t('adminPromo.pending', { count: campaign.pending_count })}
              {' · '}
              {t('adminPromo.granted', { count: campaign.granted_count })}
            </ThemedText>
            {campaign.title || campaign.body ? (
              <ThemedText type="small" numberOfLines={2}>
                {[campaign.title, campaign.body].filter(Boolean).join(' — ')}
              </ThemedText>
            ) : null}

            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('adminPromo.edit')}
                onPress={() => startEdit(campaign)}
                style={[styles.chip, { borderColor: theme.border }]}
              >
                <ThemedText type="small">{t('adminPromo.edit')}</ThemedText>
              </Pressable>
              <Pressable
                testID={`admin-promo-toggle-${campaign.id}`}
                accessibilityRole="button"
                accessibilityLabel={
                  campaign.enabled ? t('adminPromo.disable') : t('adminPromo.enable')
                }
                onPress={() => void toggle(campaign)}
                style={[styles.chip, { borderColor: theme.border }]}
              >
                <ThemedText type="small">
                  {campaign.enabled ? t('adminPromo.disable') : t('adminPromo.enable')}
                </ThemedText>
              </Pressable>
              {confirmDeleteId === campaign.id ? (
                <Button
                  title={t('adminPromo.confirmDelete')}
                  variant="danger"
                  onPress={() => void remove(campaign.id)}
                />
              ) : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('adminPromo.delete')}
                  onPress={() => setConfirmDeleteId(campaign.id)}
                  style={[styles.chip, { borderColor: theme.border }]}
                >
                  <ThemedText type="small" style={{ color: theme.danger }}>
                    {t('adminPromo.delete')}
                  </ThemedText>
                </Pressable>
              )}
            </View>
          </ThemedView>
        ))
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: Spacing.three },
  card: { padding: Spacing.three, borderRadius: Spacing.three, borderWidth: 1, gap: Spacing.two },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.one },
  chip: {
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
    borderRadius: 999,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  twoCols: { flexDirection: 'row', gap: Spacing.two },
  col: { flex: 1, minWidth: 120 },
  multiline: { minHeight: 76, textAlignVertical: 'top' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, alignItems: 'center' },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  rowTitle: { flex: 1, fontWeight: '700' },
  tag: { paddingHorizontal: Spacing.two, paddingVertical: 2, borderRadius: 999, borderWidth: 1 },
});
