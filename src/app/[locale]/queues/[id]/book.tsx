import { lhref } from '@/lib/i18n/href';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { DiscoveryQuestionCard } from '@/components/public/discovery-questions';
import { QueueContent } from '@/components/public/queue-content';
import { AttendanceQueueRedirect } from '@/components/attendance-queue-redirect';
import { queuePageAnswers } from '@/lib/queue-page-faq';
import { PremiumButton } from '@/components/premium';
import { SlotRangePicker, type SlotRange } from '@/components/slot-range-picker';
import { Spacing, contentColumn } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import { useQueueRealtimeSignal } from '@/hooks/use-queue-realtime';
import { useRangeWatchers, type WatcherRange } from '@/hooks/use-range-watchers';
import { getQueueById } from '@/lib/api/queues';
import { getQueueModeConfig } from '@/lib/queue-modes';
import { getQueueAssignments, getOrgAssignments } from '@/lib/api/queue-assignments';
import { supabase } from '@/lib/supabase';
import { bookTicket, checkActiveTicket } from '@/lib/api/tickets';
import { ApiError } from '@/lib/api-client';
import { getDayOccupancy, getSlotOccupancy, saveSlotWatch } from '@/lib/api/freed-slots';
import { getDaySchedule, type DayScheduleBooking } from '@/lib/api/schedule';
import { delayLevel, forecastSlotDelays } from '@/lib/schedule-delay';
import { getAccountSubscription } from '@/lib/api/account';
import { listClients, type Client } from '@/lib/api/clients';
import { horizonDays } from '@/lib/calendar-horizon';
import type { Tables } from '@/types/database';
import type { Queue as QueueRow } from '@/types/entities';

type Assignment = Tables<'queue_assignments'>;

type DayHours = { enabled?: boolean; start?: string; end?: string };
const JS_DAY_TO_KEY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
/** Calendar columns are Monday-first, matching the queue's working hours. */
const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
const DEFAULT_WINDOW = { start: '09:00', end: '17:00' };

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}
function dateKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

/**
 * Booking flow for a scheduled queue.
 *
 * The date step is a calendar grid — weekday columns, one row per week, up to
 * the queue's calendar horizon — with a faint month name painted across each
 * month's cells. The time step is a single-day grid of slots. Both are range
 * pickers with two corner handles and an adaptive action:
 *
 *   date  — a range containing a free day offers "select this day"; a range
 *           where every day is full offers to save a freed-slot alert.
 *   time  — a range containing a free slot offers to book the first free one;
 *           an all-full range offers to save an alert.
 *
 * Availability comes from the backend and refreshes live over the shared WS
 * signal, so taken cells grey out while the user picks.
 */
export default function BookQueueScreen() {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const { id, locale } = useLocalSearchParams<{ id: string; locale?: string }>();
  const { user } = useAuth();

  const [queue, setQueue] = useState<QueueRow | null>(null);
  const [attendanceId, setAttendanceId] = useState<string | null>(null);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [path, setPath] = useState<Assignment[]>([]);
  const [selectedLeaf, setSelectedLeaf] = useState<Assignment | null>(null);
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [daySelection, setDaySelection] = useState<SlotRange | null>(null);
  const [timeSelection, setTimeSelection] = useState<SlotRange | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [alertSaved, setAlertSaved] = useState(false);
  const [capacity, setCapacity] = useState(1);
  const [dayTaken, setDayTaken] = useState<Record<string, number>>({});
  const [slotTaken, setSlotTaken] = useState<Set<string>>(new Set());
  /** Key (`service|day`) whose availability has been loaded — the grids stay
   *  locked until the matching response lands. */
  const [availabilityLoaded, setAvailabilityLoaded] = useState<string | null>(null);
  /** J4: Pro accounts may book on a client's behalf. */
  const [clients, setClients] = useState<Client[]>([]);
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [proUnlocked, setProUnlocked] = useState(false);
  /** Consumer entitlement for freed-slot alerts (the premium booking actions). */
  const [freedUnlocked, setFreedUnlocked] = useState(false);
  /** Anonymized schedule snapshot behind the delay forecast; `bookings: null`
   *  means it could not be loaded, so no prediction is shown. */
  const [schedule, setSchedule] = useState<{
    key: string;
    bookings: DayScheduleBooking[] | null;
  } | null>(null);
  /** Re-anchors the simulation as time passes (active services shrink). */
  const [nowTick, setNowTick] = useState(() => Date.now());

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setFreedUnlocked(false);
      setProUnlocked(false);
      setClients([]);
      setSelectedClientId(null);
      if (user)
        void getAccountSubscription('consumer')
          .then(async ({ features }) => {
            if (!active) return;
            setFreedUnlocked(features.freed_slots === true);
            setProUnlocked(features.clients === true);
            if (features.clients) {
              const rows = await listClients();
              if (active) setClients(rows);
            }
          })
          .catch(() => {});
      return () => {
        active = false;
      };
    }, [user]),
  );

  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      setAttendanceId(null);
      setLoading(true);
      (async () => {
        try {
          const q = await getQueueById(id, locale);
          // Resolve attendance directly to a real event, without a queue view.
          if (q && getQueueModeConfig(q.mode).customerFlow === 'rsvp') {
            setAttendanceId(q.id);
            return;
          }
          setQueue(q as QueueRow | null);
          const orgId = (q as any)?.organization_id;
          const [queueAsgns, orgAsgns] = await Promise.all([
            getQueueAssignments(id).catch(() => [] as Assignment[]),
            orgId ? getOrgAssignments(orgId).catch(() => [] as Assignment[]) : Promise.resolve([]),
          ]);
          setAssignments([...orgAsgns, ...queueAsgns]);
          if (orgAsgns.length + queueAsgns.length === 0) setStep(2);
        } catch {
          setQueue(null);
        } finally {
          setLoading(false);
        }
      })();
    }, [id, locale]),
  );

  const hours = useMemo(() => (queue?.working_hours ?? {}) as Record<string, DayHours>, [queue]);
  const hasConfiguredHours = useMemo(() => Object.values(hours).some((h) => h?.enabled), [hours]);
  const slotDuration = queue?.slot_duration ?? 30;
  const horizon = queue ? horizonDays(queue.calendar_horizon) : 30;

  /** Future slots of one calendar day, from the queue's working hours. */
  const slotsForDay = useCallback(
    (date: Date): Date[] => {
      const key = JS_DAY_TO_KEY[date.getDay()];
      const configured = hours[key];
      const win = hasConfiguredHours
        ? configured?.enabled && configured.start && configured.end
          ? { start: configured.start, end: configured.end }
          : null
        : DEFAULT_WINDOW;
      if (!win) return [];
      const [sh, sm] = win.start.split(':').map(Number);
      const [eh, em] = win.end.split(':').map(Number);
      const start = new Date(date);
      start.setHours(sh, sm, 0, 0);
      const end = new Date(date);
      end.setHours(eh, em, 0, 0);
      const now = new Date();
      const out: Date[] = [];
      const cursor = new Date(start);
      while (cursor.getTime() < end.getTime()) {
        if (cursor > now) out.push(new Date(cursor));
        cursor.setMinutes(cursor.getMinutes() + slotDuration);
      }
      return out;
    },
    [hours, hasConfiguredHours, slotDuration],
  );

  // Calendar geometry: weeks (rows) of Monday-first weekdays (columns).
  const today = useMemo(() => startOfDay(new Date()), []);
  const weekStart = useMemo(() => {
    const mondayOffset = (today.getDay() + 6) % 7;
    return new Date(today.getFullYear(), today.getMonth(), today.getDate() - mondayOffset);
  }, [today]);
  const horizonEnd = useMemo(
    () => new Date(today.getFullYear(), today.getMonth(), today.getDate() + horizon - 1),
    [today, horizon],
  );
  const weeks = useMemo(() => {
    const span = Math.round((horizonEnd.getTime() - weekStart.getTime()) / 86400000);
    return Math.ceil(span / 7) + 1;
  }, [weekStart, horizonEnd]);

  const dayDate = useCallback(
    (col: number, row: number) =>
      new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + row * 7 + col),
    [weekStart],
  );

  // Every open day in the horizon, with its future slots — computed once so the
  // grid, watermarks and occupancy all read the same map.
  const daySlotsMap = useMemo(() => {
    const map = new Map<string, Date[]>();
    for (let row = 0; row < weeks; row++) {
      for (let col = 0; col < 7; col++) {
        const date = dayDate(col, row);
        if (date < today || date > horizonEnd) continue;
        const slots = slotsForDay(date);
        if (slots.length > 0) map.set(dateKey(date), slots);
      }
    }
    return map;
  }, [weeks, dayDate, today, horizonEnd, slotsForDay]);

  const dayStarts = useMemo(
    () => [...daySlotsMap.values()].map((slots) => startOfDay(slots[0])),
    [daySlotsMap],
  );

  const daySlotAt = useCallback(
    (col: number, row: number) => {
      const date = dayDate(col, row);
      if (date < today || date > horizonEnd) return null;
      if (!daySlotsMap.has(dateKey(date))) return null;
      const start = startOfDay(date);
      return { start, end: new Date(start.getTime() + 86400000 - 1) };
    },
    [dayDate, today, horizonEnd, daySlotsMap],
  );

  const dayCellLabel = useCallback(
    (col: number, row: number) =>
      daySlotAt(col, row) ? String(dayDate(col, row).getDate()) : null,
    [daySlotAt, dayDate],
  );

  const dayLocked = useCallback(
    (date: Date): boolean => {
      const slots = daySlotsMap.get(dateKey(date));
      if (!slots || slots.length === 0) return true;
      const taken = dayTaken[startOfDay(date).toISOString()] ?? 0;
      return taken >= slots.length * capacity;
    },
    [daySlotsMap, dayTaken, capacity],
  );

  const dayTakenSet = useMemo(() => {
    const set = new Set<string>();
    for (const date of dayStarts) {
      if (dayLocked(date)) set.add(startOfDay(date).toISOString());
    }
    return set;
  }, [dayStarts, dayLocked]);

  // The first open day, as a grid position (derived from the chronologically
  // sorted day list, so it needs no extra scan).
  const firstDayPos = (() => {
    const first = dayStarts[0];
    if (!first) return null;
    const diff = Math.round((first.getTime() - weekStart.getTime()) / 86400000);
    return { col: ((diff % 7) + 7) % 7, row: Math.floor(diff / 7) };
  })();

  const dayValue = useMemo(
    () => daySelection ?? (firstDayPos ? { start: firstDayPos, end: firstDayPos } : null),
    [daySelection, firstDayPos],
  );

  const selectedDays = useMemo(() => {
    if (!dayValue) return [] as Date[];
    const cmp = (a: { col: number; row: number }, b: { col: number; row: number }) =>
      a.row - b.row || a.col - b.col;
    const out: Date[] = [];
    for (let row = 0; row < weeks; row++) {
      for (let col = 0; col < 7; col++) {
        const pos = { col, row };
        if (cmp(dayValue.start, pos) <= 0 && cmp(pos, dayValue.end) <= 0) {
          const cell = daySlotAt(col, row);
          if (cell) out.push(cell.start);
        }
      }
    }
    return out;
  }, [dayValue, weeks, daySlotAt]);

  const freeDays = useMemo(
    () => selectedDays.filter((d) => !dayLocked(d)),
    [selectedDays, dayLocked],
  );

  const dayColumns = useMemo(() => WEEKDAYS.map((key) => ({ key, label: t(`days.${key}`) })), [t]);
  const dayRows = useMemo(() => Array.from({ length: weeks }, () => ''), [weeks]);

  // One watermark per month, spanning from its first to its last rendered row
  // (the picker centres the label across the whole grid width).
  const dayWatermarks = useMemo(() => {
    const map = new Map<string, { key: string; label: string; fromRow: number; toRow: number }>();
    for (let row = 0; row < weeks; row++) {
      for (let col = 0; col < 7; col++) {
        if (!daySlotAt(col, row)) continue;
        const date = dayDate(col, row);
        const key = `${date.getFullYear()}-${date.getMonth()}`;
        const existing = map.get(key);
        if (existing) {
          existing.toRow = row;
        } else {
          map.set(key, {
            key,
            label: date.toLocaleDateString(i18n.language, { month: 'long' }),
            fromRow: row,
            toRow: row,
          });
        }
      }
    }
    return [...map.values()];
  }, [weeks, daySlotAt, dayDate, i18n.language]);

  // Time grid for the chosen day.
  const timeSlots = useMemo(
    () => (selectedDate ? slotsForDay(selectedDate) : []),
    [selectedDate, slotsForDay],
  );
  const timeRows = useMemo(
    // 24h labels: short enough for the picker's row gutter (the CTA still uses
    // the locale format).
    () =>
      timeSlots.map((s) =>
        s.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }),
      ),
    [timeSlots],
  );
  const timeColumns = useMemo(
    () =>
      selectedDate
        ? [
            {
              key: selectedDate.toISOString(),
              label: `${t(`days.${JS_DAY_TO_KEY[selectedDate.getDay()]}`)} ${selectedDate.getDate()}/${selectedDate.getMonth() + 1}`,
            },
          ]
        : [],
    [selectedDate, t],
  );

  const timeValue = useMemo(
    () =>
      timeSelection ??
      (timeSlots.length ? { start: { col: 0, row: 0 }, end: { col: 0, row: 0 } } : null),
    [timeSelection, timeSlots.length],
  );

  const selectedSlots = useMemo(() => {
    if (!timeValue) return [] as Date[];
    const out: Date[] = [];
    for (let r = timeValue.start.row; r <= timeValue.end.row; r++) {
      if (timeSlots[r]) out.push(timeSlots[r]);
    }
    return out;
  }, [timeValue, timeSlots]);

  const freeSlots = useMemo(
    () => selectedSlots.filter((s) => !slotTaken.has(s.toISOString())),
    [selectedSlots, slotTaken],
  );

  const availabilityKey = `${selectedLeaf?.id ?? ''}|${selectedDate?.toISOString() ?? ''}`;
  const availabilityLoading = availabilityLoaded !== availabilityKey;

  // Range-level watcher counts ("N watching this range"), day step and time step.
  const dayRange = useMemo<WatcherRange | null>(() => {
    if (selectedDays.length === 0) return null;
    const last = selectedDays[selectedDays.length - 1];
    return { start: selectedDays[0], end: new Date(last.getTime() + 86400000 - 1) };
  }, [selectedDays]);
  const timeRange = useMemo<WatcherRange | null>(() => {
    if (selectedSlots.length === 0) return null;
    const last = selectedSlots[selectedSlots.length - 1];
    return { start: selectedSlots[0], end: new Date(last.getTime() + slotDuration * 60000) };
  }, [selectedSlots, slotDuration]);
  const dayWatchers = useRangeWatchers(
    queue?.id,
    selectedLeaf?.id ?? null,
    step === 2 ? dayRange : null,
    freedUnlocked,
  );
  const slotWatchers = useRangeWatchers(
    queue?.id,
    selectedLeaf?.id ?? null,
    step === 3 ? timeRange : null,
    freedUnlocked,
  );

  const refreshAvailability = useCallback(async () => {
    if (!queue) return;
    // Availability is per service: capacity = the selected leaf's operators.
    const assignmentId = selectedLeaf?.id ?? null;
    if (assignmentId) {
      setCapacity(Math.max(selectedLeaf?.operator_count ?? 0, 0));
    } else {
      try {
        const { data: crew } = await supabase.rpc('get_queue_operator_count', {
          p_queue_id: queue.id,
        });
        setCapacity(Math.max(crew ?? 1, 1));
      } catch {
        setCapacity(1);
      }
    }
    if (dayStarts.length > 0) {
      try {
        const rows = await getDayOccupancy(queue.id, assignmentId, dayStarts);
        const map: Record<string, number> = {};
        for (const r of rows) map[r.day] = r.taken;
        setDayTaken(map);
      } catch {
        // availability is best-effort
      }
    }
    if (selectedDate) {
      try {
        const occ = await getSlotOccupancy(queue.id, assignmentId, slotsForDay(selectedDate));
        setSlotTaken(new Set(occ.filter((o) => o.taken >= o.capacity).map((o) => o.slotStart)));
      } catch {
        // availability is best-effort
      }
    }
    setAvailabilityLoaded(availabilityKey);
  }, [queue, dayStarts, selectedDate, slotsForDay, selectedLeaf, availabilityKey]);

  const refreshSchedule = useCallback(async () => {
    // The snapshot only feeds the time step; don't fetch it while browsing
    // services/dates (a WS signal fires for the queue regardless of step).
    if (step !== 3 || !queue || !selectedDate) return;
    const key = `${selectedLeaf?.id ?? ''}|${selectedDate.toISOString()}`;
    const dayEnd = new Date(startOfDay(selectedDate).getTime() + 86400000);
    try {
      const bookings = await getDaySchedule(queue.id, selectedLeaf?.id ?? null, dayEnd);
      setSchedule({ key, bookings });
    } catch {
      // No snapshot means no prediction; never show a made-up one.
      setSchedule({ key, bookings: null });
    }
  }, [step, queue, selectedDate, selectedLeaf]);

  useQueueRealtimeSignal(queue?.id ?? '', () => {
    void refreshAvailability();
    void refreshSchedule();
  });

  useEffect(() => {
    // Async external sync (occupancy); setState happens after the awaits.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refreshAvailability();
  }, [refreshAvailability]);

  useEffect(() => {
    if (step !== 3) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refreshSchedule();
  }, [step, refreshSchedule]);

  useEffect(() => {
    if (step !== 3) return;
    // Re-anchor on entry (the mount-time value can be minutes old by now).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNowTick(Date.now());
    const timer = setInterval(() => setNowTick(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, [step]);

  // The day's schedule is only meaningful for the selection it was fetched for.
  const scheduleKey = `${selectedLeaf?.id ?? ''}|${selectedDate?.toISOString() ?? ''}`;
  const scheduleBookings = schedule?.key === scheduleKey ? schedule.bookings : null;

  // Predicted slip per slot of the selected day (null = no data to predict).
  const delayBySlot = useMemo(() => {
    if (!scheduleBookings || timeSlots.length === 0) return null;
    const delays = forecastSlotDelays({
      nowMs: nowTick,
      slotDurationMs: slotDuration * 60000,
      capacity,
      slotsMs: timeSlots.map((s) => s.getTime()),
      bookings: scheduleBookings.map((b) => ({
        slotStartMs: new Date(b.slotStart).getTime(),
        status: b.status,
        position: b.position,
        serviceStartMs: b.serviceStartTime ? new Date(b.serviceStartTime).getTime() : null,
      })),
    });
    return delays.length > 0 ? new Map(delays.map((d) => [d.slotStartMs, d.delayMs])) : null;
  }, [scheduleBookings, timeSlots, nowTick, slotDuration, capacity]);

  const selectedDelayMs = useMemo(() => {
    const first = selectedSlots[0];
    if (!first || !delayBySlot) return null;
    return delayBySlot.get(first.getTime()) ?? null;
  }, [selectedSlots, delayBySlot]);

  function delayColor(ms: number): string {
    const level = delayLevel(ms);
    return level === 'major' ? theme.danger : level === 'minor' ? theme.warning : theme.success;
  }

  function handleSelectNode(a: Assignment) {
    if (hasChildren(a)) {
      setPath((p) => [...p, a]);
      setSelectedLeaf(null);
    } else {
      setSelectedLeaf(a);
      setStep(2);
    }
  }

  function handleBreadcrumb(index: number) {
    setPath((p) => p.slice(0, index));
    setSelectedLeaf(null);
  }

  // Customers only see services that have an operator (directly, or somewhere in
  // their subtree); unstaffed services are hidden.
  const visibleAssignments = useMemo(() => {
    const byId = new Map(assignments.map((a) => [a.id, a]));
    const memo = new Map<string, boolean>();
    const staffed = (id: string): boolean => {
      const cached = memo.get(id);
      if (cached !== undefined) return cached;
      const self = (byId.get(id)?.operator_count ?? 0) > 0;
      const child = assignments.some((c) => c.parent_id === id && staffed(c.id));
      const res = self || child;
      memo.set(id, res);
      return res;
    };
    return assignments.filter((a) => staffed(a.id));
  }, [assignments]);

  const currentParent = path.length > 0 ? path[path.length - 1] : null;
  const levelItems = useMemo(
    () =>
      visibleAssignments
        .filter((a) => (currentParent ? a.parent_id === currentParent.id : !a.parent_id))
        .sort((a, b) => a.sort_order - b.sort_order),
    [visibleAssignments, currentParent],
  );
  const hasChildren = useCallback(
    (a: Assignment) => visibleAssignments.some((c) => c.parent_id === a.id),
    [visibleAssignments],
  );

  function chooseDay(date: Date) {
    setSelectedDate(date);
    setTimeSelection(null);
    setAlertSaved(false);
    setStep(3);
  }

  async function handleConfirm(slot: Date) {
    if (!user || !queue) return;
    if (assignments.length > 0 && !selectedLeaf) return;
    setError(null);
    setAlertSaved(false);
    // A Pro booking for a client may hold several tickets at once; the backend
    // enforces one active ticket per (account, client). Only self-bookings keep
    // the client-side "you already have a ticket" pre-check.
    if (!selectedClientId) {
      const hasActive = await checkActiveTicket(queue.id, user.id);
      if (hasActive) {
        setError(t('book.errActiveTicket'));
        return;
      }
    }
    setSubmitting(true);
    const slotEnd = new Date(slot.getTime() + slotDuration * 60000);
    try {
      const ticket = await bookTicket({
        queueId: queue.id,
        userId: user.id,
        assignmentId: selectedLeaf?.id ?? null,
        slotStart: slot,
        slotEnd,
        clientId: selectedClientId,
      });
      setSubmitting(false);
      if (ticket) {
        router.replace(`${lhref('/queues/')}${queue.id}` as any);
      } else {
        setError(t('book.errBookingFailed'));
      }
    } catch (e) {
      setSubmitting(false);
      if (e instanceof ApiError && e.code === 'active_ticket' && selectedClientId) {
        setError(t('book.errClientActiveTicket'));
      } else {
        const reserved = e instanceof ApiError && /reserved/i.test(e.message);
        setError(reserved ? t('book.errSlotReserved') : t('book.errBookingFailed'));
      }
    }
  }

  async function handleSaveAlert(start: Date, end: Date) {
    if (!queue) return;
    setError(null);
    setAlertSaved(false);
    try {
      await saveSlotWatch(queue.id, {
        assignmentId: selectedLeaf?.id ?? null,
        start,
        end,
        autoApply: false,
        reAlert: false,
      });
      setAlertSaved(true);
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) {
        setError(t('freedSlots.subscriptionRequired'));
      } else {
        setError(t('freedSlots.errSave'));
      }
    }
  }

  // The primary action adapts to what the selected range contains.
  const dayCta =
    freeDays.length > 0
      ? {
          label: t('book.selectThisDay', {
            day: `${t(`days.${JS_DAY_TO_KEY[freeDays[0].getDay()]}`)} ${freeDays[0].getDate()} ${freeDays[0].toLocaleDateString(i18n.language, { month: 'long' })}`,
          }),
          premium: false,
          run: () => chooseDay(freeDays[0]),
        }
      : freedUnlocked && selectedDays.length > 0
        ? {
            label: t('freedSlots.save'),
            premium: true,
            run: () =>
              void handleSaveAlert(
                startOfDay(selectedDays[0]),
                new Date(
                  startOfDay(selectedDays[selectedDays.length - 1]).getTime() + 86400000 - 1,
                ),
              ),
          }
        : null;

  const timeCta =
    freeSlots.length > 0
      ? {
          label: t('book.bookFirstFree', {
            time: freeSlots[0].toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          }),
          premium: false,
          run: () => void handleConfirm(freeSlots[0]),
        }
      : freedUnlocked && selectedSlots.length > 0
        ? {
            label: t('freedSlots.save'),
            premium: true,
            run: () =>
              void handleSaveAlert(
                selectedSlots[0],
                new Date(selectedSlots[selectedSlots.length - 1].getTime() + slotDuration * 60000),
              ),
          }
        : null;

  if (attendanceId === id)
    return <AttendanceQueueRedirect queueId={id} locale={locale ?? i18n.language} />;

  if (loading) {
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
        <ThemedView style={styles.center}>
          <ThemedText>{t('common.notFound')}</ThemedText>
        </ThemedView>
      </SafeAreaView>
    );
  }

  const publicAnswers = queuePageAnswers(queue, locale ?? i18n.language, t);
  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: t('book.title'), headerBackTitle: t('common.back') }} />
      <ThemedView style={styles.stepRow}>
        {[1, 2, 3].map((s) => (
          <ThemedView
            key={s}
            style={[
              styles.stepDot,
              { borderColor: theme.border },
              step >= s && { backgroundColor: theme.backgroundSelected },
            ]}
          >
            <ThemedText type="smallBold">{s}</ThemedText>
          </ThemedView>
        ))}
      </ThemedView>

      <ScrollView contentContainerStyle={styles.scroll}>
        <ThemedView style={[styles.summaryCard, { borderColor: theme.border }]}>
          <ThemedText accessibilityRole="header" type="subtitle">
            {queue.name}
          </ThemedText>
          <QueueContent description={queue.description} workingHours={queue.working_hours} />
        </ThemedView>
        {step === 1 && (
          <ThemedView style={[styles.stepBody, { borderColor: theme.border }]}>
            <ThemedText type="subtitle">{t('book.selectService')}</ThemedText>
            {path.length > 0 && (
              <ThemedView style={styles.breadcrumb}>
                <Pressable onPress={() => handleBreadcrumb(0)}>
                  <ThemedText type="link">{t('book.allServices')}</ThemedText>
                </Pressable>
                {path.map((p, i) => (
                  <Pressable key={p.id} onPress={() => handleBreadcrumb(i + 1)}>
                    <ThemedText type="link"> › {p.name}</ThemedText>
                  </Pressable>
                ))}
              </ThemedView>
            )}
            {levelItems.length === 0 && (
              <ThemedText type="small">{t('book.noServices')}</ThemedText>
            )}
            {levelItems.map((a) => {
              const isLeaf = !hasChildren(a);
              const selected = selectedLeaf?.id === a.id;
              return (
                <Pressable
                  key={a.id}
                  style={[
                    styles.optionRow,
                    { borderColor: theme.border },
                    selected && { backgroundColor: theme.backgroundSelected },
                  ]}
                  onPress={() => handleSelectNode(a)}
                >
                  <ThemedText>{a.name}</ThemedText>
                  <ThemedText type="small">{isLeaf ? (selected ? '●' : '○') : '›'}</ThemedText>
                </Pressable>
              );
            })}
            {assignments.length === 0 && (
              <ThemedText type="small">{t('book.noServicesGeneral')}</ThemedText>
            )}
          </ThemedView>
        )}

        {step === 2 && (
          <ThemedView style={[styles.stepBody, { borderColor: theme.border }]}>
            <ThemedText type="subtitle">{t('book.selectDate')}</ThemedText>
            {dayStarts.length === 0 ? (
              <ThemedText type="small">{t('book.noDates')}</ThemedText>
            ) : (
              <SlotRangePicker
                columns={dayColumns}
                rows={dayRows}
                order="row"
                slotAt={daySlotAt}
                cellLabel={dayCellLabel}
                watermarks={dayWatermarks}
                taken={dayTakenSet}
                loading={availabilityLoading}
                value={dayValue}
                onChange={setDaySelection}
                singleCell={!freedUnlocked}
              />
            )}
            {selectedDays.length > 0 && (
              <ThemedText type="small" themeColor="textSecondary">
                {t('book.daysSelected', {
                  free: freeDays.length,
                  total: selectedDays.length,
                })}
              </ThemedText>
            )}
            {dayWatchers !== null && dayWatchers > 0 && (
              <ThemedText type="small" themeColor="textSecondary">
                {t('freedSlots.density', { count: dayWatchers })}
              </ThemedText>
            )}
          </ThemedView>
        )}

        {step === 3 && (
          <ThemedView style={[styles.stepBody, { borderColor: theme.border }]}>
            {proUnlocked && clients.length > 0 && (
              <ThemedView style={styles.clientPicker}>
                <ThemedText type="small" themeColor="textSecondary">
                  {t('book.bookingFor')}
                </ThemedText>
                <ThemedView style={styles.clientChips}>
                  <Pressable
                    style={[
                      styles.clientChip,
                      { borderColor: theme.border },
                      selectedClientId === null && { backgroundColor: theme.backgroundSelected },
                    ]}
                    onPress={() => setSelectedClientId(null)}
                  >
                    <ThemedText type="small">{t('book.forMe')}</ThemedText>
                  </Pressable>
                  {clients.map((c) => (
                    <Pressable
                      key={c.id}
                      style={[
                        styles.clientChip,
                        { borderColor: theme.border },
                        selectedClientId === c.id && { backgroundColor: theme.backgroundSelected },
                      ]}
                      onPress={() => setSelectedClientId(c.id)}
                    >
                      <ThemedText type="small">{c.name}</ThemedText>
                    </Pressable>
                  ))}
                </ThemedView>
              </ThemedView>
            )}
            {selectedDate && (
              <ThemedView style={[styles.summaryCard, { borderColor: theme.border }]}>
                <ThemedText style={{ fontSize: 15, fontWeight: '600' }}>
                  {queue.name}
                  {selectedLeaf ? ` — ${selectedLeaf.name}` : ''}
                </ThemedText>
                <ThemedText type="small">{selectedDate.toLocaleDateString()}</ThemedText>
                {selectedClientId && (
                  <ThemedText type="smallBold">
                    {t('book.bookingForName', {
                      name: clients.find((c) => c.id === selectedClientId)?.name ?? '',
                    })}
                  </ThemedText>
                )}
                {queue.is_paid && queue.ticket_price && (
                  <ThemedText type="smallBold" style={{ marginTop: Spacing.one }}>
                    {t('book.payAtVenue', {
                      amount: Number(queue.ticket_price).toFixed(2),
                      currency: queue.currency,
                    })}
                  </ThemedText>
                )}
              </ThemedView>
            )}

            <ThemedText type="subtitle">{t('book.selectTime')}</ThemedText>
            {timeSlots.length === 0 ? (
              <ThemedText type="small">{t('book.noSlots')}</ThemedText>
            ) : (
              <SlotRangePicker
                columns={timeColumns}
                rows={timeRows}
                slotAt={(_col, row) =>
                  timeSlots[row]
                    ? {
                        start: timeSlots[row],
                        end: new Date(timeSlots[row].getTime() + slotDuration * 60000),
                      }
                    : null
                }
                taken={slotTaken}
                loading={availabilityLoading}
                value={timeValue}
                onChange={setTimeSelection}
                singleCell={!freedUnlocked}
                cellDot={
                  delayBySlot
                    ? (_col, row) => {
                        const slot = timeSlots[row];
                        const delay = slot ? delayBySlot.get(slot.getTime()) : undefined;
                        return delay == null ? null : delayColor(delay);
                      }
                    : undefined
                }
              />
            )}
            {selectedDelayMs != null && (
              <ThemedText type="small" style={{ color: delayColor(selectedDelayMs) }}>
                {delayLevel(selectedDelayMs) === 'on_time'
                  ? t('delay.onSchedule')
                  : t('delay.expected', {
                      minutes: Math.max(Math.round(selectedDelayMs / 60000), 1),
                    })}
              </ThemedText>
            )}
            {selectedSlots.length > 0 && (
              <ThemedText type="small" themeColor="textSecondary">
                {freeSlots.length > 0
                  ? t('book.slotsSelected', { count: selectedSlots.length })
                  : t('book.allLockedHint')}
              </ThemedText>
            )}
            {slotWatchers !== null && slotWatchers > 0 && (
              <ThemedText type="small" themeColor="textSecondary">
                {t('freedSlots.density', { count: slotWatchers })}
              </ThemedText>
            )}
          </ThemedView>
        )}
        {publicAnswers.length > 0 && <DiscoveryQuestionCard answers={publicAnswers} />}
      </ScrollView>

      {alertSaved && (
        <ThemedView style={[styles.infoBanner, { backgroundColor: theme.backgroundSelected }]}>
          <ThemedText type="small" style={{ textAlign: 'center' }}>
            {t('freedSlots.alertSaved')}
          </ThemedText>
        </ThemedView>
      )}
      {error && (
        <ThemedView style={[styles.errorBanner, { backgroundColor: '#f8d7da' }]}>
          <ThemedText style={{ color: 'red', textAlign: 'center', fontWeight: '600' }}>
            {error}
          </ThemedText>
        </ThemedView>
      )}
      <ThemedView style={styles.footer}>
        {step > 1 && (
          <Button
            title={t('common.back')}
            variant="secondary"
            onPress={() => setStep((s) => (s === 3 ? 2 : 1))}
          />
        )}
        {step === 2 &&
          dayCta &&
          (dayCta.premium ? (
            <PremiumButton
              title={dayCta.label}
              fullWidth
              locked={!freedUnlocked}
              disabled={submitting}
              onPress={dayCta.run}
              style={{ flex: 1 }}
            />
          ) : (
            <Button title={dayCta.label} fullWidth disabled={submitting} onPress={dayCta.run} />
          ))}
        {step === 2 && freedUnlocked && selectedLeaf && (
          <PremiumButton
            title={t('freedSlots.cta')}
            disabled={submitting || availabilityLoading || selectedDays.length < 2}
            onPress={() =>
              router.push(
                `${lhref('/queues/')}${queue.id}/watch?assignment=${selectedLeaf.id}` as any,
              )
            }
          />
        )}
        {step === 3 &&
          timeCta &&
          (timeCta.premium ? (
            <PremiumButton
              title={timeCta.label}
              fullWidth
              locked={!freedUnlocked}
              loading={submitting}
              onPress={timeCta.run}
              style={{ flex: 1 }}
            />
          ) : (
            <Button
              title={submitting ? t('common.loading') : timeCta.label}
              fullWidth
              disabled={submitting}
              onPress={timeCta.run}
            />
          ))}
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
  stepRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
  },
  stepDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: { padding: Spacing.four, gap: Spacing.three, ...contentColumn() },
  stepBody: {
    gap: Spacing.two,
    padding: Spacing.three,
    borderWidth: 1,
    borderRadius: Spacing.three,
  },
  breadcrumb: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  optionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 8,
    padding: Spacing.three,
  },
  errorBanner: { padding: Spacing.three, borderRadius: 8, marginHorizontal: Spacing.four },
  infoBanner: { padding: Spacing.three, borderRadius: 8, marginHorizontal: Spacing.four },
  summaryCard: {
    borderWidth: 1,
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.one,
    marginTop: Spacing.two,
  },
  clientPicker: { gap: Spacing.one, marginBottom: Spacing.one },
  clientChips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.one },
  clientChip: {
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: Spacing.one,
    paddingHorizontal: Spacing.three,
  },
  footer: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, padding: Spacing.four },
});
