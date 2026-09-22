import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Switch, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { SlotRangePicker, type SlotCell, type SlotRange } from '@/components/slot-range-picker';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useQueueRealtimeSignal } from '@/hooks/use-queue-realtime';
import { getQueueById } from '@/lib/api/queues';
import {
  claimFreedSlot,
  declineFreedSlot,
  getSlotDensity,
  getSlotOccupancy,
  getSlotWatch,
  removeSlotWatch,
  saveSlotWatch,
  type SlotDensity,
  type SlotOffer,
  type SlotWatch,
} from '@/lib/api/freed-slots';
import type { Tables } from '@/types/database';

type QueueRow = Tables<'queues'>;
type DayHours = { enabled?: boolean; start?: string; end?: string };

const JS_DAY_TO_KEY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
const DAYS_AHEAD = 7;
const MAX_ROWS = 24;
const DEFAULT_WINDOW = { start: '09:00', end: '17:00' };

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export default function SlotWatchScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const queueId = id ?? '';

  const [queue, setQueue] = useState<QueueRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [locked, setLocked] = useState(false);
  const [watch, setWatch] = useState<SlotWatch | null>(null);
  const [offers, setOffers] = useState<SlotOffer[]>([]);
  const [selection, setSelection] = useState<SlotRange | null>(null);
  const [autoApply, setAutoApply] = useState(false);
  const [density, setDensity] = useState<SlotDensity | null>(null);
  const [taken, setTaken] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const initialized = useRef(false);

  const hours = useMemo(() => ((queue?.working_hours ?? {}) as Record<string, DayHours>), [queue]);
  const hasConfiguredHours = useMemo(() => Object.values(hours).some((h) => h?.enabled), [hours]);
  const slotDuration = queue?.slot_duration ?? 30;

  // Columns: the next days that are open, chronologically.
  const columns = useMemo(() => {
    const out: { label: string; key: string; date: Date }[] = [];
    const today = new Date();
    for (let i = 0; i < DAYS_AHEAD; i++) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
      const key = JS_DAY_TO_KEY[d.getDay()];
      if (hasConfiguredHours && !hours[key]?.enabled) continue;
      out.push({
        key: d.toISOString(),
        date: d,
        label: `${t(`days.${key}`)} ${d.getDate()}/${d.getMonth() + 1}`,
      });
    }
    return out;
  }, [hours, hasConfiguredHours, t]);

  // Rows: the union of slot start times across those days.
  const rows = useMemo(() => {
    const set = new Set<string>();
    for (const col of columns) {
      const key = JS_DAY_TO_KEY[col.date.getDay()];
      const win =
        hasConfiguredHours && hours[key]?.start && hours[key]?.end
          ? { start: hours[key]!.start!, end: hours[key]!.end! }
          : hasConfiguredHours
            ? null
            : DEFAULT_WINDOW;
      if (!win) continue;
      let m = minutesOf(win.start);
      const end = minutesOf(win.end);
      while (m < end && set.size < MAX_ROWS) {
        set.add(
          `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`,
        );
        m += slotDuration;
      }
    }
    return [...set].sort((a, b) => minutesOf(a) - minutesOf(b));
  }, [columns, hours, hasConfiguredHours, slotDuration]);

  const slotAt = useCallback(
    (col: number, row: number): SlotCell => {
      const column = columns[col];
      const time = rows[row];
      if (!column || !time) return null;
      const dayKey = JS_DAY_TO_KEY[column.date.getDay()];
      const configured = hasConfiguredHours ? hours[dayKey] : undefined;
      const win =
        configured?.start && configured?.end
          ? { start: configured.start, end: configured.end }
          : hasConfiguredHours
            ? null
            : DEFAULT_WINDOW;
      if (!win) return null;
      const m = minutesOf(time);
      if (m < minutesOf(win.start) || m >= minutesOf(win.end)) return null;
      const start = new Date(column.date);
      start.setHours(Math.floor(m / 60), m % 60, 0, 0);
      if (start <= new Date()) return null;
      const end = new Date(start.getTime() + slotDuration * 60000);
      return { start, end };
    },
    [columns, rows, hours, hasConfiguredHours, slotDuration],
  );

  // Every bookable slot on the grid, for occupancy.
  const allSlots = useMemo(() => {
    const out: Date[] = [];
    for (let c = 0; c < columns.length; c++) {
      for (let r = 0; r < rows.length; r++) {
        const cell = slotAt(c, r);
        if (cell) out.push(cell.start);
      }
    }
    return out;
  }, [columns.length, rows.length, slotAt]);

  const selectedSlots = useMemo(() => {
    if (!selection) return [];
    const out: Date[] = [];
    for (let c = selection.start.col; c <= selection.end.col; c++) {
      for (let r = selection.start.row; r <= selection.end.row; r++) {
        const cell = slotAt(c, r);
        if (cell) out.push(cell.start);
      }
    }
    return out.sort((a, b) => a.getTime() - b.getTime());
  }, [selection, slotAt]);

  const refreshOccupancy = useCallback(async () => {
    if (!queueId || allSlots.length === 0) return;
    try {
      const occ = await getSlotOccupancy(queueId, allSlots);
      setTaken(new Set(occ.filter((o) => o.taken >= o.capacity).map((o) => o.slotStart)));
    } catch {
      // occupancy is best-effort; the picker still works without it
    }
  }, [queueId, allSlots]);

  const refreshOffers = useCallback(async () => {
    if (!queueId) return;
    try {
      const { offers: o } = await getSlotWatch(queueId);
      setOffers(o);
    } catch {
      // keep the offers we already have
    }
  }, [queueId]);

  // Live: a ticket change on this queue re-reads availability and may have
  // handed this user a freed slot, so re-check the offers too.
  useQueueRealtimeSignal(queueId, () => {
    void refreshOccupancy();
    void refreshOffers();
  });

  // Map an existing watch back onto grid positions.
  const selectionFromWatch = useCallback(
    (w: SlotWatch): SlotRange | null => {
      let start: { col: number; row: number } | null = null;
      let end: { col: number; row: number } | null = null;
      const from = new Date(w.range_start).getTime();
      const to = new Date(w.range_end).getTime();
      for (let c = 0; c < columns.length; c++) {
        for (let r = 0; r < rows.length; r++) {
          const cell = slotAt(c, r);
          if (!cell) continue;
          const s = cell.start.getTime();
          if (s >= from && s < to) {
            if (!start) start = { col: c, row: r };
            end = { col: c, row: r };
          }
        }
      }
      if (!start || !end) return null;
      return { start, end };
    },
    [columns.length, rows.length, slotAt],
  );

  const firstEnabled = useCallback((): SlotRange | null => {
    for (let c = 0; c < columns.length; c++) {
      for (let r = 0; r < rows.length; r++) {
        if (slotAt(c, r)) return { start: { col: c, row: r }, end: { col: c, row: r } };
      }
    }
    return null;
  }, [columns.length, rows.length, slotAt]);

  useFocusEffect(
    useCallback(() => {
      if (!queueId) return;
      setLoading(true);
      setError(null);
      (async () => {
        try {
          const q = await getQueueById(queueId);
          setQueue(q as QueueRow | null);
        } catch {
          setQueue(null);
        }
        try {
          const { watch: w, offers: o } = await getSlotWatch(queueId);
          setWatch(w);
          setOffers(o);
          setAutoApply(w?.auto_apply ?? false);
          initialized.current = false;
        } catch {
          setLocked(true);
        } finally {
          setLoading(false);
        }
      })();
    }, [queueId]),
  );

  // Default the selection once the grid exists (existing watch range, else first
  // bookable cell) so the two handles are visible immediately.
  useEffect(() => {
    if (initialized.current || columns.length === 0 || rows.length === 0) return;
    const fromWatch = watch ? selectionFromWatch(watch) : null;
    setSelection(fromWatch ?? firstEnabled());
    initialized.current = true;
  }, [watch, columns.length, rows.length, selectionFromWatch, firstEnabled]);

  useEffect(() => {
    // Async external sync (occupancy); the setState happens after the await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refreshOccupancy();
  }, [refreshOccupancy]);

  // Density: users applied / selected slots, debounced so dragging is smooth.
  useEffect(() => {
    if (!queueId || locked || selectedSlots.length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDensity(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const d = await getSlotDensity(queueId, selectedSlots);
        if (!cancelled) setDensity(d);
      } catch {
        if (!cancelled) setDensity(null);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [queueId, locked, selectedSlots]);

  async function handleSave() {
    if (!selectedSlots.length) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await saveSlotWatch(queueId, {
        start: selectedSlots[0],
        end: selectedSlots[selectedSlots.length - 1],
        autoApply,
      });
      setWatch(saved);
      const { offers: o } = await getSlotWatch(queueId);
      setOffers(o);
    } catch {
      setError(t('freedSlots.errSave'));
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove() {
    setSaving(true);
    try {
      await removeSlotWatch(queueId);
      setWatch(null);
    } finally {
      setSaving(false);
    }
  }

  async function resolveOffer(offerId: string, action: 'claim' | 'decline') {
    try {
      if (action === 'claim') await claimFreedSlot(offerId);
      else await declineFreedSlot(offerId);
    } catch {
      // another offer may have taken it first; refresh below anyway
    }
    try {
      const { offers: o } = await getSlotWatch(queueId);
      setOffers(o);
    } catch {
      setOffers([]);
    }
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
        <ThemedView style={styles.center}>
          <ThemedText>{t('common.loading')}</ThemedText>
        </ThemedView>
      </SafeAreaView>
    );
  }

  if (locked) {
    return (
      <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
        <Stack.Screen options={{ title: t('freedSlots.title') }} />
        <ThemedView style={styles.center}>
          <ThemedText type="subtitle">{t('freedSlots.locked')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary" style={{ textAlign: 'center' }}>
            {t('freedSlots.lockedHint')}
          </ThemedText>
          <Button
            title={t('freedSlots.lockedCta')}
            onPress={() => router.push('/(app)/account/subscription' as any)}
          />
        </ThemedView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: t('freedSlots.title'), headerBackTitle: t('common.back') }} />
      <ScrollView contentContainerStyle={styles.scroll}>
        <ThemedText type="small" themeColor="textSecondary">
          {t('freedSlots.subtitle')}
        </ThemedText>

        {offers.map((offer) => (
          <ThemedView
            key={offer.id}
            style={[styles.offerCard, { borderColor: theme.primary }]}
          >
            <ThemedText type="smallBold">{t('freedSlots.offerTitle')}</ThemedText>
            <ThemedText type="small">
              {t('freedSlots.offerAt', {
                queue: queue?.name ?? '',
                time: new Date(offer.slot_start).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                }),
                date: new Date(offer.slot_start).toLocaleDateString(),
              })}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {t('freedSlots.offerExpires', {
                time: new Date(offer.expires_at).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                }),
              })}
            </ThemedText>
            <View style={styles.offerActions}>
              <Button title={t('freedSlots.claim')} onPress={() => void resolveOffer(offer.id, 'claim')} />
              <Button
                title={t('freedSlots.decline')}
                variant="secondary"
                onPress={() => void resolveOffer(offer.id, 'decline')}
              />
            </View>
          </ThemedView>
        ))}

        <ThemedView style={[styles.card, { borderColor: theme.border }]}>
          <ThemedText type="subtitle">{t('freedSlots.rangeLabel')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('freedSlots.rangeHint')}
          </ThemedText>
          {columns.length === 0 || rows.length === 0 ? (
            <ThemedText type="small">{t('freedSlots.noSlots')}</ThemedText>
          ) : (
            <SlotRangePicker
              columns={columns}
              rows={rows}
              slotAt={slotAt}
              taken={taken}
              value={selection}
              onChange={setSelection}
            />
          )}
          <ThemedText type="small" themeColor="textSecondary">
            {density
              ? t('freedSlots.density', { applied: density.applied, slots: density.slots })
              : selectedSlots.length > 0
                ? t('freedSlots.slotsSelected', { count: selectedSlots.length })
                : t('freedSlots.rangeHint')}
          </ThemedText>
        </ThemedView>

        <ThemedView style={[styles.card, { borderColor: theme.border }]}>
          <View style={styles.switchRow}>
            <ThemedView style={{ flex: 1 }}>
              <ThemedText type="smallBold">{t('freedSlots.autoApply')}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {t('freedSlots.autoApplyHint')}
              </ThemedText>
            </ThemedView>
            <Switch value={autoApply} onValueChange={setAutoApply} />
          </View>
        </ThemedView>

        {watch && (
          <ThemedView style={[styles.card, { borderColor: theme.border }]}>
            <ThemedText type="small">{t('freedSlots.watching')}</ThemedText>
            <ThemedText type="smallBold">
              {new Date(watch.range_start).toLocaleString()} →{' '}
              {new Date(watch.range_end).toLocaleString()}
            </ThemedText>
          </ThemedView>
        )}

        {error && (
          <ThemedText type="small" style={{ color: theme.danger }}>
            {error}
          </ThemedText>
        )}
      </ScrollView>

      <ThemedView style={styles.footer}>
        {watch && (
          <Button
            title={t('freedSlots.remove')}
            variant="secondary"
            disabled={saving}
            onPress={() => void handleRemove()}
          />
        )}
        <Button
          title={saving ? t('common.loading') : watch ? t('freedSlots.update') : t('freedSlots.save')}
          fullWidth
          disabled={saving || selectedSlots.length === 0}
          onPress={() => void handleSave()}
        />
      </ThemedView>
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
  scroll: { padding: Spacing.four, gap: Spacing.three },
  card: { gap: Spacing.two, padding: Spacing.three, borderWidth: 1, borderRadius: Spacing.three },
  offerCard: { gap: Spacing.one, padding: Spacing.three, borderWidth: 2, borderRadius: Spacing.three },
  offerActions: { flexDirection: 'row', gap: Spacing.two, marginTop: Spacing.one },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  footer: { flexDirection: 'row', gap: Spacing.two, padding: Spacing.four },
});
