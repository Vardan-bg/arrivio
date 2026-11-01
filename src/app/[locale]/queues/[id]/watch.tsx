import { lhref } from '@/lib/i18n/href';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Switch, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { PremiumButton } from '@/components/premium';
import {
  SlotRangePicker,
  type GridPos,
  type SlotCell,
  type SlotRange,
} from '@/components/slot-range-picker';
import { Spacing, contentColumn } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useQueueRealtimeSignal } from '@/hooks/use-queue-realtime';
import { useRangeWatchers, type WatcherRange } from '@/hooks/use-range-watchers';
import { ApiError } from '@/lib/api-client';
import { getQueueById } from '@/lib/api/queues';
import { getQueueModeConfig } from '@/lib/queue-modes';
import { AttendanceQueueRedirect } from '@/components/attendance-queue-redirect';
import { getQueueAssignments, getOrgAssignments } from '@/lib/api/queue-assignments';
import { bookTicket } from '@/lib/api/tickets';
import { formatDateTime } from '@/lib/datetime';
import {
  claimFreedSlot,
  getSlotOccupancy,
  getSlotWatch,
  removeSlotWatch,
  saveSlotWatch,
  searchSlots,
  setSlotWatchReAlert,
  type SlotOffer,
  type SlotWatch,
  type WatchQuota,
} from '@/lib/api/freed-slots';
import type { Tables } from '@/types/database';

type QueueRow = Tables<'queues'>;
type Assignment = Tables<'queue_assignments'>;
type DayHours = { enabled?: boolean; start?: string; end?: string };

const JS_DAY_TO_KEY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
const DAYS_AHEAD = 7;
const MAX_ROWS = 24;
const DEFAULT_WINDOW = { start: '09:00', end: '17:00' };

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/**
 * Freed-slot view for one queue + service — one screen, two states.
 *
 * - **claim**: a single-cell grid (the pending offer, or any open slot) with
 *   Remove / Edit / Claim.
 * - **edit**: the alert's range editor (two handles) with Remove / Update.
 *
 * `mode` picks the entry state (`claim` from "Find a slot", `edit` otherwise); a
 * fresh service with no alert always opens the editor.
 */
export default function SlotWatchScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { id, assignment, mode, locale } = useLocalSearchParams<{
    id: string;
    assignment?: string;
    mode?: string;
    locale?: string;
  }>();
  const queueId = id ?? '';
  const assignmentId = assignment ?? null;

  const [queue, setQueue] = useState<QueueRow | null>(null);
  const [attendanceId, setAttendanceId] = useState<string | null>(null);
  const [services, setServices] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [locked, setLocked] = useState(false);
  const [watch, setWatch] = useState<SlotWatch | null>(null);
  const [offers, setOffers] = useState<SlotOffer[]>([]);
  const [quota, setQuota] = useState<WatchQuota>({ used: 0, limit: 3 });
  const [selection, setSelection] = useState<SlotRange | null>(null);
  const [autoApply, setAutoApply] = useState(false);
  const [reAlert, setReAlert] = useState(false);
  const [taken, setTaken] = useState<Set<string>>(new Set());
  /** No availability data yet → the grid renders every cell as locked. */
  const [occupancyLoading, setOccupancyLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const initialized = useRef(false);
  /** Last offer the claim view auto-selected (a new offer re-selects its slot). */
  const lastOfferId = useRef<string | null>(null);
  /** Once we navigate away, the outgoing screen must never set state again:
   *  react-native-screens keeps its view tree mounted for the removal
   *  transition, and a same-frame update lets Fabric re-parent a native view
   *  while it is marked for removal -> Android crash
   *  "addViewAt: ... child already has a parent" (react-native-screens #4677).
   *  The claim itself emits a realtime ticket signal, so `refreshOffers` /
   *  `refreshOccupancy` are the most likely late writers. */
  const leavingRef = useRef(false);

  const hours = useMemo(() => (queue?.working_hours ?? {}) as Record<string, DayHours>, [queue]);
  const hasConfiguredHours = useMemo(() => Object.values(hours).some((h) => h?.enabled), [hours]);
  const slotDuration = queue?.slot_duration ?? 30;

  // A notification link can point at a service that was removed or lost its
  // operators; fall back to the service picker instead of rendering a grid
  // where every cell reads as full (capacity 0 == everything taken).
  const assignmentValid = !assignmentId || services.some((s) => s.id === assignmentId);

  // One screen, two states: claim (pick a slot) and edit (adjust the alert's
  // range). `mode` picks the entry state; a pending offer keeps the claim view
  // unless the user explicitly asked for edit.
  const offerMode = offers.length > 0;
  const [editing, setEditing] = useState(mode === 'edit');

  // Day-granularity watch = its range starts at local midnight.
  const dayWatch = useMemo(() => {
    if (!watch) return false;
    const d = new Date(watch.range_start);
    return d.getHours() === 0 && d.getMinutes() === 0;
  }, [watch]);

  // The claim view collapses the grid onto one day — the offered slot's day, or
  // a day-granularity watch's first day — so the reserved slot is on screen. The
  // range editor keeps the open days so both handles have room.
  const focusDay = !editing && (offerMode || dayWatch);
  const focusDate = useMemo(() => {
    if (!focusDay) return null;
    const src = offers[0]?.slot_start ?? watch?.range_start;
    if (!src) return null;
    const d = new Date(src);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }, [focusDay, offers, watch]);

  const columns = useMemo(() => {
    if (focusDay) {
      if (!focusDate) return [] as { label: string; key: string; date: Date }[];
      const key = JS_DAY_TO_KEY[focusDate.getDay()];
      return [
        {
          key: focusDate.toISOString(),
          date: focusDate,
          label: `${t(`days.${key}`)} ${focusDate.getDate()}/${focusDate.getMonth() + 1}`,
        },
      ];
    }
    const out: { label: string; key: string; date: Date }[] = [];
    const today = new Date();
    const startDay = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    // An existing watch may span further than the default window; keep its whole
    // range representable so re-saving never silently shrinks it.
    let dayCount = DAYS_AHEAD;
    if (watch?.range_end) {
      const end = new Date(watch.range_end);
      const endDay = new Date(end.getFullYear(), end.getMonth(), end.getDate());
      dayCount = Math.max(
        dayCount,
        Math.round((endDay.getTime() - startDay.getTime()) / 86400000) + 1,
      );
    }
    for (let i = 0; i < dayCount; i++) {
      const d = new Date(startDay.getFullYear(), startDay.getMonth(), startDay.getDate() + i);
      const key = JS_DAY_TO_KEY[d.getDay()];
      if (hasConfiguredHours && !hours[key]?.enabled) continue;
      out.push({
        key: d.toISOString(),
        date: d,
        label: `${t(`days.${key}`)} ${d.getDate()}/${d.getMonth() + 1}`,
      });
    }
    return out;
  }, [focusDay, focusDate, hours, hasConfiguredHours, t, watch]);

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
      return { start, end: new Date(start.getTime() + slotDuration * 60000) };
    },
    [columns, rows, hours, hasConfiguredHours, slotDuration],
  );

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

  const activeOffers = useMemo(
    () => new Set(offers.map((o) => new Date(o.slot_start).toISOString())),
    [offers],
  );

  const selectedStart = useMemo(() => {
    if (!selection) return null;
    const cell = slotAt(selection.start.col, selection.start.row);
    return cell ? cell.start.toISOString() : null;
  }, [selection, slotAt]);

  const selectedOffer = useMemo(
    () => offers.find((o) => new Date(o.slot_start).toISOString() === selectedStart) ?? null,
    [offers, selectedStart],
  );

  const selectedCellObj = useMemo(
    () => (selection ? slotAt(selection.start.col, selection.start.row) : null),
    [selection, slotAt],
  );

  const selectedTaken = selectedStart ? taken.has(selectedStart) : false;
  const canAccept = !occupancyLoading && !!selectedCellObj && (!!selectedOffer || !selectedTaken);

  // Ticking countdown to when the reservation lapses (the slot opens to
  // everyone) — the soonest expiry across the pending offers.
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    if (offers.length === 0) return;
    const timer = setInterval(() => {
      if (leavingRef.current) return;
      setNowTick(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [offers.length]);

  const remaining = useMemo(() => {
    if (offers.length === 0) return '';
    const expiry = offers.reduce(
      (min, o) => Math.min(min, new Date(o.expires_at).getTime()),
      Number.POSITIVE_INFINITY,
    );
    const ms = Math.max(0, expiry - nowTick);
    return `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;
  }, [offers, nowTick]);

  // The lock is live while the offer hasn't lapsed: the CTA is "Claim" (spends
  // the claim regardless of which slot is selected); otherwise it's a plain
  // "Book HH:MM" on the selected open slot.
  const offerLive = offers.length > 0 && new Date(offers[0].expires_at).getTime() > nowTick;
  const acceptLabel = offerLive
    ? t('freedSlots.claim')
    : selectedCellObj
      ? t('freedSlots.bookAt', {
          time: selectedCellObj.start.toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          }),
        })
      : t('freedSlots.book');

  const refreshOccupancy = useCallback(async () => {
    if (!queueId || allSlots.length === 0) return;
    try {
      const occ = await getSlotOccupancy(queueId, assignmentId, allSlots);
      if (leavingRef.current) return;
      setTaken(new Set(occ.filter((o) => o.taken >= o.capacity).map((o) => o.slotStart)));
    } catch {
      // occupancy is best-effort
    } finally {
      if (!leavingRef.current) setOccupancyLoading(false);
    }
  }, [queueId, assignmentId, allSlots]);

  const refreshOffers = useCallback(async () => {
    if (!queueId) return;
    try {
      const res = await getSlotWatch(queueId, assignmentId);
      if (leavingRef.current) return;
      setOffers(res.offers);
    } catch {
      // keep the offers we already have
    }
  }, [queueId, assignmentId]);

  useQueueRealtimeSignal(queueId, () => {
    if (leavingRef.current) return;
    void refreshOccupancy();
    void refreshOffers();
  });

  const cellForStart = useCallback(
    (iso: string): SlotRange | null => {
      for (let c = 0; c < columns.length; c++) {
        for (let r = 0; r < rows.length; r++) {
          const cell = slotAt(c, r);
          if (cell && cell.start.toISOString() === iso)
            return { start: { col: c, row: r }, end: { col: c, row: r } };
        }
      }
      return null;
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

  const firstFree = useCallback((): SlotRange | null => {
    for (let c = 0; c < columns.length; c++) {
      for (let r = 0; r < rows.length; r++) {
        const cell = slotAt(c, r);
        if (cell && !taken.has(cell.start.toISOString()))
          return { start: { col: c, row: r }, end: { col: c, row: r } };
      }
    }
    return null;
  }, [columns.length, rows.length, slotAt, taken]);

  // Map an existing watch back onto grid positions so its range lands on the
  // editor's two handles (first/last cell whose start falls inside the watch).
  const selectionFromWatch = useCallback(
    (w: SlotWatch): SlotRange | null => {
      const from = new Date(w.range_start).getTime();
      const to = new Date(w.range_end).getTime();
      let start: GridPos | null = null;
      let end: GridPos | null = null;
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
      return start && end ? { start, end } : null;
    },
    [columns.length, rows.length, slotAt],
  );

  // Every selectable slot inside the range, in grid reading order (columns are
  // chronological days, so the endpoints are the range's first/last slot).
  const selectedSlots = useMemo(() => {
    if (!selection) return [] as Date[];
    const cmp = (a: GridPos, b: GridPos) => a.col - b.col || a.row - b.row;
    const out: Date[] = [];
    for (let c = 0; c < columns.length; c++) {
      for (let r = 0; r < rows.length; r++) {
        const pos = { col: c, row: r };
        if (cmp(selection.start, pos) > 0 || cmp(pos, selection.end) > 0) continue;
        const cell = slotAt(c, r);
        if (cell) out.push(cell.start);
      }
    }
    return out;
  }, [selection, columns.length, rows.length, slotAt]);

  const isRange =
    !!selection &&
    (selection.start.col !== selection.end.col || selection.start.row !== selection.end.row);
  const busySelection =
    !occupancyLoading &&
    selectedSlots.length > 0 &&
    selectedSlots.every((slot) => taken.has(slot.toISOString()));
  const canSaveAlert = busySelection && !saving;

  // Watcher count for the range being edited ("N watching this range").
  const editRange = useMemo<WatcherRange | null>(() => {
    if (selectedSlots.length === 0) return null;
    const last = selectedSlots[selectedSlots.length - 1];
    return { start: selectedSlots[0], end: new Date(last.getTime() + slotDuration * 60000) };
  }, [selectedSlots, slotDuration]);
  const rangeWatchers = useRangeWatchers(queueId, assignmentId, editing ? editRange : null);

  useFocusEffect(
    useCallback(() => {
      if (!queueId) return;
      setAttendanceId(null);
      setLoading(true);
      setError(null);
      (async () => {
        try {
          const q = await getQueueById(queueId, locale);
          if (q && getQueueModeConfig(q.mode).occurrences) {
            setAttendanceId(q.id);
            setLoading(false);
            return;
          }
          setQueue(q as QueueRow | null);
          const orgId = (q as QueueRow | null)?.organization_id ?? null;
          const [local, global] = await Promise.all([
            getQueueAssignments(queueId).catch(() => [] as Assignment[]),
            orgId
              ? getOrgAssignments(orgId).catch(() => [] as Assignment[])
              : Promise.resolve([] as Assignment[]),
          ]);
          const all = [...global, ...local];
          const withChildren = new Set(all.filter((a) => a.parent_id).map((a) => a.parent_id!));
          setServices(all.filter((a) => !withChildren.has(a.id) && (a.operator_count ?? 0) > 0));
        } catch {
          setQueue(null);
        }
        if (!assignmentId || !assignmentValid) {
          setLoading(false);
          return;
        }
        try {
          const res = await getSlotWatch(queueId, assignmentId);
          setWatch(res.watch);
          // Entry default: an explicit mode wins; otherwise a fresh service with
          // no alert opens the editor, an existing alert opens the claim view.
          if (mode !== 'claim' && mode !== 'edit') setEditing(res.watch == null);
          // A missed alert (inactive, range still ahead) opens in the editor so
          // the user can re-arm it in one step.
          if (res.watch && !res.watch.active) setEditing(true);
          setOffers(res.offers);
          setQuota(res.quota);
          setAutoApply(res.watch?.auto_apply ?? false);
          setReAlert(res.watch?.re_alert ?? false);
          initialized.current = false;
        } catch {
          setLocked(true);
        } finally {
          setLoading(false);
        }
      })();
    }, [queueId, assignmentId, assignmentValid, mode, locale]),
  );

  // Flipping between claim and edit re-picks the selection for that view.
  useEffect(() => {
    initialized.current = false;
  }, [editing]);

  // Preselect: the offered slot first, else the watch's whole range, else the
  // first bookable cell — so the user lands on something actionable.
  useEffect(() => {
    if (initialized.current || columns.length === 0 || rows.length === 0) return;
    const fromOffer =
      !editing && offers[0] ? cellForStart(new Date(offers[0].slot_start).toISOString()) : null;
    const fromWatch = editing && watch ? selectionFromWatch(watch) : null;
    setSelection(fromOffer ?? fromWatch ?? firstEnabled());
    initialized.current = true;
  }, [
    editing,
    offers,
    watch,
    columns.length,
    rows.length,
    cellForStart,
    selectionFromWatch,
    firstEnabled,
  ]);

  // An offer can arrive after the screen has already picked a free cell (the
  // realtime ticket signal or a fresh search). The claim copy says the
  // highlighted slot is reserved, so claim must act on that slot — otherwise
  // the claim spends the reservation on whatever cell was selected first.
  // Only a *new* offer re-selects: a manual choice after it stays untouched.
  useEffect(() => {
    const offer = editing ? null : offers[0];
    if (!offer || offer.id === lastOfferId.current) return;
    lastOfferId.current = offer.id;
    const cell = cellForStart(new Date(offer.slot_start).toISOString());
    if (!cell) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelection(cell);
  }, [editing, offers, cellForStart]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refreshOccupancy();
  }, [refreshOccupancy]);

  // In the claim view without an offer, land on a free cell — the first grid
  // cell is often full, which would leave the footer disabled on arrival.
  useEffect(() => {
    if (editing || offerMode || !initialized.current) return;
    if (selectedCellObj && !taken.has(selectedCellObj.start.toISOString())) return;
    const free = firstFree();
    if (!free) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelection(free);
  }, [editing, offerMode, selectedCellObj, taken, firstFree]);

  async function handleSave() {
    if (!canSaveAlert) return;
    const first = selectedSlots[0];
    const last = selectedSlots[selectedSlots.length - 1];
    setSaving(true);
    setError(null);
    try {
      const saved = await saveSlotWatch(queueId, {
        assignmentId,
        start: first,
        end: new Date(last.getTime() + slotDuration * 60000),
        autoApply,
        reAlert,
      });
      setWatch(saved);
      // Re-run the freed-slot search for the saved range so an already-open slot
      // is offered now instead of waiting for the next release.
      if (selectedSlots.length > 0) {
        await searchSlots(queueId, assignmentId, selectedSlots).catch(() => 0);
      }
      const res = await getSlotWatch(queueId, assignmentId);
      setOffers(res.offers);
      setQuota(res.quota);
      setEditing(false);
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      setError(/watch_limit/.test(msg) ? t('freedSlots.watchLimit') : t('freedSlots.errSave'));
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove() {
    setSaving(true);
    // Removed → nothing left to show on this screen; return to the alerts list.
    // Do not clear local state here: this screen is being removed, and a
    // same-commit setState while react-native-screens runs the removal
    // transition re-parents native views and crashes Android Fabric
    // ("addViewAt: ... child already has a parent", react-native-screens #4677).
    let leaving = false;
    try {
      await removeSlotWatch(queueId, assignmentId);
      leaving = true;
      leavingRef.current = true;
      if (router.canGoBack()) router.back();
      else router.replace(`${lhref('')}/user/watches` as never);
    } finally {
      if (!leaving) setSaving(false);
    }
  }

  // Accept the selection: claim the offer if one is selected, otherwise book the
  // free slot. Stop just leaves the screen (offers stay pending until expiry).
  async function handleAccept() {
    if (!queueId || !selectedCellObj || isRange || !canAccept || saving) return;
    setSaving(true);
    setError(null);
    // Once the claim/book succeeds we navigate away. Do NOT run another
    // setState on this screen afterwards: react-native-screens keeps the
    // outgoing subtree mounted for the removal transition, and a same-commit
    // update makes Fabric re-parent a native view while it is marked for
    // removal -> Android crash "addViewAt: ... child already has a parent"
    // (react-native-screens #4677, RN Fabric). `finally` used to do exactly
    // that with setSaving(false).
    let leaving = false;
    try {
      if (offerLive && offers[0]) {
        // Lock active: spend the claim. If the user picked a slot other than the
        // reserved one, book that and forfeit the reserved slot.
        const target = selectedOffer
          ? undefined
          : { start: selectedCellObj.start, end: selectedCellObj.end };
        await claimFreedSlot(offers[0].id, target);
      } else {
        await bookTicket({
          queueId,
          assignmentId,
          slotStart: selectedCellObj.start,
          slotEnd: selectedCellObj.end,
        });
      }
      leaving = true;
      leavingRef.current = true;
      router.replace(`${lhref('/queues/')}${queueId}?claimed=1` as never);
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : '';
      setError(
        /expired/i.test(msg)
          ? t('freedSlots.errExpired')
          : /slot_taken/i.test(msg)
            ? t('freedSlots.errSlotTaken')
            : /active/i.test(msg)
              ? t('book.errActiveTicket')
              : /reserved/i.test(msg)
                ? t('book.errSlotReserved')
                : t('freedSlots.errBook'),
      );
      await refreshOffers();
      await refreshOccupancy();
    } finally {
      if (!leaving) setSaving(false);
    }
  }

  /** Toggle the repeating alarm for this alert (claim-page switch). */
  async function handleToggleReAlert(next: boolean) {
    if (!watch) return;
    setWatch({ ...watch, re_alert: next });
    try {
      await setSlotWatchReAlert(watch.id, next);
    } catch {
      setWatch((w) => (w ? { ...w, re_alert: !next } : w));
      setError(t('freedSlots.errReAlert'));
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

  if (attendanceId === queueId)
    return <AttendanceQueueRedirect queueId={queueId} locale={locale ?? 'en'} />;

  if (!assignmentId) {
    return (
      <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
        <Stack.Screen options={{ title: t('freedSlots.title') }} />
        <ScrollView contentContainerStyle={styles.scroll}>
          <ThemedText type="subtitle">{t('freedSlots.pickService')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('freedSlots.pickServiceHint')}
          </ThemedText>
          {services.length === 0 && (
            <ThemedText type="small">{t('freedSlots.noServices')}</ThemedText>
          )}
          {services.map((s) => (
            <Button
              key={s.id}
              title={s.name}
              variant="secondary"
              fullWidth
              onPress={() => router.setParams({ assignment: s.id })}
            />
          ))}
        </ScrollView>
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
            onPress={() => router.push(`${lhref('')}/account/subscription` as any)}
          />
        </ThemedView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen
        options={{
          title: editing
            ? t('freedSlots.title')
            : offerMode
              ? t('freedSlots.offerTitle')
              : t('freedSlots.pickSlotTitle'),
          headerBackTitle: t('common.back'),
          // No transition on this screen. react-native-screens' removal
          // transition marks the outgoing subtree and crashes Fabric/Android
          // when any view is re-parented while marked (screens #4677). The
          // whole screen is temporary (claim → queue), so an instant transition
          // is the safe choice; the target queue page also renders with
          // animation 'none' for the claim link.
          animation: 'none',
        }}
      />
      <ScrollView contentContainerStyle={styles.scroll}>
        {!editing ? (
          <>
            {/* Same card container as the booking steps, so the grid sits on
                the same background and cells read identically in both views. */}
            <ThemedView style={[styles.card, { borderColor: theme.border }]}>
              <ThemedText type="subtitle">
                {offerMode ? t('freedSlots.offerTitle') : t('freedSlots.pickSlotTitle')}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {offerMode ? t('freedSlots.tapActiveHint') : t('freedSlots.pickSlotHint')}
              </ThemedText>
              {offerMode && (
                <>
                  <ThemedText type="smallBold" style={{ color: theme.premium }}>
                    {t('freedSlots.expiresIn', { time: remaining })}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {t('freedSlots.reservedHint')}
                  </ThemedText>
                </>
              )}
              {columns.length === 0 || rows.length === 0 ? (
                <ThemedText type="small">{t('freedSlots.noSlots')}</ThemedText>
              ) : (
                <SlotRangePicker
                  columns={columns}
                  rows={rows}
                  slotAt={slotAt}
                  taken={taken}
                  loading={occupancyLoading}
                  activeCells={activeOffers}
                  value={selection}
                  onChange={setSelection}
                  showClosed
                  singleCell
                  accent={theme.brand}
                  activeBg={theme.premiumSoft}
                />
              )}
            </ThemedView>
            {selectedOffer && watch && (
              <ThemedView style={[styles.card, { borderColor: theme.border }]}>
                <View style={styles.switchRow}>
                  <ThemedView style={{ flex: 1 }}>
                    <ThemedText
                      type="smallBold"
                      themeColor={watch.auto_apply ? 'textSecondary' : undefined}
                    >
                      {t('freedSlots.reAlert')}
                    </ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {watch.auto_apply
                        ? t('freedSlots.reAlertAutoHint')
                        : t('freedSlots.reAlertHint')}
                    </ThemedText>
                  </ThemedView>
                  <Switch
                    testID="claim-re-alert-switch"
                    value={watch.re_alert}
                    disabled={watch.auto_apply}
                    onValueChange={(next) => void handleToggleReAlert(next)}
                  />
                </View>
              </ThemedView>
            )}
          </>
        ) : (
          <>
            <ThemedText type="small" themeColor="textSecondary">
              {t('freedSlots.subtitle')}
            </ThemedText>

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
                  loading={occupancyLoading}
                  activeCells={activeOffers}
                  value={selection}
                  onChange={setSelection}
                  showClosed
                  busyRangesOnly
                />
              )}
              <ThemedText type="small" themeColor="textSecondary">
                {selectedSlots.length > 0
                  ? `${formatDateTime(selectedSlots[0])} → ${formatDateTime(
                      selectedSlots[selectedSlots.length - 1].getTime() + slotDuration * 60000,
                    )}`
                  : t('freedSlots.rangeHint')}
              </ThemedText>
              {rangeWatchers !== null && rangeWatchers > 0 && (
                <ThemedText type="small" themeColor="textSecondary">
                  {t('freedSlots.density', { count: rangeWatchers })}
                </ThemedText>
              )}
              <ThemedText type="small" themeColor="textSecondary">
                {t('freedSlots.quota', { used: quota.used, limit: quota.limit })}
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
              <View style={styles.switchRow}>
                <ThemedView style={{ flex: 1 }}>
                  <ThemedText type="smallBold" themeColor={autoApply ? 'textSecondary' : undefined}>
                    {t('freedSlots.reAlert')}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {autoApply ? t('freedSlots.reAlertAutoHint') : t('freedSlots.reAlertHint')}
                  </ThemedText>
                </ThemedView>
                <Switch
                  testID="re-alert-switch"
                  value={reAlert}
                  disabled={autoApply}
                  onValueChange={setReAlert}
                />
              </View>
            </ThemedView>

            {watch && (
              <ThemedView style={[styles.card, { borderColor: theme.border }]}>
                <ThemedText type="small">{t('freedSlots.watching')}</ThemedText>
                <ThemedText type="smallBold">
                  {formatDateTime(watch.range_start)} → {formatDateTime(watch.range_end)}
                </ThemedText>
              </ThemedView>
            )}
          </>
        )}

        {error && (
          <ThemedText type="small" style={{ color: theme.danger }}>
            {error}
          </ThemedText>
        )}
      </ScrollView>

      <ThemedView style={styles.footer}>
        {!editing ? (
          <>
            {watch && (
              <Button
                title={t('freedSlots.remove')}
                variant="danger"
                disabled={saving}
                onPress={() => void handleRemove()}
              />
            )}
            {watch && (
              <Button
                title={t('common.edit')}
                variant="secondary"
                disabled={saving}
                onPress={() => setEditing(true)}
              />
            )}
            {offerLive ? (
              <PremiumButton
                title={acceptLabel}
                fullWidth
                disabled={!canAccept || saving}
                loading={saving}
                onPress={() => void handleAccept()}
                style={styles.accept}
              />
            ) : (
              <Button
                title={acceptLabel}
                fullWidth
                disabled={!canAccept || saving}
                onPress={() => void handleAccept()}
                style={styles.accept}
              />
            )}
          </>
        ) : (
          <>
            {watch && (
              <Button
                title={t('freedSlots.remove')}
                variant="danger"
                disabled={saving}
                onPress={() => void handleRemove()}
              />
            )}
            <Button
              title={t('freedSlots.chooseSlot')}
              accessibilityRole="button"
              fullWidth
              disabled={saving || occupancyLoading || isRange || !canAccept}
              onPress={() => void handleAccept()}
            />
            <PremiumButton
              title={t('freedSlots.saveFreedAlert')}
              fullWidth
              loading={saving}
              disabled={!canSaveAlert}
              onPress={() => void handleSave()}
            />
          </>
        )}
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
  scroll: { padding: Spacing.four, gap: Spacing.three, ...contentColumn() },
  card: { gap: Spacing.two, padding: Spacing.three, borderWidth: 1, borderRadius: Spacing.three },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  footer: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, padding: Spacing.four },
  accept: { flex: 1 },
});
