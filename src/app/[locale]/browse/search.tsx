import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';

import { EventCard } from '@/components/event-card';
import { NoIndexHead } from '@/components/no-index-head';
import { PublicNav } from '@/components/public/public-nav';
import { ServiceCard } from '@/components/service-card';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing, contentColumn, MaxWideWidth } from '@/constants/theme';
import { useLocation } from '@/contexts/location';
import { useTheme } from '@/hooks/use-theme';
import { getOccurrenceFeed, type DiscoveryOccurrence } from '@/lib/api/attendance';
import { getDiscoverServices, type ServiceDiscoverItem } from '@/lib/api/browse';
import { lhref } from '@/lib/i18n/href';

type QueueResult = { kind: 'queue'; item: ServiceDiscoverItem; inCountry: boolean };
type EventResult = { kind: 'event'; item: DiscoveryOccurrence; inCountry: boolean };
type SearchResult = QueueResult | EventResult;

/**
 * Public search results. Search runs globally, then sorts the visitor's country
 * first. Cross-country results stay visible but are not actionable: visiting a
 * queue in another country is not a useful booking path.
 */
export default function BrowseSearchScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { q = '', locale = 'en' } = useLocalSearchParams<{ q?: string; locale?: string }>();
  const { location, regionConfirmed } = useLocation();
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  // The route is exported once per locale without a query string. Rendering the
  // query, loading state or results during hydration would change the markup
  // (React #418); `getServerSnapshot` keeps the first render identical and the
  // client re-renders with the real URL query right after hydration.
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  const query = q.trim();
  const countryCode = regionConfirmed ? (location.countryCode ?? '').trim().toUpperCase() : '';
  const countryName = regionConfirmed ? (location.country ?? '').trim() : '';

  const load = useCallback(async () => {
    if (!query) {
      setResults([]);
      return;
    }
    setLoading(true);
    setFailed(false);
    try {
      const [services, occurrences] = await Promise.all([
        getDiscoverServices(null, null, 100, locale),
        getOccurrenceFeed({ period: 'upcoming', limit: 100, locale }),
      ]);
      const needle = query.toLowerCase();
      const queueResults: QueueResult[] = services
        .filter((service) =>
          `${service.name} ${service.organizationName ?? ''}`.toLowerCase().includes(needle),
        )
        .map((service) => ({
          kind: 'queue',
          item: service,
          inCountry:
            !countryCode ||
            (service.countryCode != null && service.countryCode.toUpperCase() === countryCode),
        }));
      const eventResults: EventResult[] = occurrences
        .filter((event) =>
          `${event.queueName} ${event.organizationName}`.toLowerCase().includes(needle),
        )
        .map((event) => ({
          kind: 'event',
          item: event,
          inCountry: !countryName || event.country === countryName,
        }));
      setResults(
        [...queueResults, ...eventResults].sort(
          (a, b) => Number(b.inCountry) - Number(a.inCountry),
        ),
      );
    } catch {
      setFailed(true);
      setResults([]);
    } finally {
      setLoading(false);
    }
  }, [countryCode, countryName, locale, query]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <NoIndexHead />
      <PublicNav />
      <View style={styles.content}>
        <ThemedText type="title">{t('home.searchResults')}</ThemedText>
        {mounted ? (
          <>
            {query ? (
          <ThemedText type="small" themeColor="textSecondary">
            “{query}”
          </ThemedText>
        ) : null}

        {loading ? (
          <ThemedText type="small" themeColor="textSecondary">
            {t('common.loading')}
          </ThemedText>
        ) : failed ? (
          <ThemedText type="small" themeColor="danger">
            {t('common.error')}
          </ThemedText>
        ) : results.length === 0 ? (
          <ThemedText type="small" themeColor="textSecondary">
            {t('home.noSearchResults')}
          </ThemedText>
        ) : (
          <View style={styles.results}>
            {results.map((result) =>
              result.inCountry ? (
                result.kind === 'queue' ? (
                  <ServiceCard
                    key={`queue-${result.item.id}`}
                    service={result.item}
                    showDescription
                    href={`${lhref('/queues/', locale)}${result.item.id}`}
                  />
                ) : (
                  <EventCard
                    key={`event-${result.item.id}`}
                    occurrence={result.item}
                    href={`${lhref('/events/', locale)}${result.item.id}`}
                    locale={locale}
                    showDescription
                  />
                )
              ) : (
                <ThemedView
                  key={`${result.kind}-${result.item.id}`}
                  style={[styles.otherCountryCard, { borderColor: theme.border, opacity: 0.55 }]}
                >
                  <View style={styles.otherCountryBody}>
                    <ThemedText type="smallBold" numberOfLines={2}>
                      {result.kind === 'queue' ? result.item.name : result.item.queueName}
                    </ThemedText>
                    <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                      {result.kind === 'queue'
                        ? result.item.organizationName
                        : result.item.organizationName}
                    </ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {t('home.inAnotherCountry')}
                    </ThemedText>
                  </View>
                </ThemedView>
              ),
            )}
          </View>
        )}
          </>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: Spacing.four, gap: Spacing.two, ...contentColumn(MaxWideWidth) },
  results: { gap: Spacing.two, marginTop: Spacing.two },
  otherCountryCard: {
    borderWidth: 1,
    borderRadius: Spacing.three,
    padding: Spacing.two,
  },
  otherCountryBody: { gap: Spacing.half },
});
