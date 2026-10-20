import { lhref } from '@/lib/i18n/href';
import { attendancePublicHref } from '@/lib/attendance-public-route';
import { getQueueModeConfig } from '@/lib/queue-modes';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useFocusEffect, useLocalSearchParams, router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { BarChart3, Pencil, Users } from 'lucide-react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { Segmented } from '@/components/segmented';
import { StatCard } from '@/components/stat-card';
import { emptyOrgForm, OrgForm, type OrgFormValue } from '@/components/org-form';
import { TranslationEditor, type TranslationEditorHandle } from '@/components/translation-editor';
import { EntityTranslationsStatus } from '@/components/entity-translations-status';
import { RefreshableFlatList } from '@/components/refreshable';
import { useRefresh } from '@/hooks/use-refresh';
import { ApiError } from '@/lib/api-client';
import { Spacing, contentColumn } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useLocalizedEntityName } from '@/hooks/use-localized-entity-name';
import {
  getOrganizationById,
  submitOrganizationForConfirmation,
  updateOrganization,
} from '@/lib/api/organizations';
import { formatDateTime } from '@/lib/datetime';
import { RequireRole } from '@/lib/guards';
import {
  getOrganizationQueues,
  getQueueReport,
  getQueuesLiveCounts,
  type QueueLiveCounts,
  type QueueReport,
} from '@/lib/api/queues';
import type { Organization, Queue } from '@/types/entities';

type QueueTab = 'open' | 'closed';

function ActionChip({
  icon,
  label,
  onPress,
}: {
  icon: React.ReactNode;
  label: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={[styles.actionChip, { borderColor: theme.border }]}
    >
      {icon}
      <ThemedText type="small">{label}</ThemedText>
    </Pressable>
  );
}

export default function OrgDetailScreen() {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [org, setOrg] = useState<Organization | null>(null);
  const [queues, setQueues] = useState<Queue[]>([]);
  const [counts, setCounts] = useState<Record<string, QueueLiveCounts>>({});
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<QueueTab>('open');
  const [reports, setReports] = useState<Record<string, QueueReport>>({});

  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<OrgFormValue>(emptyOrgForm);
  const trRef = useRef<TranslationEditorHandle>(null);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // Bumped after the content editor saves, so the title re-reads its translation.
  const [contentVersion, setContentVersion] = useState(0);
  const displayName = useLocalizedEntityName('org', id, org?.name ?? '', contentVersion);

  const patch = (p: Partial<OrgFormValue>) => setForm((prev) => ({ ...prev, ...p }));

  const openQueues = useMemo(() => queues.filter((q) => q.status !== 'closed'), [queues]);
  const closedQueues = useMemo(() => queues.filter((q) => q.status === 'closed'), [queues]);

  const totals = useMemo(() => {
    const active = queues.filter((q) => q.status === 'active').length;
    let waiting = 0;
    let serving = 0;
    for (const q of queues) {
      const c = counts[q.id];
      if (!c) continue;
      waiting += c.waiting;
      serving += c.called + c.inProgress;
    }
    return { active, waiting, serving };
  }, [queues, counts]);

  const loadReports = useCallback(
    (list: Queue[]) => {
      list.forEach((q) => {
        if (!reports[q.id]) {
          getQueueReport(q.id).then((r) => setReports((prev) => ({ ...prev, [q.id]: r })));
        }
      });
    },
    [reports],
  );

  const load = useCallback(() => {
    if (!id) return Promise.resolve();
    return Promise.all([getOrganizationById(id), getOrganizationQueues(id)])
      .then(async ([orgData, queuesData]) => {
        setOrg(orgData);
        setQueues(queuesData);
        if (orgData) {
          setForm({
            name: orgData.name ?? '',
            description: orgData.description ?? '',
            category: orgData.category ?? '',
            country: orgData.country ?? '',
            countryCode: orgData.country_code ?? '',
            city: orgData.city ?? '',
            stateRegion: orgData.state_region ?? '',
            address: orgData.address ?? '',
            postcode: orgData.postcode ?? '',
            latitude: orgData.latitude,
            longitude: orgData.longitude,
            contactEmail: orgData.contact_email ?? '',
            contactPhone: orgData.contact_phone ?? '',
            website: orgData.website ?? '',
            registrationId: orgData.registration_id ?? '',
          });
        }
        if (queuesData.length > 0) {
          setCounts(await getQueuesLiveCounts(queuesData.map((q) => q.id)));
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      void load();
    }, [load]),
  );

  const { refreshing, onRefresh } = useRefresh(load);

  async function handleSave() {
    if (!org || !form.name.trim()) return;
    setSaving(true);
    // The translatable text + location block is owned by TranslationEditor
    // (canonical columns included); this form saves only non-text fields so it
    // cannot clobber a just-saved translation.
    const updated = await updateOrganization(org.id, {
      category: form.category || null,
      contact_email: form.contactEmail.trim() || null,
      contact_phone: form.contactPhone.trim() || null,
      website: form.website.trim() || null,
      registration_id: form.registrationId.trim() || null,
    });
    if (updated) setOrg(updated);
    await trRef.current?.saveAll();
    setContentVersion((v) => v + 1);
    setSaving(false);
    setEditing(false);
  }

  async function handleSubmit() {
    if (!org) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const updated = await submitOrganizationForConfirmation(org.id);
      if (updated) setOrg(updated);
    } catch (e) {
      const err = e as ApiError;
      const missing = (err.details as { missing?: string[] } | undefined)?.missing;
      if (err.code === 'org_incomplete' && missing?.length) {
        setSubmitError(
          t('org.submitMissing', {
            fields: missing
              .map((k) => t(`org.field${k.charAt(0).toUpperCase()}${k.slice(1)}`))
              .join(', '),
          }),
        );
      } else {
        setSubmitError(t('common.error'));
      }
    }
    setSubmitting(false);
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
        <ThemedView style={styles.center}>
          <ThemedText>{t('common.loading')}</ThemedText>
        </ThemedView>
      </SafeAreaView>
    );
  }

  if (!org) {
    return (
      <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
        <ThemedView style={styles.center}>
          <ThemedText>{t('common.notFound')}</ThemedText>
        </ThemedView>
      </SafeAreaView>
    );
  }

  return (
    <RequireRole role="owner">
      <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
        <Stack.Screen options={{ title: displayName || t('org.detail') }} />

        <RefreshableFlatList
          data={tab === 'open' ? openQueues : closedQueues}
          keyExtractor={(item) => item.id}
          refreshing={refreshing}
          onRefresh={onRefresh}
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            <View style={styles.headerBlock}>
              <EntityTranslationsStatus entity="org" id={org.id} />
              {editing ? (
                <View style={{ gap: Spacing.two }}>
                  <OrgForm value={form} onPatch={patch} hideText hideLocation />
                  <TranslationEditor ref={trRef} kind="org" id={org.id} includeLocation />
                  <View style={{ flexDirection: 'row', gap: Spacing.two }}>
                    <Button
                      title={saving ? t('common.saving') : t('common.save')}
                      onPress={handleSave}
                      disabled={saving || !form.name.trim()}
                    />
                    <Button
                      title={t('common.cancel')}
                      variant="secondary"
                      onPress={() => setEditing(false)}
                    />
                  </View>
                </View>
              ) : (
                <>
                  <View style={styles.titleRow}>
                    <ThemedText style={styles.orgTitle} numberOfLines={1}>
                      {displayName}
                    </ThemedText>
                    {org.status !== 'confirmed' && (
                      <View style={[styles.planBadge, { borderColor: theme.warning }]}>
                        <ThemedText type="small" style={{ color: theme.warning }}>
                          {t(`org.status.${org.status}`)}
                        </ThemedText>
                      </View>
                    )}
                  </View>

                  {(org.description || org.address) && (
                    <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                      {[org.description, org.address].filter(Boolean).join(' · ')}
                    </ThemedText>
                  )}

                  <View style={styles.actionsRow}>
                    <ActionChip
                      icon={<Pencil size={14} color={theme.primary} />}
                      label={t('common.edit')}
                      onPress={() => setEditing(true)}
                    />
                    <ActionChip
                      icon={<BarChart3 size={14} color={theme.primary} />}
                      label={t('org.analytics')}
                      onPress={() =>
                        router.push(`${lhref('')}/organizations/${org.id}/analytics` as any)
                      }
                    />
                    <ActionChip
                      icon={<Users size={14} color={theme.primary} />}
                      label={t('org.assignments')}
                      onPress={() =>
                        router.push(`${lhref('')}/organizations/${org.id}/assignments` as any)
                      }
                    />
                  </View>

                  <View style={styles.statsRow}>
                    <StatCard
                      value={queues.length}
                      label={t('home.statsQueues', { count: queues.length })}
                      sub={t('home.activeCount', { count: totals.active })}
                    />
                    <StatCard value={totals.waiting} label={t('home.statsWaiting')} />
                    <StatCard value={totals.serving} label={t('home.statsServing')} />
                  </View>

                  {org.status !== 'confirmed' && (
                    <ThemedView style={[styles.confirmBox, { borderColor: theme.warning }]}>
                      <ThemedText type="smallBold">{t(`org.status.${org.status}`)}</ThemedText>
                      <ThemedText type="small" themeColor="textSecondary">
                        {org.status === 'pending'
                          ? t('org.submitPending')
                          : org.status === 'rejected'
                            ? org.review_note || t('org.submitRejected')
                            : t('org.submitHint')}
                      </ThemedText>
                      {(org.status === 'draft' || org.status === 'rejected') && (
                        <Button
                          title={submitting ? t('common.saving') : t('org.submit')}
                          onPress={handleSubmit}
                          disabled={submitting}
                        />
                      )}
                      {submitError && (
                        <ThemedText type="small" themeColor="danger">
                          {submitError}
                        </ThemedText>
                      )}
                    </ThemedView>
                  )}
                </>
              )}

              <Button
                title={t('discoverability.title')}
                variant="secondary"
                onPress={() =>
                  router.push(lhref(`/discoverability/organization/${org.id}`) as never)
                }
              />
              <View style={styles.sectionHeader}>
                <ThemedText type="smallBold" themeColor="textSecondary">
                  {t('org.queues')}
                </ThemedText>
                <Button
                  title={t('queue.create')}
                  onPress={() => router.push(`${lhref('')}/queues/create?orgId=${org.id}` as any)}
                />
              </View>

              <Segmented
                options={[
                  { value: 'open', label: t('org.tabOpen', { count: openQueues.length }) },
                  { value: 'closed', label: t('org.tabClosed', { count: closedQueues.length }) },
                ]}
                value={tab}
                onChange={(v) => {
                  setTab(v);
                  if (v === 'closed') loadReports(closedQueues);
                }}
              />
            </View>
          }
          ListEmptyComponent={
            <View style={styles.center}>
              <ThemedText>
                {tab === 'open' ? t('org.noQueues') : t('org.noClosedQueues')}
              </ThemedText>
            </View>
          }
          renderItem={({ item }) => {
            const live = counts[item.id];
            const waitingNow = live?.waiting ?? 0;
            const servingNow = (live?.called ?? 0) + (live?.inProgress ?? 0);
            return (
              <ThemedView style={[styles.card, { borderColor: theme.border }]}>
                <Pressable
                  onPress={() => router.push(`${lhref('')}/owner/queues/${item.id}/manage` as any)}
                  accessibilityRole="button"
                >
                  <ThemedText style={styles.queueTitle}>{item.name}</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {t(`queue.modeName.${item.mode}`)} · {t(`queue.statusName.${item.status}`)}
                    {waitingNow > 0 ? ` · ${t('queue.waiting', { count: waitingNow })}` : ''}
                    {servingNow > 0 ? ` · ${t('home.statsServing')} ${servingNow}` : ''}
                  </ThemedText>
                  {tab === 'closed' &&
                    (() => {
                      const r = reports[item.id];
                      return (
                        <View style={styles.reportRow}>
                          <ThemedText type="small">
                            {t('org.reportTotal', { count: r?.total ?? 0 })}
                          </ThemedText>
                          <ThemedText type="small">
                            {t('org.reportCompleted', { count: r?.completed ?? 0 })} ·{' '}
                            {t('org.reportCancelled', { count: r?.cancelled ?? 0 })}
                          </ThemedText>
                          {r?.lastActivity && (
                            <ThemedText type="small">
                              {t('org.reportLast', { date: formatDateTime(r.lastActivity) })}
                            </ThemedText>
                          )}
                        </View>
                      );
                    })()}
                </Pressable>
                <View style={styles.cardActions}>
                  <Button
                    title={t('queue.manage.title')}
                    onPress={() =>
                      router.push(`${lhref('')}/owner/queues/${item.id}/manage` as any)
                    }
                  />
                  <Button
                    title={t('common.open')}
                    variant="secondary"
                    onPress={async () => {
                      const href = getQueueModeConfig(item.mode).occurrences
                        ? await attendancePublicHref(item.id, i18n.language).catch(() => null)
                        : `${lhref('/queues/')}${item.id}`;
                      router.push((href ?? lhref(`/owner/queues/${item.id}/manage`)) as never);
                    }}
                  />
                  <Button
                    title={t('common.copyLink')}
                    variant="ghost"
                    onPress={async () => {
                      const base =
                        typeof window !== 'undefined'
                          ? `${window.location.protocol}//${window.location.host}`
                          : '';
                      await Clipboard.setStringAsync(
                        `${base}${lhref('/queues/' + item.id + '/operator/sign-in')}`,
                      );
                    }}
                  />
                </View>
              </ThemedView>
            );
          }}
        />
      </SafeAreaView>
    </RequireRole>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: {
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.four,
  },
  list: { padding: Spacing.four, gap: Spacing.three, ...contentColumn() },
  headerBlock: { gap: Spacing.three },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.two,
  },
  orgTitle: { flex: 1, fontSize: 24, fontWeight: '700', lineHeight: 30 },
  planBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.half,
    borderRadius: 999,
    borderWidth: 1,
  },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  actionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: 999,
    borderWidth: 1,
  },
  statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three },
  confirmBox: {
    padding: Spacing.three,
    borderRadius: Spacing.three,
    borderWidth: 1,
    gap: Spacing.two,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  card: { padding: Spacing.three, borderRadius: Spacing.three, borderWidth: 1, gap: Spacing.two },
  queueTitle: { fontSize: 18, fontWeight: '700', lineHeight: 24 },
  reportRow: { gap: Spacing.half, marginTop: Spacing.one },
  cardActions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
