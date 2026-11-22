import { LoadingIndicator } from '@/components/loading-indicator';
import { lhref } from '@/lib/i18n/href';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import Svg, { Circle, Path } from 'react-native-svg';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { RefreshableScrollView } from '@/components/refreshable';
import { Spacing, contentColumn } from '@/constants/theme';
import { useBottomTabsContentInset } from '@/hooks/use-bottom-tabs-content-inset';
import { useTheme } from '@/hooks/use-theme';
import { getAccountSubscription } from '@/lib/api/account';
import {
  listMyWatches,
  removeSlotWatch,
  type MyWatch,
  type WatchQuota,
} from '@/lib/api/freed-slots';
import { formatDateTime } from '@/lib/datetime';

/** Green for the "a slot freed up" badge (the theme's `success` is not green in dark). */
const FOUND_GREEN = '#22c55e';

type BadgeState = 'waiting' | 'found' | 'missed';

/**
 * Status glyph for one alert: a spinner while it actively waits, a green
 * check-in-a-circle once a slot is reserved, a crossed-out clock when the
 * opportunity was missed (the alert stays listed and can be re-armed).
 */
function WatchStatusBadge({ state }: { state: BadgeState }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const label =
    state === 'found'
      ? t('freedSlots.alertReady')
      : state === 'missed'
        ? t('freedSlots.alertMissed')
        : t('freedSlots.alertWaiting');
  return (
    <View accessible accessibilityLabel={label} testID={`alert-badge-${state}`} style={styles.badge}>
      {state === 'found' ? (
        <Svg width={26} height={26} viewBox="0 0 26 26">
          <Circle cx={13} cy={13} r={13} fill={FOUND_GREEN} />
          <Path
            d="M7.5 13.5l3.5 3.5 7.5-8"
            stroke="#fff"
            strokeWidth={2.6}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        </Svg>
      ) : state === 'missed' ? (
        <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
          <Circle cx={12} cy={13} r={8} stroke={theme.textSecondary} strokeWidth={2} />
          <Path
            d="M12 9.5V13l2.5 1.6"
            stroke={theme.textSecondary}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path d="M12 2.5v2.5" stroke={theme.textSecondary} strokeWidth={2} strokeLinecap="round" />
          <Path d="M8.5 2.5h7" stroke={theme.textSecondary} strokeWidth={2} strokeLinecap="round" />
          <Path d="M5.5 4.5l15 17" stroke={theme.textSecondary} strokeWidth={2} strokeLinecap="round" />
        </Svg>
      ) : (
        // Waiting = actively watching: a spinner, not a static clock, so the
        // card reads as "working".
        <LoadingIndicator color={theme.textSecondary} />
      )}
    </View>
  );
}

/** waiting → spinner, found → green check, missed → crossed-out clock. */
function badgeState(w: MyWatch): BadgeState {
  if (w.offer_id) return 'found';
  if (!w.active && w.missed_at) return 'missed';
  return 'waiting';
}

/** m:ss left until (or since) an instant — drives the found-slot countdown. */
function remainingLabel(expiresAt: string, now: number): string {
  const ms = Math.max(0, new Date(expiresAt).getTime() - now);
  return `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;
}

/**
 * The Alerts tab manages **freed-slot alerts**: watched ranges, including a
 * live offer that must be claimed before it expires. Queue tickets and event
 * registrations stay in My places, so the two tabs do not duplicate records;
 * the footer link points there. The monthly quota is part of the Personal plan,
 * so it is shown only to entitled accounts; a free account sees a quiet upgrade
 * hint instead of a misleading "0 of 3".
 */
export function WatchesList() {
  const { t } = useTranslation();
  const theme = useTheme();
  const bottomInset = useBottomTabsContentInset();
  const [watches, setWatches] = useState<MyWatch[]>([]);
  const [quota, setQuota] = useState<WatchQuota>({ used: 0, limit: 3 });
  const [freedUnlocked, setFreedUnlocked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());

  // Tick every second while any alert holds a live reservation, so its claim
  // countdown runs. Idle otherwise (no timer to animate).
  const anyOffer = watches.some((w) => w.offer_id && w.offer_expires_at);
  useEffect(() => {
    if (!anyOffer) return;
    const timer = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [anyOffer]);

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const [watchData, subscription] = await Promise.all([
          listMyWatches().catch(() => ({ watches: [] as MyWatch[], quota: { used: 0, limit: 3 } })),
          getAccountSubscription('consumer').catch(() => null),
        ]);
        setWatches(watchData.watches);
        setQuota(watchData.quota);
        setFreedUnlocked(subscription?.features.freed_slots === true);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [],
  );

  // Load on focus, then poll while focused so a freed-slot assignment shows up
  // without leaving the tab.
  useFocusEffect(
    useCallback(() => {
      void load();
      const timer = setInterval(() => void load(true), 10000);
      return () => clearInterval(timer);
    }, [load]),
  );

  async function cancelWatch(w: MyWatch) {
    setBusy(true);
    try {
      await removeSlotWatch(w.queue_id, w.assignment_id);
    } finally {
      await load();
      setBusy(false);
    }
  }

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  /** View opens the watch screen: claim a freed slot, or edit the range. */
  function watchPath(w: MyWatch): string {
    const params = [w.assignment_id ? `assignment=${w.assignment_id}` : '', 'mode=claim']
      .filter(Boolean)
      .join('&');
    return `${lhref('/queues/')}${w.queue_id}/watch?${params}`;
  }

  function renderWatch(w: MyWatch) {
    const state = badgeState(w);
    return (
      <ThemedView key={w.id} style={[styles.card, { borderColor: theme.border }]}>
        <ThemedText type="smallBold">
          {w.queue_name}
          {w.assignment_name ? ` — ${w.assignment_name}` : ''}
        </ThemedText>
        <ThemedText type="small">
          {formatDateTime(w.range_start)} → {formatDateTime(w.range_end)}
        </ThemedText>
        {w.auto_apply && (
          <ThemedText type="small" themeColor="textSecondary">
            {t('freedSlots.autoApply')}
          </ThemedText>
        )}
        {state === 'found' && w.offer_expires_at && (
          <ThemedText type="smallBold" style={{ color: theme.premium }}>
            {t('freedSlots.offerTimer', {
              time: remainingLabel(w.offer_expires_at, nowTick),
            })}
          </ThemedText>
        )}
        <View style={styles.row}>
          <Button title={state === 'missed' ? t('freedSlots.update') : t('freedSlots.view')} href={watchPath(w)} />
          <Button
            title={t('freedSlots.remove')}
            variant="danger"
            disabled={busy}
            onPress={() => void cancelWatch(w)}
          />
          <WatchStatusBadge state={state} />
        </View>
      </ThemedView>
    );
  }

  return (
    <RefreshableScrollView
      contentContainerStyle={[
        styles.scroll,
        bottomInset > 0 && { paddingBottom: Spacing.four + bottomInset },
      ]}
      refreshing={refreshing}
      onRefresh={onRefresh}
    >
      {loading ? (
        <ThemedText>{t('common.loading')}</ThemedText>
      ) : (
        <>
          <ThemedText type="subtitle">{t('freedSlots.myWatches')}</ThemedText>
          {freedUnlocked ? (
            <>
              {watches.length === 0 && (
                <ThemedText type="small" themeColor="textSecondary">
                  {t('freedSlots.noWatches')}
                </ThemedText>
              )}
              {watches.map(renderWatch)}
              <ThemedText type="small" themeColor="textSecondary">
                {t('freedSlots.quota', { used: quota.used, limit: quota.limit })}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {t('freedSlots.quotaHint')}
              </ThemedText>
            </>
          ) : (
            <>
              {watches.length === 0 && (
                <ThemedText type="small" themeColor="textSecondary">
                  {t('freedSlots.noWatches')}
                </ThemedText>
              )}
              {watches.length > 0 ? watches.map(renderWatch) : null}
              <ThemedText type="small" themeColor="textSecondary">
                {t('freedSlots.locked')}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {t('freedSlots.lockedHint')}
              </ThemedText>
              <Button
                title={t('freedSlots.lockedCta')}
                variant="secondary"
                href={lhref('/account/subscription')}
                style={styles.upgrade}
              />
            </>
          )}
          <ThemedText type="small" themeColor="textSecondary">
            {t('alerts.placesHint')}
          </ThemedText>
          <Button
            title={t('alerts.openPlaces')}
            variant="ghost"
            href={lhref('/my')}
            style={styles.upgrade}
          />
        </>
      )}
    </RefreshableScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: Spacing.four, gap: Spacing.three, ...contentColumn() },
  card: { gap: Spacing.one, padding: Spacing.three, borderWidth: 1, borderRadius: Spacing.three },
  row: { flexDirection: 'row', gap: Spacing.two, marginTop: Spacing.one },
  badge: { marginLeft: 'auto', alignSelf: 'center' },
  upgrade: { alignSelf: 'flex-start' },
});
