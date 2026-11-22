import { Pressable } from '@/components/ui/pressable';
import { lhref } from '@/lib/i18n/href';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Bell } from '@/components/icons';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button, type ButtonVariant } from '@/components/button';
import { RefreshableScrollView } from '@/components/refreshable';
import { RecordGrid } from '@/components/record-grid';
import { SegmentedControl } from '@/components/segmented-control';
import { ViewModeToggle } from '@/components/view-mode-toggle';
import { useBottomTabsContentInset } from '@/hooks/use-bottom-tabs-content-inset';
import { useRecordsView } from '@/hooks/use-records-view';
import { Spacing, contentColumn } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { getMyPlaces, type Place, type PlaceAction } from '@/lib/api/places';
import { cancelTicket } from '@/lib/api/tickets';
import { cancelAttendanceRegistration } from '@/lib/api/attendance';
import { formatDateTime } from '@/lib/datetime';
import { getCurrentLocale } from '@/lib/i18n/current';

type PlaceFilter = 'all' | 'booking' | 'event';

const FILTERS: PlaceFilter[] = ['all', 'booking', 'event'];
const FILTER_LABEL: Record<PlaceFilter, string> = {
  all: 'places.all',
  booking: 'places.bookings',
  event: 'places.events',
};

/** Navigation target for one entry: its queue or event page. */
function pathFor(place: Place): string {
  if (place.kind === 'event' && place.occurrenceId) {
    return `${lhref('/events/')}${place.occurrenceId}`;
  }
  return `${lhref('/queues/')}${place.queueId}`;
}

/**
 * "My places" (J5) — the account's bookings and event registrations in one
 * ordered list, filtered by type, with past entries behind a toggle. Freed-slot
 * watches live only on the Alerts tab; the aggregate response may still include
 * them, so this screen deliberately drops `kind === 'watch'` to avoid listing
 * the same record in two tabs.
 */
export function MyPlacesList({ locale }: { locale?: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const bottomInset = useBottomTabsContentInset();
  const [places, setPlaces] = useState<Place[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<PlaceFilter>('all');
  const [view, setView] = useRecordsView('recordsView.myPlaces');
  const [showPast, setShowPast] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const activeLocale = locale ?? getCurrentLocale();

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        setPlaces(await getMyPlaces(activeLocale));
        setError(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : t('common.error'));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [activeLocale, t],
  );

  // Load on focus, then poll while focused so a freed slot assigned in the
  // background (a new offer) surfaces without leaving the tab.
  useFocusEffect(
    useCallback(() => {
      void load();
      const timer = setInterval(() => void load(true), 10000);
      return () => clearInterval(timer);
    }, [load]),
  );

  async function onRefresh() {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }

  async function runAction(place: Place, action: PlaceAction) {
    setBusyId(place.id);
    setError(null);
    try {
      if (place.kind === 'booking') {
        await cancelTicket(place.sourceId);
      } else if (place.kind === 'event') {
        await cancelAttendanceRegistration(place.sourceId);
      }
      await load(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('common.error'));
      await load(true);
    } finally {
      setBusyId(null);
    }
  }

  function actionLabel(place: Place): string {
    if (place.kind === 'event') return t('attendance.cancelRsvp');
    return t('queue.cancelBooking');
  }

  function actionVariant(action: PlaceAction): ButtonVariant {
    return action === 'cancel' ? 'danger' : 'secondary';
  }

  function statusLabel(place: Place): string {
    if (place.kind === 'booking') return t(`queue.ticketStatus.${place.status}`);
    return t(`attendance.rsvp.${place.status}`);
  }

  function timeLabel(place: Place): string | null {
    return place.startsAt ? formatDateTime(place.startsAt, activeLocale) : null;
  }

  const visiblePlaces = places.filter((place) => place.kind !== 'watch');
  const byKind = visiblePlaces.filter((place) => filter === 'all' || place.kind === filter);
  const archivedCount = byKind.filter((place) => place.archived).length;
  const shown = byKind.filter((place) => (showPast ? place.archived : !place.archived));

  return (
    <RefreshableScrollView
      contentContainerStyle={[
        styles.scroll,
        bottomInset > 0 && { paddingBottom: Spacing.four + bottomInset },
      ]}
      refreshing={refreshing}
      onRefresh={onRefresh}
    >
      <View style={styles.headerRow}>
        <ThemedText type="subtitle">{t('places.title')}</ThemedText>
        <ViewModeToggle value={view} onChange={setView} />
      </View>

      <SegmentedControl
        options={FILTERS.map((value) => ({ value, label: t(FILTER_LABEL[value]) }))}
        value={filter}
        onChange={(value) => {
          setFilter(value as PlaceFilter);
          setShowPast(false);
        }}
      />

      {error && (
        <ThemedText type="small" style={{ color: theme.danger }}>
          {error}
        </ThemedText>
      )}

      {loading ? (
        <ThemedText>{t('common.loading')}</ThemedText>
      ) : (
        <>
          {shown.length === 0 && (
            <ThemedText type="small" themeColor="textSecondary">
              {showPast
                ? t('places.emptyPast')
                : filter === 'all'
                  ? t('places.emptyActive')
                  : t('places.emptyFilter')}
            </ThemedText>
          )}

          <RecordGrid view={view} minItemWidth={280} gap={Spacing.three}>
            {shown.map((place) => (
              <ThemedView key={place.id} style={[styles.card, { borderColor: theme.border }]}>
                <Pressable href={pathFor(place)} style={{ gap: Spacing.one }}>
                  <View style={styles.titleRow}>
                    <ThemedText type="smallBold">{place.title}</ThemedText>
                    {place.reminder && <Bell size={14} color={theme.textSecondary} />}
                  </View>
                  {place.organizationName && (
                    <ThemedText type="small" themeColor="textSecondary">
                      {place.organizationName}
                    </ThemedText>
                  )}
                  {timeLabel(place) && <ThemedText type="small">{timeLabel(place)}</ThemedText>}
                  {place.booking?.ticketNumber && (
                    <ThemedText type="small" themeColor="textSecondary">
                      {place.booking.ticketNumber}
                      {place.booking.position != null
                        ? ` · ${t('queue.positionLabel', { position: place.booking.position })}`
                        : ''}
                    </ThemedText>
                  )}
                  {place.booking?.clientName && (
                    <ThemedText type="small" themeColor="textSecondary">
                      {t('book.bookingForName', { name: place.booking.clientName })}
                    </ThemedText>
                  )}
                  <ThemedText type="small" themeColor="textSecondary">
                    {statusLabel(place)}
                  </ThemedText>
                </Pressable>
                {place.actions.length > 0 && (
                  <View style={styles.actionRow}>
                    {place.actions.map((action) => (
                      <Button
                        key={action}
                        title={actionLabel(place)}
                        variant={actionVariant(action)}
                        disabled={busyId === place.id}
                        href={action === "manage" ? pathFor(place) : undefined}
                        onPress={action === "manage" ? undefined : () => void runAction(place, action)}
                        style={styles.action}
                      />
                    ))}
                  </View>
                )}
              </ThemedView>
            ))}
          </RecordGrid>

          {(archivedCount > 0 || showPast) && (
            <Pressable style={styles.pastToggle} onPress={() => setShowPast((open) => !open)}>
              <ThemedText type="small" themeColor="primary">
                {showPast ? t('places.showActive') : t('places.showPast')}
              </ThemedText>
            </Pressable>
          )}
        </>
      )}
    </RefreshableScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: Spacing.four, gap: Spacing.three, ...contentColumn() },
  card: { gap: Spacing.one, padding: Spacing.three, borderWidth: 1, borderRadius: Spacing.three },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  actionRow: { flexDirection: 'row', gap: Spacing.two, marginTop: Spacing.one },
  action: { flexGrow: 0 },
  pastToggle: { alignSelf: 'flex-start', paddingVertical: Spacing.one },
});
