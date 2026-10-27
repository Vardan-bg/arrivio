import { lhref } from '@/lib/i18n/href';
import { signInHref } from '@/lib/auth-redirect';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, Stack, useFocusEffect, usePathname } from 'expo-router';

import { EntityCover } from '@/components/entity-cover';
import { ThemedInput } from '@/components/themed-input';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { RefreshableFlatList } from '@/components/refreshable';
import { Segmented } from '@/components/segmented';
import { Spacing, contentColumn } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useRefresh } from '@/hooks/use-refresh';
import { useAuth } from '@/contexts/auth';
import { QUEUE_CATEGORIES } from '@/lib/constants/categories';
import {
  getOrganizationForReview,
  getReviewOrganizations,
  reviewOrganization,
  type NearbyOrganization,
  type PendingOrganization,
  type ReviewQueue,
} from '@/lib/api/organizations';
import { formatDateTime } from '@/lib/datetime';

type ReviewTab = 'pending' | 'confirmed';
type Field = { label: string; value: string | null };

const PAGE_SIZE = 10;

function orgFields(t: (k: string) => string, org: PendingOrganization): Field[] {
  const location = [org.address, org.city, org.state_region, org.country]
    .filter(Boolean)
    .join(', ');
  return [
    { label: t('queue.categoryLabel'), value: org.category },
    { label: t('org.address'), value: location || null },
    {
      label: t('org.contactEmail'),
      value: [org.contact_email, org.contact_phone].filter(Boolean).join(' · ') || null,
    },
    { label: t('org.website'), value: org.website },
    { label: t('org.registrationId'), value: org.registration_id },
  ];
}

export default function AdminOrgsScreen({ embedded = false }: { embedded?: boolean } = {}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { profile, user, isLoading } = useAuth();
  const pathname = usePathname();

  const [tab, setTab] = useState<ReviewTab>('pending');
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(0);

  const [orgs, setOrgs] = useState<PendingOrganization[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [bundles, setBundles] = useState<
    Record<string, { queues: ReviewQueue[]; nearby: NearbyOrganization[] }>
  >({});
  const [openId, setOpenId] = useState<string | null>(null);
  const [loadingBundle, setLoadingBundle] = useState<string | null>(null);

  useEffect(() => {
    const id = setTimeout(() => {
      setLoading(true);
      setDebouncedSearch(search.trim());
      setPage(0);
    }, 300);
    return () => clearTimeout(id);
  }, [search]);

  const load = useCallback(async () => {
    try {
      const res = await getReviewOrganizations({
        status: tab,
        category: category || undefined,
        q: debouncedSearch || undefined,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      });
      setOrgs(res.orgs);
      setTotal(res.total);
    } catch {
      setOrgs([]);
      setTotal(0);
    }
  }, [tab, category, debouncedSearch, page]);

  useFocusEffect(
    useCallback(() => {
      if (!profile?.is_admin && !profile?.is_reviewer) return;
      let cancelled = false;
      load()
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }, [load, profile]),
  );

  const { refreshing, onRefresh } = useRefresh(load);

  function switchTab(next: ReviewTab) {
    setLoading(true);
    setTab(next);
    setPage(0);
    setOpenId(null);
  }

  function switchCategory(next: string) {
    setLoading(true);
    setCategory(next);
    setPage(0);
    setOpenId(null);
  }

  async function toggleQueues(id: string) {
    if (openId === id) {
      setOpenId(null);
      return;
    }
    setOpenId(id);
    if (!bundles[id]) {
      setLoadingBundle(id);
      try {
        const { queues, nearby } = await getOrganizationForReview(id);
        setBundles((prev) => ({ ...prev, [id]: { queues, nearby } }));
      } catch {
        setBundles((prev) => ({ ...prev, [id]: { queues: [], nearby: [] } }));
      }
      setLoadingBundle(null);
    }
  }

  async function review(id: string, status: 'confirmed' | 'rejected') {
    setBusy(id);
    try {
      await reviewOrganization(id, status, notes[id]?.trim() || undefined);
      await load();
    } catch {
      // leave the row for a retry
    }
    setBusy(null);
  }

  if (isLoading) return null;
  if (!user) return <Redirect href={signInHref(pathname) as any} />;
  if (!profile?.is_admin && !profile?.is_reviewer) {
    return <Redirect href={lhref('/') as any} />;
  }
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <SafeAreaView style={styles.container} edges={embedded ? [] : ['left', 'right', 'bottom']}>
      {!embedded ? (
        <Stack.Screen options={{ title: t('admin.title'), headerBackTitle: t('common.back') }} />
      ) : null}
      <RefreshableFlatList
        data={orgs}
        keyExtractor={(i) => i.id}
        refreshing={refreshing}
        onRefresh={onRefresh}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.filters}>
            <Segmented
              options={[
                { value: 'pending', label: t('admin.tabPending') },
                { value: 'confirmed', label: t('admin.tabApproved') },
              ]}
              value={tab}
              onChange={(v) => switchTab(v as ReviewTab)}
            />
            <ThemedInput
              value={search}
              onChangeText={setSearch}
              placeholder={t('admin.searchPlaceholder')}
            />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipsRow}
            >
              <Pressable
                accessibilityRole="button"
                onPress={() => switchCategory('')}
                style={[
                  styles.chip,
                  { borderColor: theme.border },
                  category === '' && { backgroundColor: theme.primary, borderColor: theme.primary },
                ]}
              >
                <ThemedText
                  type="small"
                  style={category === '' ? styles.chipActiveText : undefined}
                >
                  {t('admin.allCategories')}
                </ThemedText>
              </Pressable>
              {QUEUE_CATEGORIES.map((cat) => {
                const active = category === cat.value;
                return (
                  <Pressable
                    key={cat.value}
                    accessibilityRole="button"
                    onPress={() => switchCategory(active ? '' : cat.value)}
                    style={[
                      styles.chip,
                      { borderColor: theme.border },
                      active && { backgroundColor: cat.color, borderColor: cat.color },
                    ]}
                  >
                    <ThemedText type="small" style={active ? styles.chipActiveText : undefined}>
                      {t(cat.labelKey)}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.center}>
            <ThemedText>
              {loading
                ? t('common.loading')
                : tab === 'pending'
                  ? t('admin.noPending')
                  : t('admin.noApproved')}
            </ThemedText>
          </View>
        }
        ListFooterComponent={
          total > 0 ? (
            <View style={styles.pagination}>
              <Button
                title={t('admin.prev')}
                variant="secondary"
                onPress={() => {
                  setLoading(true);
                  setPage((p) => Math.max(0, p - 1));
                }}
                disabled={page === 0}
              />
              <ThemedText type="small" themeColor="textSecondary">
                {t('admin.pageInfo', { page: page + 1, pages })}
              </ThemedText>
              <Button
                title={t('admin.next')}
                variant="secondary"
                onPress={() => {
                  setLoading(true);
                  setPage((p) => Math.min(pages - 1, p + 1));
                }}
                disabled={page >= pages - 1}
              />
            </View>
          ) : null
        }
        renderItem={({ item }) => {
          const bundle = bundles[item.id];
          const queues = bundle?.queues;
          const nearby = bundle?.nearby;
          const expanded = openId === item.id;
          return (
            <ThemedView style={[styles.card, { borderColor: theme.border }]}>
              <View style={styles.titleRow}>
                <ThemedText style={styles.orgName}>{item.name}</ThemedText>
                <View style={[styles.badge, { borderColor: theme.border }]}>
                  <ThemedText type="small">
                    {t('admin.queueCount', { count: item.queue_count })}
                  </ThemedText>
                </View>
              </View>
              <ThemedText type="small" themeColor="textSecondary">
                {item.owner_email}
              </ThemedText>
              {item.description && <ThemedText type="small">{item.description}</ThemedText>}

              <View style={[styles.fields, { borderColor: theme.border }]}>
                {orgFields(t, item).map((f) => (
                  <View key={f.label} style={styles.fieldRow}>
                    <ThemedText type="small" themeColor="textSecondary" style={styles.fieldLabel}>
                      {f.label}
                    </ThemedText>
                    <ThemedText type="small" style={styles.fieldValue} numberOfLines={2}>
                      {f.value || '—'}
                    </ThemedText>
                  </View>
                ))}
              </View>

              <Pressable
                accessibilityRole="button"
                onPress={() => toggleQueues(item.id)}
                style={[styles.previewToggle, { borderColor: theme.border }]}
              >
                <ThemedText type="smallBold">
                  {expanded ? t('admin.hideQueues') : t('admin.previewQueues')}
                </ThemedText>
              </Pressable>

              {expanded && (
                <View style={styles.queueList}>
                  {loadingBundle === item.id && (
                    <ThemedText type="small">{t('common.loading')}</ThemedText>
                  )}
                  {queues?.length === 0 && !loadingBundle && (
                    <ThemedText type="small" themeColor="textSecondary">
                      {t('admin.noQueues')}
                    </ThemedText>
                  )}
                  {queues?.map((q) => (
                    <View key={q.id} style={styles.queueRow}>
                      <EntityCover
                        uri={q.cover_image_url}
                        category={q.category}
                        size="xs"
                        style={styles.queueCover}
                      />
                      <View style={styles.queueBody}>
                        <ThemedText type="smallBold" numberOfLines={1}>
                          {q.name}
                        </ThemedText>
                        <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                          {[t(`queue.modeName.${q.mode}`), q.category, q.city]
                            .filter(Boolean)
                            .join(' · ')}
                        </ThemedText>
                      </View>
                    </View>
                  ))}
                  {nearby && nearby.length > 0 && (
                    <View style={styles.nearby}>
                      <ThemedText type="smallBold" style={{ color: theme.warning }}>
                        {t('admin.nearbyTitle')}
                      </ThemedText>
                      {nearby.map((n) => (
                        <ThemedText key={n.id} type="small" themeColor="textSecondary">
                          {t('admin.nearbyRow', {
                            name: n.name,
                            distance: n.distance_km,
                            status: t(`org.status.${n.status}`),
                          })}
                        </ThemedText>
                      ))}
                    </View>
                  )}
                </View>
              )}

              {tab === 'pending' ? (
                <>
                  {item.submitted_at && (
                    <ThemedText type="small" themeColor="textSecondary">
                      {t('admin.submittedAt', { date: formatDateTime(item.submitted_at) })}
                    </ThemedText>
                  )}
                  <ThemedInput
                    value={notes[item.id] ?? ''}
                    onChangeText={(v) => setNotes((prev) => ({ ...prev, [item.id]: v }))}
                    placeholder={t('admin.notePlaceholder')}
                  />
                  <View style={styles.actions}>
                    <Button
                      title={t('admin.confirm')}
                      onPress={() => review(item.id, 'confirmed')}
                      disabled={busy === item.id}
                    />
                    <Button
                      title={t('admin.reject')}
                      variant="danger"
                      onPress={() => review(item.id, 'rejected')}
                      disabled={busy === item.id}
                    />
                  </View>
                </>
              ) : (
                item.reviewed_at && (
                  <ThemedText type="small" themeColor="textSecondary">
                    {t('admin.reviewedAt', { date: formatDateTime(item.reviewed_at) })}
                  </ThemedText>
                )
              )}
            </ThemedView>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { justifyContent: 'center', alignItems: 'center', padding: Spacing.four },
  list: { padding: Spacing.four, gap: Spacing.three, ...contentColumn() },
  filters: { gap: Spacing.two, marginBottom: Spacing.one },
  chipsRow: { gap: Spacing.one, paddingVertical: 2 },
  chip: {
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipActiveText: { color: '#fff' },
  pagination: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
    marginTop: Spacing.two,
  },
  card: { padding: Spacing.three, borderRadius: Spacing.three, borderWidth: 1, gap: Spacing.two },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  orgName: { flex: 1, fontSize: 18, fontWeight: '700', lineHeight: 24 },
  badge: {
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.half,
    borderRadius: 999,
    borderWidth: 1,
  },
  fields: { borderTopWidth: 1, paddingTop: Spacing.two, gap: Spacing.one },
  fieldRow: { flexDirection: 'row', gap: Spacing.two },
  fieldLabel: { width: 96 },
  fieldValue: { flex: 1 },
  previewToggle: {
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: Spacing.one,
    alignItems: 'center',
  },
  queueList: { gap: Spacing.two },
  queueRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  queueCover: { width: 40, height: 40, borderRadius: 6 },
  queueBody: { flex: 1, gap: 2 },
  nearby: { gap: 2, marginTop: Spacing.one },
  actions: { flexDirection: 'row', gap: Spacing.two },
});
