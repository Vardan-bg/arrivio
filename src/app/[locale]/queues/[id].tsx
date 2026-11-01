import { QueueContent } from '@/components/public/queue-content';
import { AttendanceQueueRedirect } from '@/components/attendance-queue-redirect';
import { NoIndexHead } from '@/components/no-index-head';
import { lhref } from '@/lib/i18n/href';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { QRCodeDisplay } from '@/components/qr-code';
import { RefreshableScrollView } from '@/components/refreshable';
import { getCategory } from '@/lib/constants/categories';
import { getQueueModeConfig } from '@/lib/queue-modes';
import { Spacing, contentColumn } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import { useQueueTicketsRealtime } from '@/hooks/use-queue-tickets-realtime';
import { getQueueById } from '@/lib/api/queues';
import { cancelTicket, extendCheckInDeadline } from '@/lib/api/tickets';
import { registerForPush } from '@/lib/push';
import { EntitySeo } from '@/components/public/entity-seo';
import { PublicLink } from '@/components/public-link';
import { PublicShell } from '@/components/public/public-shell';
import { ShareRow } from '@/components/share-row';
import { localizedUrl } from '@/lib/seo/site';
import {
  localizeByName,
  primeQueuePages,
  readInitial,
  type PublicQueue,
} from '@/lib/public/entities';
import type { Queue as QueueRow } from '@/types/entities';

const ACTIVE_STATUSES = ['waiting', 'called', 'in_progress'];

// Pre-render one HTML file per queue per supported locale (SDK 57: `{ params }`).
export async function generateStaticParams({ params }: { params: { locale: string } }) {
  const pages = await primeQueuePages();
  return pages
    .filter((page) => page.locales.includes(params.locale))
    .map((page) => ({ locale: params.locale, id: page.id }));
}

export default function UserQueueScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const {
    id,
    locale = 'en',
    claimed,
  } = useLocalSearchParams<{ id: string; locale: string; claimed?: string }>();
  const { user } = useAuth();

  const publicQueue = readInitial<PublicQueue>(`queue:${id}`);
  const [loadedQueue, setLoadedQueue] = useState<{ id: string; data: QueueRow | null } | null>(
    null,
  );
  const queue = loadedQueue?.id === id ? loadedQueue.data : null;
  const currentQueue = queue ?? publicQueue;
  const {
    tickets,
    loading: ticketsLoading,
    refresh,
  } = useQueueTicketsRealtime(
    currentQueue && getQueueModeConfig(currentQueue.mode).customerFlow === 'booking'
      ? (id ?? '')
      : '',
  );
  const [pageLoading, setPageLoading] = useState(true);
  const [cancelling, setCancelling] = useState(false);
  const [extendingLate, setExtendingLate] = useState(false);
  const [showLatePicker, setShowLatePicker] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const scrollRef = useRef<ScrollView>(null);

  const myTicket = useMemo(
    () => tickets.find((t) => t.user_id === user?.id && ACTIVE_STATUSES.includes(t.status)) ?? null,
    [tickets, user?.id],
  );

  async function handleCancel() {
    if (!myTicket) return;
    setCancelling(true);
    await cancelTicket(myTicket.id);
    // Refresh immediately so the ticket card disappears and the page falls back
    // to its start state (Book now); do not wait for the realtime echo.
    await refresh();
    setCancelling(false);
    setShowLatePicker(false);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  }

  async function handleExtendLate(minutes: number) {
    if (!myTicket) return;
    setExtendingLate(true);
    await extendCheckInDeadline(myTicket.id, minutes);
    setExtendingLate(false);
    setShowLatePicker(false);
  }

  const loadQueue = useCallback(async () => {
    if (!id) return;
    const q = (await getQueueById(id, locale).catch(() => null)) as QueueRow | null;
    setLoadedQueue({ id, data: q });
  }, [id, locale]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([loadQueue(), refresh()]);
    } finally {
      setRefreshing(false);
    }
  }, [loadQueue, refresh]);

  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      // Self-heal device registration: if the startup attempt failed (e.g. the
      // storage read raced sign-in), opening a queue registers it now so
      // reminders for this booking can be delivered.
      if (user) void registerForPush();
      setPageLoading(true);
      void loadQueue().finally(() => setPageLoading(false));
    }, [id, user, loadQueue]),
  );

  // Static export / first client render: the interactive screen's data is
  // fetched in an effect, so without this the prerendered HTML would be just a
  // loader. Render the public entity from the build cache (SSG) or the
  // serialized hydration payload so the page is crawlable.
  if (currentQueue && getQueueModeConfig(currentQueue.mode).occurrences)
    return <AttendanceQueueRedirect queueId={id} locale={locale} />;

  if (!queue && publicQueue) {
    const text = localizeByName(publicQueue.queue_translations, locale, publicQueue.default_locale);
    const org = publicQueue.organizations;
    const orgText = org
      ? localizeByName(org.organization_translations, locale, org.default_locale)
      : null;
    const category = publicQueue.category ? getCategory(publicQueue.category) : undefined;
    return (
      <PublicShell title={text.name}>
        <QueueContent description={text.description} workingHours={publicQueue.working_hours} />
        <PublicLink
          href={`${lhref('/queues/', locale)}${publicQueue.id}/book`}
          label={t('queue.bookNow')}
        >
          <ThemedText type="linkPrimary">{t('queue.bookNow')}</ThemedText>
        </PublicLink>
        <EntitySeo kind="queue" id={id} locale={locale} showAnswers />
        {text.address ? <ThemedText type="small">{text.address}</ThemedText> : null}
        {orgText?.name && org ? (
          <PublicLink href={`${lhref('/org/', locale)}${org.id}`} label={orgText.name}>
            <ThemedText type="linkPrimary">{orgText.name}</ThemedText>
          </PublicLink>
        ) : null}
        {category ? (
          <PublicLink
            href={`${lhref('/browse/', locale)}${category.value}`}
            label={t(category.labelKey)}
          >
            <ThemedText type="linkPrimary">{t(category.labelKey)}</ThemedText>
          </PublicLink>
        ) : null}
      </PublicShell>
    );
  }

  if (pageLoading && ticketsLoading) {
    return (
      <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
        <ThemedView style={styles.center}>
          <ThemedText>{t('common.loading')}</ThemedText>
        </ThemedView>
      </SafeAreaView>
    );
  }

  if (!queue) {
    return (
      <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
        <NoIndexHead />
        <ThemedView style={styles.center}>
          <ThemedText>{pageLoading ? t('common.loading') : t('common.notFound')}</ThemedText>
        </ThemedView>
      </SafeAreaView>
    );
  }

  const isDisabled = queue.status !== 'active';
  const address = [queue.address, queue.city, queue.country].filter(Boolean).join(', ');

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen
        options={{
          title: queue.name ?? '',
          // Reaching this page straight from a freed-slot claim: no transition.
          // react-native-screens' removal transition crashes Fabric/Android if
          // any view inside the outgoing screen is re-parented while marked
          // (react-native-screens #4677); skipping the animation avoids the
          // class entirely. The claim screen also freezes its state updates.
          ...(claimed ? { animation: 'none' as const } : {}),
        }}
      />
      <RefreshableScrollView
        scrollRef={scrollRef}
        refreshing={refreshing}
        onRefresh={onRefresh}
        contentContainerStyle={styles.scroll}
      >
        <ThemedView style={[styles.compactHeader, { borderColor: theme.border }]}>
          <ThemedText type="title">{queue.name}</ThemedText>
          {queue.organization_name && queue.organization_id && (
            <PublicLink
              href={`${lhref('/org/', locale)}${queue.organization_id}`}
              label={queue.organization_name}
            >
              <ThemedText type="smallBold">{queue.organization_name}</ThemedText>
            </PublicLink>
          )}
          {address.length > 0 && <ThemedText type="small">{address}</ThemedText>}
          <QueueContent description={queue.description} workingHours={queue.working_hours} />
          {queue.is_paid && queue.ticket_price ? (
            <ThemedText type="smallBold" themeColor="textSecondary">
              {t('queue.paidPrice', {
                amount: Number(queue.ticket_price).toFixed(2),
                currency: queue.currency,
              })}
            </ThemedText>
          ) : null}
        </ThemedView>

        {myTicket ? (
          <ThemedView style={[styles.ticketCard, { borderColor: theme.border }]}>
            <ThemedView style={styles.ticketTop}>
              <ThemedView>
                <ThemedText type="smallBold">
                  {myTicket.ticket_number ?? t('queue.yourTicket')}
                </ThemedText>
                <ThemedText type="title">#{myTicket.position}</ThemedText>
              </ThemedView>
              <ThemedView
                style={[
                  styles.badge,
                  myTicket.status === 'waiting' && { backgroundColor: '#f59e0b' },
                  myTicket.status === 'called' && { backgroundColor: '#3b82f6' },
                  myTicket.status === 'in_progress' && { backgroundColor: '#8b5cf6' },
                ]}
              >
                <ThemedText style={styles.badgeText}>
                  {t(`queue.ticketStatus.${myTicket.status}`)}
                </ThemedText>
              </ThemedView>
            </ThemedView>

            {myTicket.slot_start && (
              <ThemedText type="small">
                {new Date(myTicket.slot_start).toLocaleDateString()}{' '}
                {new Date(myTicket.slot_start).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
                {myTicket.check_in_deadline &&
                  myTicket.check_in_deadline !== myTicket.slot_start && (
                    <>
                      {' '}
                      <ThemedText style={{ color: '#f59e0b', fontWeight: '600' }}>
                        {t('queue.delayMinutes', {
                          minutes: Math.round(
                            (new Date(myTicket.check_in_deadline).getTime() -
                              new Date(myTicket.slot_start).getTime()) /
                              60000,
                          ),
                        })}
                      </ThemedText>
                    </>
                  )}
              </ThemedText>
            )}

            {myTicket.confirmation_code && (
              <ThemedView style={{ alignItems: 'center', gap: Spacing.one }}>
                <QRCodeDisplay
                  data={`attndio://${locale}/verify/${myTicket.queue_id}/${myTicket.confirmation_code}`}
                  size={180}
                />
                <ThemedText type="small" style={{ opacity: 0.5 }}>
                  {t('queue.confirmationCode')}
                </ThemedText>
              </ThemedView>
            )}

            {(myTicket.status === 'waiting' || myTicket.status === 'called') && (
              <ThemedView style={{ gap: Spacing.one }}>
                {myTicket.check_in_deadline == null ||
                myTicket.check_in_deadline === myTicket.slot_start ? (
                  !showLatePicker ? (
                    <Button
                      title={t('queue.imLate')}
                      variant="secondary"
                      disabled={extendingLate}
                      onPress={() => setShowLatePicker(true)}
                    />
                  ) : (
                    <ThemedView style={styles.latePicker}>
                      {[5, 10, 15].map((m) => (
                        <Button
                          key={m}
                          title={t('queue.lateMinutes', { minutes: m })}
                          variant="secondary"
                          disabled={extendingLate}
                          onPress={() => handleExtendLate(m)}
                        />
                      ))}
                      <Button
                        title={t('common.cancel')}
                        variant="secondary"
                        onPress={() => setShowLatePicker(false)}
                      />
                    </ThemedView>
                  )
                ) : null}
                <Button
                  title={cancelling ? t('common.loading') : t('queue.cancelBooking')}
                  variant="danger"
                  disabled={cancelling}
                  onPress={handleCancel}
                />
              </ThemedView>
            )}
          </ThemedView>
        ) : (
          <View style={styles.bookCta}>
            <Button
              title={isDisabled ? t('queue.closed') : t('queue.bookNow')}
              fullWidth
              disabled={isDisabled}
              onPress={() => router.push(`${lhref('/queues/')}${queue.id}/book` as any)}
            />
          </View>
        )}
        <ShareRow
          url={localizedUrl(locale, `/queues/${queue.id}`)}
          title={queue.name ?? ''}
          description={queue.description}
        />
        <EntitySeo kind="queue" id={id} locale={locale} showAnswers />
      </RefreshableScrollView>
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
  scroll: { padding: Spacing.four, gap: Spacing.three, ...contentColumn() },
  compactHeader: {
    padding: Spacing.three,
    gap: Spacing.half,
    borderWidth: 1,
    borderRadius: Spacing.three,
  },
  ticketCard: {
    padding: Spacing.three,
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: Spacing.three,
  },
  ticketTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  badge: { paddingHorizontal: Spacing.two, paddingVertical: 2, borderRadius: 12 },
  badgeText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  card: {
    padding: Spacing.three,
    gap: Spacing.half,
    borderWidth: 1,
    borderRadius: Spacing.three,
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: Spacing.two,
  },
  section: { gap: Spacing.two },
  bookCta: { paddingVertical: Spacing.two },
  latePicker: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.one },
  hint: { textAlign: 'center' },
});
