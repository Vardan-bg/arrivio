import { lhref } from '@/lib/i18n/href';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { RefreshableFlatList } from '@/components/refreshable';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { getOrgActiveQueues } from '@/lib/api/browse';
import { EntitySeo } from '@/components/public/entity-seo';
import { PublicLink } from '@/components/public-link';
import { SeoData } from '@/components/seo-head';
import { primeOrganizationPages } from '@/lib/public/entities';
import { readInitialDiscovery, type OrgQueueItem } from '@/lib/public/discovery';

// Pre-render one HTML page per organization per supported locale.
export async function generateStaticParams({ params }: { params: { locale: string } }) {
  const pages = await primeOrganizationPages();
  return pages
    .filter((page) => page.locales.includes(params.locale))
    .map((page) => ({ locale: params.locale, id: page.id }));
}

export default function OrgQueuesScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const {
    id,
    category,
    locale = 'en',
  } = useLocalSearchParams<{
    id: string;
    category?: string;
    locale: string;
  }>();

  // Prerendered queue list (build cache / serialized payload); the effect below
  // refines it on the client.
  const initialQueues = readInitialDiscovery<OrgQueueItem[]>(`orgqueues:${id}:${locale}`);
  const [queues, setQueues] = useState<OrgQueueItem[]>(initialQueues ?? []);
  const [loading, setLoading] = useState(initialQueues == null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    const data = await getOrgActiveQueues(id, category, locale);
    setQueues(
      data.map((q) => ({
        id: q.id,
        name: q.name ?? '',
        description: q.description,
        mode: q.mode,
        waitingCount: q.waitingCount,
      })),
    );
  }, [id, category, locale]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      void load().finally(() => setLoading(false));
    }, [load]),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen
        options={{ title: t('browse.queuesTitle'), headerBackTitle: t('common.back') }}
      />
      <EntitySeo kind="organization" id={id} locale={locale} />
      {initialQueues ? (
        <SeoData cacheKey={`orgqueues:${id}:${locale}`} data={initialQueues} />
      ) : null}
      {loading ? (
        <ThemedView style={styles.center}>
          <ThemedText>{t('common.loading')}</ThemedText>
        </ThemedView>
      ) : (
        <RefreshableFlatList
          data={queues}
          keyExtractor={(q) => q.id}
          refreshing={refreshing}
          onRefresh={onRefresh}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <ThemedView style={styles.center}>
              <ThemedText>{t('browse.noQueues')}</ThemedText>
            </ThemedView>
          }
          renderItem={({ item }) => (
            <PublicLink href={`${lhref('/queues/', locale)}${item.id}`} label={item.name}>
              <ThemedView style={[styles.card, { borderColor: theme.border }]}>
                <ThemedText type="subtitle">{item.name}</ThemedText>
                {item.description && <ThemedText type="small">{item.description}</ThemedText>}
                <ThemedView style={styles.metaRow}>
                  <ThemedText type="small">{t(`queue.modeName.${item.mode}`)}</ThemedText>
                  <ThemedText type="small">
                    {t('browse.waiting', { count: item.waitingCount })}
                  </ThemedText>
                </ThemedView>
              </ThemedView>
            </PublicLink>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
  },
  list: { padding: Spacing.four, gap: Spacing.three },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one, borderWidth: 1 },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
