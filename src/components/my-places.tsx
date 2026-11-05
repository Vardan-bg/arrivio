import { Pressable } from '@/components/ui/pressable';
import { lhref } from '@/lib/i18n/href';
import { useCallback, useEffect, useState } from 'react';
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
import { getMyPlaces, type Place, type PlaceAction, type PlaceKind } from '@/lib/api/places';
import { cancelTicket } from '@/lib/api/tickets';
import { cancelAttendanceRegistration } from '@/lib/api/attendance';
import { claimFreedSlot, removeSlotWatch } from '@/lib/api/freed-slots';
import { formatDateTime } from '@/lib/datetime';
import { getCurrentLocale } from '@/lib/i18n/current';

type PlaceFilter = 'all' | PlaceKind;

const FILTERS: PlaceFilter[] = ['all', 'booking', 'event', 'watch'];
const FILTER_LABEL: Record<PlaceFilter, string> = {
  all: 'places.all',
  booking: 'places.bookings',
  event: 'places.events',
  watch: 'places.alerts',
};

/** m:ss left until (or since) an instant — drives the offer countdown. */
function remainingLabel(expiresAt: string, now: number): string {
  const ms = Math.max(0, new Date(expiresAt).getTime() - now);
  return `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;
}

/** Navigation target for one entry: its queue, event page, or watch screen. */
function pathFor(place: Place): string {
  if (place.kind === 'event' && place.occurrenceId) {
    return `${lhref('/events/')}${place.occurrenceId}`;
  }
  if (place.kind === 'watch') {
    const params = [place.assignmentId ? `assignment=${place.assignmentId}` : '', 'mode=claim']
      .filter(Boolean)
      .join('&');
    return `${lhref('/queues/')}${place.queueId}/watch?${params}`;
  }
  return `${lhref('/queues/')}${place.queueId}`;
}

/**
 * "My places" (J5) — the single account overview: every booking, upcoming
 * attendance registration and freed-slot alert, unified in one ordered list and
 * filtered by type. It replaces the separate My and Alerts home tabs. Data comes
 * from the aggregate `GET /api/me/places`; each entry offers at most two actions
 * chosen by state, and the whole card navigates to its queue/event/watch.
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
  const [nowTick, setNowTick] = useState(() => Date.now());
  const activeLocale = locale ?? getCurrentLocale();

  // Tick every second only while an offer is live, so its claim countdown runs.
  const anyOffer = places.some((place) => place.offer);
  useEffect(() => {
    if (!anyOffer) return;
    const timer = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [anyOffer]);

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
      if (action === 'claim' && place.offer) {
        await claimFreedSlot(place.offer.id);
      } else if (place.kind === 'booking') {
        await cancelTicket(place.sourceId);
      } else if (place.kind === 'event') {
        await cancelAttendanceRegistration(place.sourceId);
      } else if (place.kind === 'watch') {
        await removeSlotWatch(place.queueId, place.assignmentId);
      }
      await load(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('common.error'));
      await load(true);
    } finally {
      setBusyId(null);
    }
  }

  function actionLabel(place: Place, action: PlaceAction): string {
    if (action === 'claim') return t('places.claim');
    if (action === 'manage') return t('places.manage');
    if (place.kind === 'watch') return t('places.remove');
    if (place.kind === 'event') return t('attendance.cancelRsvp');
    return t('queue.cancelBooking');
  }

  function actionVariant(action: PlaceAction): ButtonVariant {
    if (action === 'claim') return 'primary';
    if (action === 'cancel') return 'danger';
    return 'secondary';
  }

  function statusLabel(place: Place): string {
    if (place.kind === 'booking') return t(`queue.ticketStatus.${place.status}`);
    if (place.kind === 'event') return t(`attendance.rsvp.${place.status}`);
    if (place.status === 'ready') return t('freedSlots.alertReady');
    if (place.status === 'missed') return t('freedSlots.alertMissed');
    return t('freedSlots.alertWaiting');
  }

  function timeLabel(place: Place): string | null {
    if (place.kind === 'watch') {
      return `${formatDateTime(place.startsAt!, activeLocale)} → ${formatDateTime(place.endsAt!, activeLocale)}`;
    }
    return place.startsAt ? formatDateTime(place.startsAt, activeLocale) : null;
  }

  const byKind = places.filter((place) => filter === 'all' || place.kind === filter);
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
                    <ThemedText type="smallBold">
                      {place.title}
                      {place.watch?.assignmentName ? ` — ${place.watch.assignmentName}` : ''}
                    </ThemedText>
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
                  {place.offer && (
                    <ThemedText type="smallBold" style={{ color: theme.premium }}>
                      {t('freedSlots.offerTimer', {
                        time: remainingLabel(place.offer.expiresAt, nowTick),
                      })}
                    </ThemedText>
                  )}
                </Pressable>
                {place.actions.length > 0 && (
                  <View style={styles.actionRow}>
                    {place.actions.map((action) => (
                      <Button
                        key={action}
                        title={actionLabel(place, action)}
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
