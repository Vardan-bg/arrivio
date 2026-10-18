import { lhref } from '@/lib/i18n/href';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import { EntityCover } from '@/components/entity-cover';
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
  const [queues, setQueues] = useState<OrgQueueItem[]>(
    (initialQueues ?? []).filter(
      (q) => (q.mode === 'booking' || q.mode === 'queue') && (!category || q.category === category),
    ),
  );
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
        category: q.category,
        coverImageUrl: q.cover_image_url,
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
          ListHeaderComponent={
            <View style={styles.heading}>
              <ThemedText type="subtitle">{t('browse.queuesTitle')}</ThemedText>
              <ThemedText themeColor="textSecondary">{t('browse.chooseQueue')}</ThemedText>
            </View>
          }
          ListEmptyComponent={
            <ThemedView style={styles.center}>
              <ThemedText>{t('browse.noQueues')}</ThemedText>
            </ThemedView>
          }
          renderItem={({ item }) => (
            <PublicLink href={`${lhref('/queues/', locale)}${item.id}`} label={item.name}>
              <ThemedView style={[styles.card, { borderColor: theme.border }]}>
                <EntityCover
                  uri={item.coverImageUrl}
                  category={item.category}
                  size="sm"
                  style={styles.cover}
                />
                <View style={styles.body}>
                  <ThemedText type="smallBold">{item.name}</ThemedText>
                  {item.description && (
                    <ThemedText type="small" themeColor="textSecondary" numberOfLines={2}>
                      {item.description}
                    </ThemedText>
                  )}
                  <ThemedView style={styles.metaRow}>
                    <ThemedText type="small">{t(`queue.modeName.${item.mode}`)}</ThemedText>
                    {item.mode === 'queue' ? (
                      <ThemedText type="small">
                        {t('browse.waiting', { count: item.waitingCount })}
                      </ThemedText>
                    ) : null}
                  </ThemedView>
                </View>
                <ChevronRight size={20} color={theme.textSecondary} />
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
  list: {
    padding: Spacing.four,
    gap: Spacing.three,
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
  },
  heading: { gap: Spacing.two, marginBottom: Spacing.three },
  cover: { width: 72, height: 72, borderRadius: 16 },
  body: { flex: 1, gap: Spacing.one },
  card: {
    padding: Spacing.three,
    borderRadius: 20,
    gap: Spacing.three,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
