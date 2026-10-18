import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { useTranslation } from 'react-i18next';
import { EntityCover } from '@/components/entity-cover';
import { PublicLink } from '@/components/public-link';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { lhref } from '@/lib/i18n/href';
import {
  pageBlockText,
  validateAttendancePage,
  defaultAttendancePage,
  type AttendancePageDocument,
  type PageBlock,
} from '@/lib/attendance-page';

/** Public event fields only. RSVP credentials remain in the interactive slot. */
export type AttendancePageContext = {
  queueId: string;
  title: string;
  description?: string | null;
  category?: string | null;
  coverImageUrl?: string | null;
  venue?: string | null;
  organizer?: string | null;
  startsAt?: string | null;
  endsAt?: string | null;
  timezone?: string | null;
  capacity?: number | null;
  goingCount?: number;
  status?: string;
};
export function attendanceTimeRange(context: AttendancePageContext, locale: string): string | null {
  if (!context.startsAt || !context.endsAt) return null;
  const options: Intl.DateTimeFormatOptions = {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: context.timezone || 'UTC',
  };
  return `${new Date(context.startsAt).toLocaleString(locale, options)} – ${new Date(context.endsAt).toLocaleString(locale, options)} · ${context.timezone || 'UTC'}`;
}
const imageHeights = { compact: 140, normal: 240, large: 360 };
const gaps = { compact: 12, normal: 20, airy: 28 };
const accents = { ocean: '#1d4ed8', forest: '#15803d', sunset: '#c2410c' };

export function AttendancePageRenderer({
  document,
  context,
  locale,
  rsvpSlot,
  forceSingleColumn = false,
  showAvailability = true,
}: {
  document: AttendancePageDocument;
  context: AttendancePageContext;
  locale: string;
  rsvpSlot: ReactNode;
  forceSingleColumn?: boolean;
  showAvailability?: boolean;
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  const [width, setWidth] = useState(0);
  const validated = validateAttendancePage(document);
  const page = validated.ok ? validated.document : defaultAttendancePage();
  const gap = gaps[page.theme.spacing];
  const accent = page.theme.palette === 'system' ? theme.border : accents[page.theme.palette];
  const boundText = (field?: string) =>
    field === 'event.title'
      ? context.title
      : field === 'event.description'
        ? context.description
        : field === 'organizer.name'
          ? context.organizer
          : null;
  function renderBlock(block: PageBlock) {
    const text = pageBlockText(block, locale);
    switch (block.type) {
      case 'hero':
        return (
          <>
            <EntityCover
              uri={context.coverImageUrl}
              category={context.category}
              size="lg"
              style={{ width: '100%', height: imageHeights[block.size], borderRadius: 12 }}
            />
            <PublicLink
              href={`${lhref('/queues/', locale)}${context.queueId}`}
              label={context.title}
            >
              <ThemedText accessibilityRole="header" style={styles.title}>
                {context.title}
              </ThemedText>
            </PublicLink>
          </>
        );
      case 'event-details':
        return (
          <>
            <ThemedText accessibilityRole="header" type="smallBold">
              {t('attendancePage.whenWhere')}
            </ThemedText>
            <ThemedText>
              {attendanceTimeRange(context, locale) ?? t('attendancePage.noDate')}
            </ThemedText>
            {!!context.venue && <ThemedText>{context.venue}</ThemedText>}
            {context.capacity != null && (
              <ThemedText type="small">
                {t('attendance.capacity', { count: context.capacity })}
                {showAvailability && context.goingCount
                  ? ` · ${t('attendance.spotsLeft', { count: Math.max(0, context.capacity - context.goingCount) })}`
                  : ''}
              </ThemedText>
            )}
            {context.status === 'cancelled' && (
              <ThemedText type="smallBold">{t('attendance.dates.cancelledBadge')}</ThemedText>
            )}
          </>
        );
      case 'about':
        return context.description ? (
          <>
            <ThemedText accessibilityRole="header" type="smallBold">
              {t('attendancePage.about')}
            </ThemedText>
            <ThemedText>{context.description}</ThemedText>
          </>
        ) : null;
      case 'organizer':
        return context.organizer ? (
          <>
            <ThemedText type="small">{t('attendancePage.organizer')}</ThemedText>
            <ThemedText type="smallBold">{context.organizer}</ThemedText>
          </>
        ) : null;
      case 'information':
        return (
          <>
            {!!(boundText(block.bindings.heading) || text.heading) && (
              <ThemedText accessibilityRole="header" style={styles.heading}>
                {boundText(block.bindings.heading) || text.heading}
              </ThemedText>
            )}
            {!!(boundText(block.bindings.text) || text.text) && (
              <ThemedText>{boundText(block.bindings.text) || text.text}</ThemedText>
            )}
          </>
        );
      case 'image': {
        const uri = block.bindings.image ? context.coverImageUrl : text.imageUrl;
        return uri ? (
          <>
            <Image
              source={{ uri }}
              accessibilityLabel={text.alt || ''}
              accessible={!!text.alt}
              contentFit="cover"
              style={{ width: '100%', height: imageHeights[block.size], borderRadius: 12 }}
            />
            {!!text.caption && <ThemedText type="small">{text.caption}</ThemedText>}
          </>
        ) : null;
      }
      case 'faq':
        return (
          <>
            <ThemedText accessibilityRole="header" style={styles.heading}>
              {text.heading || t('attendancePage.faq')}
            </ThemedText>
            {text.items?.map((item, index) => (
              <View key={index} style={styles.faq}>
                <ThemedText type="smallBold">{item.question}</ThemedText>
                <ThemedText>{item.answer}</ThemedText>
              </View>
            ))}
          </>
        );
      case 'rsvp':
        return rsvpSlot;
    }
  }
  return (
    <View
      testID="attendance-page"
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={[styles.layout, { gap }]}
    >
      {page.blocks
        .filter((block) => !block.hidden)
        .map((block) => {
          const content = renderBlock(block);
          if (!content) return null;
          return (
            <View
              key={block.id}
              testID={`page-block-${block.id}`}
              style={[
                styles.block,
                {
                  width:
                    !forceSingleColumn && width >= 680 && block.width === 'half'
                      ? (width - gap) / 2
                      : '100%',
                  padding: block.size === 'compact' ? 12 : block.size === 'large' ? 24 : 18,
                  backgroundColor: theme.background,
                  borderColor: theme.border,
                  // Page accents decorate content only; shared Button semantic colors stay intact.
                  borderTopColor: accent,
                  borderTopWidth: page.theme.palette === 'system' ? 1 : 3,
                },
              ]}
            >
              {content}
            </View>
          );
        })}
    </View>
  );
}
const styles = StyleSheet.create({
  layout: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', width: '100%' },
  block: { minWidth: 0, borderWidth: 1, borderRadius: 16, gap: 12 },
  title: { fontSize: 28, lineHeight: 36, fontWeight: '700' },
  heading: { fontSize: 21, lineHeight: 28, fontWeight: '700' },
  faq: { gap: 4, marginTop: 4 },
});
