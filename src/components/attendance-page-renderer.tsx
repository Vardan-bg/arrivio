import { formatDateTimeRange } from '@/lib/datetime';
import { useState, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { PageCoverImage } from '@/components/page-cover-image';
import { PublicLink } from '@/components/public-link';
import { ThemedText } from '@/components/themed-text';
import { DiscoveryAnswerList } from '@/components/public/discovery-questions';
import { attendancePageAnswers } from '@/lib/attendance-page-faq';
import { useTheme } from '@/hooks/use-theme';
import { lhref } from '@/lib/i18n/href';
import { attendancePageMaxWidth, attendancePageRows } from '@/lib/attendance-page-layout';
import {
  normalizeAttendancePage,
  defaultAttendancePage,
  type AttendancePageDocument,
  type PageBlock,
  pageBlockAppearance,
  REGISTRATION_DISPLAY_DEFAULTS,
} from '@/lib/attendance-page';
/** Public values come from the queue editor and occurrence; layout never owns text. */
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
  isPaid?: boolean;
  ticketPrice?: number | null;
  currency?: string | null;
};
export function attendanceTimeRange(context: AttendancePageContext, locale: string): string | null {
  if (!context.startsAt || !context.endsAt) return null;
  return `${formatDateTimeRange(context.startsAt, context.endsAt, locale, context.timezone || 'UTC')} · ${context.timezone || 'UTC'}`;
}

const imageHeights = { compact: 140, normal: 240, large: 360 };
const titleSizes = {
  compact: { fontSize: 22, lineHeight: 28 },
  normal: { fontSize: 28, lineHeight: 36 },
  large: { fontSize: 36, lineHeight: 44 },
};
const gaps = { compact: 12, normal: 20, airy: 28 };
const accents = { ocean: '#1d4ed8', forest: '#15803d', sunset: '#c2410c' };
export function AttendancePageRenderer({
  document,
  context,
  locale,
  rsvpSlot,
  forceSingleColumn = false,
  showAvailability = true,
  selectedBlockId,
  onSelectBlock,
}: {
  document: AttendancePageDocument;
  context: AttendancePageContext;
  locale: string;
  rsvpSlot: ReactNode;
  forceSingleColumn?: boolean;
  showAvailability?: boolean;
  selectedBlockId?: string | null;
  onSelectBlock?: (id: string) => void;
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  const [width, setWidth] = useState(0);
  const page = normalizeAttendancePage(document) ?? defaultAttendancePage();
  const gap = gaps[page.theme.spacing];
  const accent = page.theme.palette === 'system' ? theme.border : accents[page.theme.palette];
  // Each case displays its registered queue/event field; content changes belong in Manage.
  function renderBlock(block: PageBlock) {
    switch (block.type) {
      case 'cover':
        return (
          <PageCoverImage
            uri={context.coverImageUrl}
            category={context.category}
            options={block.cover}
            style={
              !pageBlockAppearance(block).padding
                ? { width: '100%', minHeight: imageHeights[block.size], flex: 1, borderRadius: 16 }
                : { width: '100%', height: imageHeights[block.size], borderRadius: 12 }
            }
          />
        );
      case 'title':
        if (onSelectBlock)
          return (
            <ThemedText accessibilityRole="header" style={[styles.title, titleSizes[block.size]]}>
              {context.title}
            </ThemedText>
          );
        return (
          <PublicLink href={lhref('/queues/', locale) + context.queueId} label={context.title}>
            <ThemedText accessibilityRole="header" style={[styles.title, titleSizes[block.size]]}>
              {context.title}
            </ThemedText>
          </PublicLink>
        );
      case 'event-details':
        return (
          <>
            <ThemedText accessibilityRole="header" type="smallBold">
              {t('attendancePage.when')}
            </ThemedText>
            <ThemedText>
              {attendanceTimeRange(context, locale) ?? t('attendancePage.noDate')}
            </ThemedText>
            {context.status === 'cancelled' && (
              <ThemedText type="smallBold">{t('attendance.dates.cancelledBadge')}</ThemedText>
            )}
          </>
        );
      case 'location':
        return context.venue ? (
          <>
            <ThemedText type="smallBold">{t('attendancePage.location')}</ThemedText>
            <ThemedText>{context.venue}</ThemedText>
          </>
        ) : null;
      case 'about':
        return context.description ? (
          <>
            <ThemedText type="smallBold">{t('attendancePage.about')}</ThemedText>
            <ThemedText>{context.description}</ThemedText>
          </>
        ) : null;
      case 'capacity':
        return context.capacity != null ? (
          <>
            <ThemedText type="smallBold">{t('attendancePage.blocks.capacity')}</ThemedText>
            <ThemedText>{t('attendance.capacity', { count: context.capacity })}</ThemedText>
            {showAvailability && context.goingCount != null && (
              <ThemedText type="small">
                {t('attendance.spotsLeft', {
                  count: Math.max(0, context.capacity - context.goingCount),
                })}
              </ThemedText>
            )}
          </>
        ) : null;
      case 'category':
        return context.category ? (
          <ThemedText>
            {t('queue.category.' + context.category, { defaultValue: context.category })}
          </ThemedText>
        ) : null;
      case 'organizer':
        return context.organizer ? (
          <>
            <ThemedText type="small">{t('attendancePage.organizer')}</ThemedText>
            <ThemedText type="smallBold">{context.organizer}</ThemedText>
          </>
        ) : null;
      case 'discovery-faq':
        return <DiscoveryAnswerList answers={attendancePageAnswers(context, locale, t)} />;
      case 'rsvp':
        return (
          <>
            {(block.registration?.showRemaining ?? REGISTRATION_DISPLAY_DEFAULTS.showRemaining) &&
              showAvailability &&
              context.capacity != null &&
              context.goingCount != null && (
                <ThemedText testID="registration-remaining" type="smallBold">
                  {t('attendance.spotsLeft', {
                    count: Math.max(0, context.capacity - context.goingCount),
                  })}
                </ThemedText>
              )}
            {(block.registration?.showTotal ?? REGISTRATION_DISPLAY_DEFAULTS.showTotal) &&
              context.capacity !== undefined && (
                <ThemedText testID="registration-total" type="small">
                  {context.capacity === null
                    ? t('attendancePage.registrationDisplay.unlimited')
                    : t('attendance.capacity', { count: context.capacity })}
                </ThemedText>
              )}
            {rsvpSlot}
          </>
        );
    }
  }
  const contents = new Map(
    page.blocks.filter((block) => !block.hidden).map((block) => [block.id, renderBlock(block)]),
  );
  const rows = attendancePageRows(
    page.blocks.filter((block) => contents.get(block.id)),
    Math.min(width, attendancePageMaxWidth(page)),
    gap,
    forceSingleColumn,
  );
  return (
    <View
      testID="attendance-page"
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={[styles.layout, { gap, maxWidth: attendancePageMaxWidth(page) }]}
    >
      {rows.map((row) => (
        <View key={row[0].block.id} style={[styles.row, { gap }]}>
          {row.map(({ block, width: blockWidth }) => {
            const appearance = pageBlockAppearance(block);
            return (
              <View
                key={block.id}
                testID={'page-block-' + block.id}
                style={[
                  styles.block,
                  {
                    width: blockWidth,
                    padding:
                      appearance.padding === false
                        ? 0
                        : block.size === 'compact'
                          ? 12
                          : block.size === 'large'
                            ? 24
                            : 18,
                    ...(appearance.border === false ? { borderWidth: 0 } : {}),
                    ...(appearance.border === false && !appearance.background
                      ? { borderRadius: 0 }
                      : {}),
                    backgroundColor:
                      appearance.background === false ? 'transparent' : theme.background,
                    borderColor: theme.border,
                    // Page accents decorate content; shared Button semantic colors stay intact.
                    borderTopColor: accent,
                    borderTopWidth:
                      appearance.border === false ? 0 : page.theme.palette === 'system' ? 1 : 3,
                  },
                ]}
              >
                {contents.get(block.id)}
                {onSelectBlock && (
                  <Pressable
                    testID={`preview-select-${block.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={t('attendancePage.selectBlock', {
                      block: t(`attendancePage.blocks.${block.type}`),
                    })}
                    accessibilityState={{ selected: selectedBlockId === block.id }}
                    {...(Platform.OS === 'web'
                      ? { 'aria-pressed': selectedBlockId === block.id }
                      : {})}
                    onPress={() => onSelectBlock(block.id)}
                    style={{
                      position: 'absolute',
                      top: -3,
                      bottom: -3,
                      left: -3,
                      right: -3,
                      borderWidth: 2,
                      borderColor: selectedBlockId === block.id ? theme.primary : 'transparent',
                      borderRadius: appearance.border === false && !appearance.background ? 0 : 18,
                      zIndex: 1,
                    }}
                  />
                )}
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}
const styles = StyleSheet.create({
  layout: { width: '100%', alignSelf: 'center' },
  // Flexbox shares the tallest natural height within each responsive row.
  row: { width: '100%', flexDirection: 'row', alignItems: 'stretch' },
  block: { minWidth: 0, borderWidth: 1, borderRadius: 16, gap: 12 },
  title: { fontWeight: '700' },
});
