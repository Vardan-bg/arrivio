import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useFocusEffect, useLocalSearchParams, router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';

import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { Segmented } from '@/components/segmented';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { AppColors } from '@/constants/colors';
import {
  getOrganizationById,
  updateOrganization,
} from '@/lib/api/organizations';
import { RequireRole } from '@/lib/guards';
import { getOrganizationQueues, getQueueReport, type QueueReport } from '@/lib/api/queues';
import type { Tables } from '@/types/database';

type Organization = Tables<'organizations'>;
type Queue = Tables<'queues'>;

type QueueTab = 'open' | 'closed';

export default function OrgDetailScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [org, setOrg] = useState<Organization | null>(null);
  const [queues, setQueues] = useState<Queue[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<QueueTab>('open');
  const [reports, setReports] = useState<Record<string, QueueReport>>({});

  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [saving, setSaving] = useState(false);

  const openQueues = useMemo(() => queues.filter((q) => q.status !== 'closed'), [queues]);
  const closedQueues = useMemo(() => queues.filter((q) => q.status === 'closed'), [queues]);

  const loadReports = useCallback((list: Queue[]) => {
    list.forEach((q) => {
      if (!reports[q.id]) {
        getQueueReport(q.id).then((r) => setReports((prev) => ({ ...prev, [q.id]: r })));
      }
    });
  }, [reports]);

  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      setLoading(true);
      Promise.all([
        getOrganizationById(id),
        getOrganizationQueues(id),
      ]).then(([orgData, queuesData]) => {
        setOrg(orgData);
        setQueues(queuesData);
        if (orgData) {
          setEditName(orgData.name ?? '');
          setEditDesc(orgData.description ?? '');
          setEditAddress(orgData.address ?? '');
        }
        setLoading(false);
      });
    }, [id])
  );

  async function handleSave() {
    if (!org || !editName.trim()) return;
    setSaving(true);
    const updated = await updateOrganization(org.id, {
      name: editName.trim(),
      description: editDesc.trim() || null,
      address: editAddress.trim() || null,
    });
    if (updated) setOrg(updated);
    setSaving(false);
    setEditing(false);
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

  return (
    <RequireRole role="owner">
      <SafeAreaView style={styles.container}>
        <Stack.Screen options={{ title: org.name }} />

      <ThemedView style={styles.orgHeader}>
        {editing ? (
          <ThemedView style={{ gap: Spacing.two }}>
            <ThemedInput
              style={styles.input}
              value={editName}
              onChangeText={setEditName}
              placeholder={t('org.name')}
            />
            <ThemedInput
              style={styles.input}
              value={editDesc}
              onChangeText={setEditDesc}
              placeholder={t('org.description')}
              multiline
            />
            <ThemedInput
              style={styles.input}
              value={editAddress}
              onChangeText={setEditAddress}
              placeholder={t('org.address')}
            />
            <ThemedView style={{ flexDirection: 'row', gap: Spacing.two }}>
              <Button title={saving ? t('common.saving') : t('common.save')} onPress={handleSave} disabled={saving || !editName.trim()} />
              <Button title={t('common.cancel')} variant="secondary" onPress={() => setEditing(false)} />
            </ThemedView>
          </ThemedView>
        ) : (
          <>
            <ThemedView style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <ThemedView style={{ flex: 1 }}>
                <ThemedText type="title">{org.name}</ThemedText>
                {org.description && <ThemedText>{org.description}</ThemedText>}
                {org.address && <ThemedText type="small">{org.address}</ThemedText>}
                <ThemedText type="small" style={{ marginTop: Spacing.half }}>
                  {(org.subscription_tier ?? 'free') === 'premium' ? '⭐ Premium' : 'Free'} — {((Number(org.commission_rate) ?? 0.03) * 100).toFixed(0)}% + ${Number(org.flat_fee ?? 0.5).toFixed(2)}/ticket
                </ThemedText>
              </ThemedView>
              <ThemedView style={{ gap: Spacing.one }}>
                <Button title={t('common.edit')} variant="secondary" onPress={() => setEditing(true)} />
                <Button title={t('org.subscription')} variant="secondary" onPress={() => router.push(`/(app)/organizations/${org.id}/subscription` as any)} />
                <Button title={t('org.payments')} variant="secondary" onPress={() => router.push(`/(app)/organizations/${org.id}/payments` as any)} />
                <Button title={t('org.analytics')} variant="secondary" onPress={() => router.push(`/(app)/organizations/${org.id}/analytics` as any)} />
                <Button title={t('org.assignments')} variant="secondary" onPress={() => router.push(`/(app)/organizations/${org.id}/assignments` as any)} />
              </ThemedView>
            </ThemedView>
          </>
        )}
      </ThemedView>

      <ThemedView style={styles.sectionHeader}>
        <ThemedText type="subtitle">{t('org.queues')}</ThemedText>
        <Button title={t('queue.create')} onPress={() => router.push(`/(app)/queues/create?orgId=${org.id}` as any)} />
      </ThemedView>

      <Segmented
        options={[
          { value: 'open', label: t('org.tabOpen', { count: openQueues.length }) },
          { value: 'closed', label: t('org.tabClosed', { count: closedQueues.length }) },
        ]}
        value={tab}
        onChange={(v) => { setTab(v); if (v === 'closed') loadReports(closedQueues); }}
      />

      <FlatList
        data={tab === 'open' ? openQueues : closedQueues}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <ThemedView style={styles.center}>
            <ThemedText>{tab === 'open' ? t('org.noQueues') : t('org.noClosedQueues')}</ThemedText>
          </ThemedView>
        }
        renderItem={({ item }) => (
          <ThemedView style={[styles.card, { borderColor: theme.border }]}>
            <Pressable onPress={() => router.push(`/(app)/owner/queues/${item.id}` as any)}>
              <ThemedView style={styles.cardMain}>
                <ThemedText type="subtitle">{item.name}</ThemedText>
                {item.description && <ThemedText>{item.description}</ThemedText>}
                <ThemedText type="small">
                  {t(`queue.modeName.${item.mode}`)} · {t(`queue.statusName.${item.status}`)}
                </ThemedText>
              </ThemedView>
            </Pressable>
            {tab === 'closed' && (() => {
              const r = reports[item.id];
              return (
                <ThemedView style={styles.reportRow}>
                  <ThemedText type="small">{t('org.reportTotal', { count: r?.total ?? 0 })}</ThemedText>
                  <ThemedText type="small">
                    {t('org.reportCompleted', { count: r?.completed ?? 0 })} · {t('org.reportCancelled', { count: r?.cancelled ?? 0 })}
                  </ThemedText>
                  {r?.lastActivity && (
                    <ThemedText type="small">{t('org.reportLast', { date: new Date(r.lastActivity).toLocaleString() })}</ThemedText>
                  )}
                </ThemedView>
              );
            })()}
            <ThemedView style={styles.cardActions}>
              <Button
                title={t('queue.manage.sectionOperators')}
                variant="secondary"
                onPress={() => router.push(`/(app)/owner/queues/${item.id}/operators` as any)}
              />
              <Button
                title={t('queue.manage.sectionAssignments')}
                variant="secondary"
                onPress={() => router.push(`/(app)/owner/queues/${item.id}/assignments` as any)}
              />
            </ThemedView>
            <ThemedView style={styles.cardActions}>
              <Button
                title={t('common.copyLink')}
                variant="ghost"
                onPress={async () => {
                  const base = typeof window !== 'undefined' ? `${window.location.protocol}//${window.location.host}` : '';
                  await Clipboard.setStringAsync(`${base}/queues/${item.id}/operator/sign-in`);
                }}
              />
              <Button
                title={t('common.open')}
                variant="ghost"
                onPress={() => router.push(`/(app)/user/queues/${item.id}` as any)}
              />
            </ThemedView>
          </ThemedView>
        )}
      />
      </SafeAreaView>
    </RequireRole>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.three, padding: Spacing.four },
  orgHeader: { padding: Spacing.four, borderBottomWidth: 1, borderBottomColor: AppColors.border, gap: Spacing.two },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
  },
  list: { padding: Spacing.four, gap: Spacing.two },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.two, borderWidth: 1 },
  cardMain: { gap: Spacing.one },
  cardActions: { flexDirection: 'row', gap: Spacing.two },
  reportRow: { gap: Spacing.half },
  input: {
    borderWidth: 1,
    borderColor: AppColors.inputBorder,
    borderRadius: 8,
    padding: Spacing.two,
    fontSize: 16,
  },
});
