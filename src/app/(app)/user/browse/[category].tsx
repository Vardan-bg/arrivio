import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { EventCard } from '@/components/event-card';
import { SegmentedControl } from '@/components/segmented-control';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useLocation } from '@/contexts/location';
import { getOrgsByCategory, type OrgWithDistance } from '@/lib/api/browse';
import { getOccurrenceFeed, type DiscoveryOccurrence } from '@/lib/api/attendance';
import { feedRanges } from '@/lib/discovery';
import { getCategory } from '@/lib/constants/categories';

type CategoryView = 'bookings' | 'events';

export default function CategoryOrgsScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { category } = useLocalSearchParams<{ category: string }>();
  const { location } = useLocation();

  const [orgs, setOrgs] = useState<OrgWithDistance[]>([]);
  const [events, setEvents] = useState<DiscoveryOccurrence[]>([]);
  const [view, setView] = useState<CategoryView>('bookings');
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      if (!category) return;
      setLoading(true);
      const window = feedRanges().upcoming;
      Promise.all([
        getOrgsByCategory(category, location.latitude, location.longitude).catch(() => []),
        getOccurrenceFeed({ category, from: window.from, to: window.to, limit: 30 }).catch(
          () => [],
        ),
      ]).then(([orgRows, eventRows]) => {
        setOrgs(orgRows);
        setEvents(eventRows);
        setLoading(false);
      });
    }, [category, location.latitude, location.longitude]),
  );

  const catMeta = category ? getCategory(category) : undefined;
  const title = catMeta ? t(catMeta.labelKey) : (category ?? '');
  const showSegments = orgs.length > 0 && events.length > 0;
  const effectiveView: CategoryView = showSegments
    ? view
    : events.length > 0
      ? 'events'
      : 'bookings';

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title, headerBackTitle: t('common.back') }} />
      {loading ? (
        <ThemedView style={styles.center}>
          <ThemedText>{t('common.loading')}</ThemedText>
        </ThemedView>
      ) : effectiveView === 'events' ? (
        <FlatList
          data={events}
          keyExtractor={(e) => e.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <ThemedView style={styles.center}>
              <ThemedText>{t('browse.noEvents')}</ThemedText>
            </ThemedView>
          }
          ListHeaderComponent={
            showSegments ? (
              <ThemedView style={styles.segments}>
                <SegmentedControl
                  options={[
                    { value: 'bookings', label: t('home.bookings') },
                    { value: 'events', label: t('home.events') },
                  ]}
                  value={view}
                  onChange={(value) => setView(value as CategoryView)}
                />
              </ThemedView>
            ) : null
          }
          renderItem={({ item }) => (
            <EventCard
              occurrence={item}
              onPress={() => router.push(`/attendance/${item.id}` as any)}
            />
          )}
        />
      ) : (
        <FlatList
          data={orgs}
          keyExtractor={(o) => o.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <ThemedView style={styles.center}>
              <ThemedText>{t('browse.noOrgs')}</ThemedText>
            </ThemedView>
          }
          ListHeaderComponent={
            showSegments ? (
              <ThemedView style={styles.segments}>
                <SegmentedControl
                  options={[
                    { value: 'bookings', label: t('home.bookings') },
                    { value: 'events', label: t('home.events') },
                  ]}
                  value={view}
                  onChange={(value) => setView(value as CategoryView)}
                />
              </ThemedView>
            ) : null
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() =>
                router.push(`/(app)/user/browse/org/${item.id}?category=${category}` as any)
              }
            >
              <ThemedView style={[styles.card, { borderColor: theme.border }]}>
                <ThemedText type="subtitle">{item.name}</ThemedText>
                {item.address && <ThemedText type="small">{item.address}</ThemedText>}
                <ThemedView style={styles.metaRow}>
                  <ThemedText type="small">
                    {t('browse.queueCount', { count: item.queueCount })}
                  </ThemedText>
                  {item.distanceKm != null && (
                    <ThemedText type="small">
                      {item.distanceKm < 1
                        ? `${Math.round(item.distanceKm * 1000)} m`
                        : `${item.distanceKm.toFixed(1)} km`}
                    </ThemedText>
                  )}
                </ThemedView>
              </ThemedView>
            </Pressable>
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
  segments: { marginBottom: Spacing.one },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one, borderWidth: 1 },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
