import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';

import { PublicLink } from '@/components/public-link';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { DiscoveryOccurrence } from '@/lib/api/attendance';
import { getCategory } from '@/lib/constants/categories';

function formatWhen(iso: string, locale: string): string {
  return new Date(iso).toLocaleString(locale, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

type EventCardProps = {
  occurrence: DiscoveryOccurrence;
  /** Public page URL; rendered as a real <a href> on web. */
  href: string;
  /** URL locale for date formatting; explicit so prerendered HTML localizes. */
  locale: string;
};

export function EventCard({ occurrence, href, locale }: EventCardProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const category = getCategory(occurrence.category);
  const initial = occurrence.queueName.trim().charAt(0).toUpperCase() || '?';
  const venue = occurrence.city ?? occurrence.address;

  return (
    <PublicLink
      href={href}
      label={`${occurrence.queueName}, ${formatWhen(occurrence.startsAt, locale)}`}
    >
      <ThemedView style={[styles.card, { borderColor: theme.border }]}>
        {occurrence.coverImageUrl ? (
          <Image
            source={{ uri: occurrence.coverImageUrl }}
            style={styles.cover}
            contentFit="cover"
          />
        ) : (
          <View
            style={[
              styles.cover,
              styles.coverFallback,
              { backgroundColor: category?.color ?? theme.backgroundSelected },
            ]}
          >
            <ThemedText style={styles.initial}>{initial}</ThemedText>
          </View>
        )}
        <View style={styles.body}>
          <ThemedText type="smallBold" numberOfLines={2}>
            {occurrence.queueName}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {formatWhen(occurrence.startsAt, locale)}
          </ThemedText>
          {venue ? (
            <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
              {venue}
            </ThemedText>
          ) : null}
          <View style={styles.metaRow}>
            <ThemedText
              type="small"
              themeColor="textSecondary"
              numberOfLines={1}
              style={styles.org}
            >
              {occurrence.organizationName}
            </ThemedText>
            <View style={styles.chips}>
              <View style={[styles.chip, { borderColor: theme.border }]}>
                <ThemedText type="small">{t('home.free')}</ThemedText>
              </View>
              {occurrence.goingCount > 0 && (
                <View style={[styles.chip, { borderColor: theme.border }]}>
                  <ThemedText type="small">
                    {t('home.going', { count: occurrence.goingCount })}
                  </ThemedText>
                </View>
              )}
            </View>
          </View>
        </View>
      </ThemedView>
    </PublicLink>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    gap: Spacing.three,
    borderWidth: 1,
    borderRadius: Spacing.three,
    padding: Spacing.two,
  },
  cover: { width: 104, height: 104, borderRadius: Spacing.two },
  coverFallback: { alignItems: 'center', justifyContent: 'center' },
  initial: { color: '#fff', fontSize: 36, fontWeight: '700' },
  body: { flex: 1, gap: Spacing.half, justifyContent: 'center' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, marginTop: Spacing.half },
  org: { flexShrink: 1 },
  chips: { flexDirection: 'row', gap: Spacing.one, marginLeft: 'auto' },
  chip: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: Spacing.half,
    paddingHorizontal: Spacing.two,
  },
});
