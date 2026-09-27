import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { listMyWatches, removeSlotWatch, type MyWatch, type WatchQuota } from '@/lib/api/freed-slots';

/**
 * The subscriber's freed-slot alerts: every active alert (one per service) with
 * View / Remove, plus the quota. Shared by the dashboard "Alerts" tab and the
 * standalone screen. Claiming a freed slot and editing the range both live on
 * the watch screen that View opens.
 */
export function WatchesList() {
  const { t } = useTranslation();
  const theme = useTheme();
  const [watches, setWatches] = useState<MyWatch[]>([]);
  const [quota, setQuota] = useState<WatchQuota>({ used: 0, limit: 3 });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const w = await listMyWatches();
      setWatches(w.watches);
      setQuota(w.quota);
    } catch {
      // not a subscriber, or offline — leave the list empty
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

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

  /** View opens the watch screen: claim a freed slot, or edit the range. */
  function watchPath(w: MyWatch): string {
    const params = [w.assignment_id ? `assignment=${w.assignment_id}` : '', 'mode=claim']
      .filter(Boolean)
      .join('&');
    return `/(app)/user/queues/${w.queue_id}/watch?${params}`;
  }

  return (
    <ScrollView contentContainerStyle={styles.scroll}>
      {loading ? (
        <ThemedText>{t('common.loading')}</ThemedText>
      ) : (
        <>
          <ThemedText type="subtitle">{t('freedSlots.myWatches')}</ThemedText>
          {watches.length === 0 && <ThemedText type="small">{t('freedSlots.noWatches')}</ThemedText>}
          {watches.map((w) => (
            <ThemedView key={w.id} style={[styles.card, { borderColor: theme.border }]}>
              <ThemedText type="smallBold">
                {w.queue_name}
                {w.assignment_name ? ` — ${w.assignment_name}` : ''}
              </ThemedText>
              <ThemedText type="small">
                {new Date(w.range_start).toLocaleString()} → {new Date(w.range_end).toLocaleString()}
              </ThemedText>
              {w.auto_apply && (
                <ThemedText type="small" themeColor="textSecondary">
                  {t('freedSlots.autoApply')}
                </ThemedText>
              )}
              <View style={styles.row}>
                <Button title={t('freedSlots.view')} onPress={() => router.push(watchPath(w) as never)} />
                <Button
                  title={t('freedSlots.remove')}
                  variant="danger"
                  disabled={busy}
                  onPress={() => void cancelWatch(w)}
                />
              </View>
            </ThemedView>
          ))}

          <ThemedText type="small" themeColor="textSecondary">
            {t('freedSlots.quota', { used: quota.used, limit: quota.limit })}
          </ThemedText>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: Spacing.four, gap: Spacing.three, width: '100%', maxWidth: 720, alignSelf: 'center' },
  card: { gap: Spacing.one, padding: Spacing.three, borderWidth: 1, borderRadius: Spacing.three },
  row: { flexDirection: 'row', gap: Spacing.two, marginTop: Spacing.one },
});
