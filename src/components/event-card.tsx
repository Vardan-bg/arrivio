import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { EntityCover } from '@/components/entity-cover';
import { PublicLink } from '@/components/public-link';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { DiscoveryOccurrence } from '@/lib/api/attendance';
import { editorialCountryName, formatEditorialDate } from '@/lib/editorial';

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
  showDescription?: boolean;
};

export function EventCard({ occurrence, href, locale, showDescription = false }: EventCardProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const country = occurrence.editorialId
    ? occurrence.country
      ? editorialCountryName(occurrence.country, locale)
      : null
    : occurrence.country;
  const venue = occurrence.city ?? occurrence.address ?? country;
  const when = occurrence.dateOnly
    ? formatEditorialDate(occurrence.startsAt.slice(0, 10), locale)
    : formatWhen(occurrence.startsAt, locale);
  // Native screen readers get one concise name; include every visible string so
  // the label never contradicts the card content.
  const accessibleLabel = [
    occurrence.queueName,
    showDescription ? occurrence.description : null,
    when,
    venue,
    occurrence.editorialId ? t('editorial.bookingUnavailable') : occurrence.organizationName,
    occurrence.editorialId ? null : t('home.free'),
    !occurrence.editorialId && occurrence.goingCount > 0
      ? t('home.going', { count: occurrence.goingCount })
      : null,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <PublicLink
      href={occurrence.editorialId ? `/${locale}/news/${occurrence.editorialId}` : href}
      label={accessibleLabel}
    >
      <ThemedView style={[styles.card, { borderColor: theme.border }]}>
        <EntityCover
          uri={occurrence.coverImageUrl}
          category={occurrence.category}
          size="md"
          style={styles.cover}
        />
        <View style={styles.body}>
          <ThemedText type="smallBold" numberOfLines={2}>
            {occurrence.queueName}
          </ThemedText>
          {showDescription && occurrence.description ? (
            <ThemedText
              type="small"
              themeColor="textSecondary"
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              {occurrence.description}
            </ThemedText>
          ) : null}
          <ThemedText
            type="small"
            themeColor="textSecondary"
            numberOfLines={1}
            suppressHydrationWarning
          >
            {when}
          </ThemedText>
          {venue ? (
            <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
              {venue}
            </ThemedText>
          ) : null}
          {occurrence.editorialId ? (
            <ThemedText type="small" themeColor="textSecondary">
              {t('editorial.bookingUnavailable')}
            </ThemedText>
          ) : (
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
          )}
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
  body: { flex: 1, gap: Spacing.half, justifyContent: 'center' },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginTop: Spacing.half,
  },
  org: { flexShrink: 1 },
  chips: { flexDirection: 'row', gap: Spacing.one, marginLeft: 'auto' },
  chip: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: Spacing.half,
    paddingHorizontal: Spacing.two,
  },
});
