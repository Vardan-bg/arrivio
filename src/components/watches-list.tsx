import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  claimFreedSlot,
  declineFreedSlot,
  listMyOffers,
  listMyWatches,
  removeSlotWatch,
  type MyWatch,
  type SlotOffer,
  type WatchQuota,
} from '@/lib/api/freed-slots';

/**
 * The subscriber's freed-slot watches: every active watch (one per service)
 * with edit / cancel, plus any pending offer to claim or decline, and the
 * quota. Shared by the dashboard "Watches" tab and the standalone screen.
 */
export function WatchesList() {
  const { t } = useTranslation();
  const theme = useTheme();
  const [watches, setWatches] = useState<MyWatch[]>([]);
  const [offers, setOffers] = useState<SlotOffer[]>([]);
  const [quota, setQuota] = useState<WatchQuota>({ used: 0, limit: 3 });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [w, o] = await Promise.all([listMyWatches(), listMyOffers()]);
      setWatches(w.watches);
      setQuota(w.quota);
      setOffers(o);
    } catch {
      // not a subscriber, or offline — leave the lists empty
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  // Load on focus, then poll while focused so a new offer (or an expiry) shows
  // up without leaving the tab.
  useFocusEffect(
    useCallback(() => {
      void load();
      const timer = setInterval(() => void load(true), 10000);
      return () => clearInterval(timer);
    }, [load]),
  );

  async function resolveOffer(offerId: string, action: 'claim' | 'decline') {
    setBusy(true);
    try {
      if (action === 'claim') await claimFreedSlot(offerId);
      else await declineFreedSlot(offerId);
    } catch {
      // someone may have taken it; reload below
    }
    await load();
    setBusy(false);
  }

  async function cancelWatch(w: MyWatch) {
    setBusy(true);
    try {
      await removeSlotWatch(w.queue_id, w.assignment_id);
    } finally {
      await load();
      setBusy(false);
    }
  }

  /** `claim` opens the pick-a-slot view instead of the range editor. */
  function watchPath(w: MyWatch, claim = false): string {
    const params = [
      w.assignment_id ? `assignment=${w.assignment_id}` : '',
      claim ? 'mode=claim' : '',
    ]
      .filter(Boolean)
      .join('&');
    return `/(app)/user/queues/${w.queue_id}/watch${params ? `?${params}` : ''}`;
  }

  return (
    <ScrollView contentContainerStyle={styles.scroll}>
      {loading ? (
        <ThemedText>{t('common.loading')}</ThemedText>
      ) : (
        <>
          {offers.length > 0 && <ThemedText type="subtitle">{t('freedSlots.openOffers')}</ThemedText>}
          {offers.map((offer) => (
            <ThemedView key={offer.id} style={[styles.card, { borderColor: theme.primary }]}>
              <ThemedText type="smallBold">{offer.queue_name ?? t('freedSlots.offerTitle')}</ThemedText>
              <ThemedText type="small">{new Date(offer.slot_start).toLocaleString()}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {t('freedSlots.offerExpires', {
                  time: new Date(offer.expires_at).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  }),
                })}
              </ThemedText>
              <View style={styles.row}>
                <Button
                  title={t('freedSlots.claim')}
                  disabled={busy}
                  onPress={() => void resolveOffer(offer.id, 'claim')}
                />
                <Button
                  title={t('freedSlots.decline')}
                  variant="secondary"
                  disabled={busy}
                  onPress={() => void resolveOffer(offer.id, 'decline')}
                />
              </View>
            </ThemedView>
          ))}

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
              <Button
                title={t('freedSlots.findSlot')}
                onPress={() => router.push(watchPath(w, true) as never)}
              />
              <View style={styles.row}>
                <Button
                  title={t('common.edit')}
                  variant="secondary"
                  onPress={() => router.push(watchPath(w) as never)}
                />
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
