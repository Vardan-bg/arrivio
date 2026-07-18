import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useFocusEffect, useLocalSearchParams, router } from 'expo-router';

import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import {
  getOrganizationById,
  updateOrganization,
} from '@/lib/api/organizations';
import { getOrganizationQueues, getQueueReport, type QueueReport } from '@/lib/api/queues';
import type { Tables } from '@/types/database';

type Organization = Tables<'organizations'>;
type Queue = Tables<'queues'>;

export default function OrgDetailScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [org, setOrg] = useState<Organization | null>(null);
  const [queues, setQueues] = useState<Queue[]>([]);
  const [loading, setLoading] = useState(true);
  const [showClosed, setShowClosed] = useState(false);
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
              <Pressable style={styles.primaryBtn} onPress={handleSave} disabled={saving || !editName.trim()}>
                <ThemedText style={styles.btnText}>{saving ? t('common.saving') : t('common.save')}</ThemedText>
              </Pressable>
              <Pressable style={styles.secondaryBtn} onPress={() => setEditing(false)}>
                <ThemedText style={styles.btnText}>{t('common.cancel')}</ThemedText>
              </Pressable>
            </ThemedView>
          </ThemedView>
        ) : (
          <>
            <ThemedView style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <ThemedView style={{ flex: 1 }}>
                <ThemedText type="title">{org.name}</ThemedText>
                {org.description && <ThemedText>{org.description}</ThemedText>}
                {org.address && <ThemedText type="small">{org.address}</ThemedText>}
              </ThemedView>
              <Pressable style={styles.editBtn} onPress={() => setEditing(true)}>
                <ThemedText style={styles.btnText}>{t('common.edit')}</ThemedText>
              </Pressable>
            </ThemedView>

            <ThemedView style={{ flexDirection: 'row', gap: Spacing.two, marginTop: Spacing.two }}>
            </ThemedView>
          </>
        )}
      </ThemedView>

      <ThemedView style={styles.sectionHeader}>
        <ThemedText type="subtitle">{t('org.queues')}</ThemedText>
        <Pressable
          style={styles.primaryBtn}
          onPress={() => router.push(`/(app)/queues/create?orgId=${org.id}` as any)}
        >
          <ThemedText style={styles.btnText}>{t('queue.create')}</ThemedText>
        </Pressable>
      </ThemedView>

      <FlatList
        data={openQueues}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <ThemedView style={styles.center}>
            <ThemedText>{t('org.noQueues')}</ThemedText>
          </ThemedView>
        }
        renderItem={({ item }) => (
          <ThemedView type="backgroundElement" style={styles.card}>
            <Pressable onPress={() => router.push(`/(app)/owner/queues/${item.id}` as any)}>
              <ThemedView style={styles.cardMain}>
                <ThemedText type="subtitle">{item.name}</ThemedText>
                {item.description && <ThemedText>{item.description}</ThemedText>}
                <ThemedText type="small">
                  {t(`queue.modeName.${item.mode}`)} · {t(`queue.statusName.${item.status}`)}
                </ThemedText>
              </ThemedView>
            </Pressable>
            <ThemedView style={styles.cardActions}>
              <Pressable
                style={styles.actionBtn}
                onPress={() => router.push(`/(app)/owner/queues/${item.id}/operators` as any)}
              >
                <ThemedText style={styles.btnText}>{t('queue.manage.sectionOperators')}</ThemedText>
              </Pressable>
              <Pressable
                style={styles.actionBtn}
                onPress={() => router.push(`/(app)/owner/queues/${item.id}/assignments` as any)}
              >
                <ThemedText style={styles.btnText}>{t('queue.manage.sectionAssignments')}</ThemedText>
              </Pressable>
            </ThemedView>
          </ThemedView>
        )}
        ListFooterComponent={
          closedQueues.length > 0 ? (
            <ThemedView style={styles.closedSection}>
              <Pressable style={styles.closedHeader} onPress={() => { setShowClosed(!showClosed); if (!showClosed) loadReports(closedQueues); }}>
                <ThemedText type="subtitle">{t('org.closedQueues')} ({closedQueues.length})</ThemedText>
                <ThemedText>{showClosed ? '▲' : '▼'}</ThemedText>
              </Pressable>
              {showClosed && closedQueues.map((q) => {
                const r = reports[q.id];
                return (
                  <ThemedView key={q.id} type="backgroundElement" style={styles.card}>
                    <Pressable onPress={() => router.push(`/(app)/owner/queues/${q.id}` as any)}>
                      <ThemedView style={styles.cardMain}>
                        <ThemedText type="subtitle">{q.name}</ThemedText>
                        {q.description && <ThemedText>{q.description}</ThemedText>}
                        <ThemedText type="small">
                          {t(`queue.modeName.${q.mode}`)} · {t(`queue.statusName.${q.status}`)}
                        </ThemedText>
                      </ThemedView>
                    </Pressable>
                    <ThemedView style={styles.reportRow}>
                      <ThemedText type="small">
                        {t('org.reportTotal', { count: r?.total ?? 0 })}
                      </ThemedText>
                      <ThemedText type="small">
                        {t('org.reportCompleted', { count: r?.completed ?? 0 })} · {t('org.reportCancelled', { count: r?.cancelled ?? 0 })}
                      </ThemedText>
                      {r?.lastActivity && (
                        <ThemedText type="small">
                          {t('org.reportLast', { date: new Date(r.lastActivity).toLocaleString() })}
                        </ThemedText>
                      )}
                    </ThemedView>
                    <ThemedView style={styles.cardActions}>
                      <Pressable
                        style={styles.actionBtn}
                        onPress={() => router.push(`/(app)/owner/queues/${q.id}/operators` as any)}
                      >
                        <ThemedText style={styles.btnText}>{t('queue.manage.sectionOperators')}</ThemedText>
                      </Pressable>
                      <Pressable
                        style={styles.actionBtn}
                        onPress={() => router.push(`/(app)/owner/queues/${q.id}/assignments` as any)}
                      >
                        <ThemedText style={styles.btnText}>{t('queue.manage.sectionAssignments')}</ThemedText>
                      </Pressable>
                    </ThemedView>
                  </ThemedView>
                );
              })}
            </ThemedView>
          ) : null
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.three, padding: Spacing.four },
  orgHeader: { padding: Spacing.four, borderBottomWidth: 1, borderBottomColor: '#eee', gap: Spacing.two },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
  },
  list: { padding: Spacing.four, gap: Spacing.two },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.two },
  cardMain: { gap: Spacing.one },
  cardActions: { flexDirection: 'row', gap: Spacing.two },
  closedSection: { marginTop: Spacing.three, gap: Spacing.two },
  closedHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: Spacing.one },
  reportRow: { gap: Spacing.half },
  input: {
    borderWidth: 1,
    borderColor: '#ccc',
    borderRadius: 8,
    padding: Spacing.two,
    fontSize: 16,
  },
  primaryBtn: {
    backgroundColor: '#333',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: 8,
  },
  secondaryBtn: {
    backgroundColor: '#666',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: 8,
  },
  editBtn: {
    backgroundColor: '#555',
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.half,
    borderRadius: 6,
  },
  actionBtn: {
    backgroundColor: '#444',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: 8,
  },
  btnText: { color: '#fff', fontWeight: '600' },
});
