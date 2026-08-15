import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/contexts/auth';
import { getQueueById } from '@/lib/api/queues';
import { getQueueAssignments, getOrgAssignments } from '@/lib/api/queue-assignments';
import { supabase } from '@/lib/supabase';
import { bookTicket, checkActiveTicket } from '@/lib/api/tickets';
import { payAndBook, startRedirectBooking } from '@/lib/api/payment';
import { isRedirectProvider } from '@/lib/payment';
import { getPaymentBackUrl, openPaymentUrl } from '@/lib/payment/redirect';
import type { Tables } from '@/types/database';

type QueueRow = Tables<'queues'>;
type Assignment = Tables<'queue_assignments'>;

type DayHours = { enabled?: boolean; start?: string; end?: string };
const JS_DAY_TO_KEY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

const DAYS_AHEAD = 14;

export default function BookQueueScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();

  const [queue, setQueue] = useState<QueueRow | null>(null);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [path, setPath] = useState<Assignment[]>([]);
  const [selectedLeaf, setSelectedLeaf] = useState<Assignment | null>(null);
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<Date | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fullSlots, setFullSlots] = useState<Set<number>>(new Set());

  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      setLoading(true);
      (async () => {
        const q = await getQueueById(id);
        setQueue(q as QueueRow | null);
        const orgId = (q as any)?.organization_id;
        const [queueAsgns, orgAsgns] = await Promise.all([
          getQueueAssignments(id),
          orgId ? getOrgAssignments(orgId) : Promise.resolve([]),
        ]);
        setAssignments([...orgAsgns, ...queueAsgns]);
        setLoading(false);
      })();
    }, [id])
  );

  const hours = useMemo(() => ((queue?.working_hours ?? {}) as Record<string, DayHours>), [queue]);
  const hasConfiguredHours = useMemo(() => Object.values(hours).some((h) => h?.enabled), [hours]);

  const currentParent = path.length > 0 ? path[path.length - 1] : null;
  const levelItems = useMemo(
    () =>
      assignments
        .filter((a) => (currentParent ? a.parent_id === currentParent.id : !a.parent_id))
        .sort((a, b) => a.sort_order - b.sort_order),
    [assignments, currentParent]
  );
  const hasChildren = useCallback(
    (a: Assignment) => assignments.some((c) => c.parent_id === a.id),
    [assignments]
  );

  const dateOptions = useMemo(() => {
    const out: Date[] = [];
    const today = new Date();
    for (let i = 0; i < DAYS_AHEAD; i++) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
      const key = JS_DAY_TO_KEY[d.getDay()];
      if (hasConfiguredHours ? hours[key]?.enabled : true) out.push(d);
    }
    return out;
  }, [hours, hasConfiguredHours]);

  const timeSlots = useMemo(() => {
    if (!selectedDate) return [];
    const key = JS_DAY_TO_KEY[selectedDate.getDay()];
    const configured = hours[key];
    const h = hasConfiguredHours
      ? configured
      : { enabled: true, start: '09:00', end: '17:00' };
    if (!h?.enabled || !h.start || !h.end) return [];
    const [sh, sm] = h.start.split(':').map(Number);
    const [eh, em] = h.end.split(':').map(Number);
    const start = new Date(selectedDate);
    start.setHours(sh, sm, 0, 0);
    const end = new Date(selectedDate);
    end.setHours(eh, em, 0, 0);
    const slotStep = queue?.slot_duration ?? 30;
    const now = new Date();
    const slots: Date[] = [];
    const cursor = new Date(start);
    while (cursor.getTime() < end.getTime()) {
      if (cursor > now) slots.push(new Date(cursor));
      cursor.setMinutes(cursor.getMinutes() + slotStep);
    }
    return slots;
  }, [selectedDate, hours, hasConfiguredHours, queue?.slot_duration]);

  // Pre-fetch slot capacity so full slots show as disabled from step 3 entry
  useEffect(() => {
    if (!selectedDate || !queue) return;
    let cancelled = false;
    (async () => {
      const { data: crew } = await supabase.rpc('get_queue_operator_count', { p_queue_id: queue.id });
      const maxCrew = Math.max(crew ?? 1, 1);

      const dayStart = new Date(selectedDate);
      dayStart.setHours(0, 0, 0, 0);
      const dayEnd = new Date(selectedDate);
      dayEnd.setHours(23, 59, 59, 999);

      const { data: tickets } = await supabase
        .from('tickets')
        .select('slot_start')
        .eq('queue_id', queue.id)
        .in('status', ['waiting', 'called', 'in_progress'])
        .gte('slot_start', dayStart.toISOString())
        .lt('slot_start', dayEnd.toISOString());

      const counts: Record<string, number> = {};
      for (const t of tickets ?? []) {
        if (t.slot_start) {
          const key = new Date(t.slot_start).toISOString();
          counts[key] = (counts[key] ?? 0) + 1;
        }
      }
      if (cancelled) return;
      const full = new Set<number>(
        Object.entries(counts)
          .filter(([, c]) => c >= maxCrew)
          .map(([s]) => new Date(s).getTime()),
      );
      setFullSlots(full);
    })();
    return () => { cancelled = true; };
  }, [selectedDate, queue]);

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

  async function handleConfirm() {
    if (!user || !queue || !selectedDate || !selectedSlot) return;
    if (assignments.length > 0 && !selectedLeaf) return;
    setError(null);
    const hasActive = await checkActiveTicket(queue.id, user.id);
    if (hasActive) {
      setError(t('book.errActiveTicket'));
      return;
    }
    setSubmitting(true);
    const slotStep = queue?.slot_duration ?? 30;
    const slotEnd = new Date(selectedSlot.getTime() + slotStep * 60000);

    // Check operator availability (queue-wide)
    if (queue.id) {
      const { data: crew } = await supabase.rpc('get_queue_operator_count', { p_queue_id: queue.id });
      const maxCrew = Math.max(crew ?? 1, 1);

      const { count: ticketCount } = await supabase
        .from('tickets')
        .select('id', { count: 'exact', head: true })
        .eq('queue_id', queue.id)
        .in('status', ['waiting', 'called', 'in_progress'])
        .eq('slot_start', selectedSlot.toISOString());
      if ((ticketCount ?? 0) >= maxCrew) {
        setError(t('book.errSlotFull'));
        setSubmitting(false);
        return;
      }
    }

    if (queue.is_paid && queue.ticket_price) {
      if (isRedirectProvider()) {
        const result = await startRedirectBooking({
          queueId: queue.id,
          userId: user.id,
          orgId: queue.organization_id,
          ticketPrice: queue.ticket_price,
          currency: queue.currency,
          assignmentId: selectedLeaf?.id ?? null,
          slotStart: selectedSlot,
          slotEnd,
          backUrl: getPaymentBackUrl(),
        });
        setSubmitting(false);
        if (result.success && result.redirectUrl) {
          openPaymentUrl(result.redirectUrl);
        } else {
          setError(result.error ?? t('book.errBookingFailed'));
        }
        return;
      }

      const result = await payAndBook({
        queueId: queue.id,
        userId: user.id,
        orgId: queue.organization_id,
        ticketPrice: queue.ticket_price,
        currency: queue.currency,
        assignmentId: selectedLeaf?.id ?? null,
        slotStart: selectedSlot,
        slotEnd,
      });
      setSubmitting(false);
      if (result.success && result.ticket) {
        router.replace(`/(app)/user/queues/${queue.id}` as any);
      } else {
        setError(result.error ?? t('book.errBookingFailed'));
      }
    } else {
      const ticket = await bookTicket({
        queueId: queue.id,
        userId: user.id,
        assignmentId: selectedLeaf?.id ?? null,
        slotStart: selectedSlot,
        slotEnd,
      });
      setSubmitting(false);
      if (ticket) {
        router.replace(`/(app)/user/queues/${queue.id}` as any);
      } else {
        setError(t('book.errBookingFailed'));
      }
    }
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <ThemedView style={styles.center}><ThemedText>{t('common.loading')}</ThemedText></ThemedView>
      </SafeAreaView>
    );
  }

  if (!queue) {
    return (
      <SafeAreaView style={styles.container}>
        <ThemedView style={styles.center}><ThemedText>{t('common.notFound')}</ThemedText></ThemedView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <Stack.Screen options={{ title: t('book.title'), headerBackTitle: t('common.back') }} />
      <ThemedView style={styles.stepRow}>
        {[1, 2, 3].map((s) => (
          <ThemedView
            key={s}
            style={[styles.stepDot, { borderColor: theme.border }, step >= s && { backgroundColor: theme.backgroundSelected }]}
          >
            <ThemedText type="smallBold">{s}</ThemedText>
          </ThemedView>
        ))}
      </ThemedView>

      <ScrollView contentContainerStyle={styles.scroll}>
        {step === 1 && (
          <ThemedView style={styles.stepBody}>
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
                  style={[styles.optionRow, { borderColor: theme.border }, selected && { backgroundColor: theme.backgroundSelected }]}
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
          <ThemedView style={styles.stepBody}>
            <ThemedText type="subtitle">{t('book.selectDate')}</ThemedText>
            {dateOptions.length === 0 && <ThemedText type="small">{t('book.noDates')}</ThemedText>}
            <ThemedView style={styles.chipGrid}>
              {dateOptions.map((d) => {
                const selected = selectedDate?.toDateString() === d.toDateString();
                return (
                  <Pressable
                    key={d.toISOString()}
                    style={[styles.chip, { borderColor: theme.border }, selected && { backgroundColor: theme.backgroundSelected }]}
                    onPress={() => { setSelectedDate(d); setSelectedSlot(null); }}
                  >
                    <ThemedText type="small">
                      {t(`days.${JS_DAY_TO_KEY[d.getDay()]}`)} {d.getDate()}/{d.getMonth() + 1}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </ThemedView>
          </ThemedView>
        )}

        {step === 3 && (
          <ThemedView style={styles.stepBody}>
            {selectedSlot && (
              <ThemedView style={[styles.summaryCard, { borderColor: theme.border }]}>
                <ThemedText style={{ fontSize: 15, fontWeight: '600' }}>
                  {queue.name}{selectedLeaf ? ` — ${selectedLeaf.name}` : ''}
                </ThemedText>
                <ThemedText type="small">
                  {selectedSlot.toLocaleDateString()} {selectedSlot.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </ThemedText>
                {queue.is_paid && queue.ticket_price && (
                  <ThemedText type="smallBold" style={{ marginTop: Spacing.one }}>
                    {queue.ticket_price.toFixed(2)} {queue.currency}
                  </ThemedText>
                )}
              </ThemedView>
            )}

            <ThemedText type="subtitle">{t('book.selectTime')}</ThemedText>
            {timeSlots.length === 0 && <ThemedText type="small">{t('book.noSlots')}</ThemedText>}
            <ThemedView style={styles.chipGrid}>
              {timeSlots.map((slot) => {
                const selected = selectedSlot?.getTime() === slot.getTime();
                const full = fullSlots.has(slot.getTime());
                return (
                  <Pressable
                    key={slot.toISOString()}
                    disabled={full}
                    style={[styles.chip, { borderColor: theme.border }, selected && { backgroundColor: theme.backgroundSelected }, full && { opacity: 0.35 }]}
                    onPress={() => setSelectedSlot(slot)}
                  >
                    <ThemedText type="small">
                      {slot.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </ThemedView>
          </ThemedView>
        )}
      </ScrollView>

      {error && (
        <ThemedView style={[styles.errorBanner, { backgroundColor: '#f8d7da' }]}>
          <ThemedText style={{ color: 'red', textAlign: 'center', fontWeight: '600' }}>{error}</ThemedText>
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
        {step === 1 && (
          <Button
            title={t('common.next')}
            fullWidth
            disabled={assignments.length > 0 && !selectedLeaf}
            onPress={() => setStep(2)}
          />
        )}
        {step === 2 && (
          <Button
            title={t('common.next')}
            fullWidth
            disabled={!selectedDate}
            onPress={() => setStep(3)}
          />
        )}
        {step === 3 && (
          <Button
            title={submitting ? t('common.loading') : (queue.is_paid ? t('book.payNow') : t('book.confirm'))}
            fullWidth
            disabled={!selectedSlot || submitting}
            onPress={handleConfirm}
          />
        )}
      </ThemedView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.three, padding: Spacing.four },
  stepRow: { flexDirection: 'row', justifyContent: 'center', gap: Spacing.two, paddingVertical: Spacing.two },
  stepDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: { padding: Spacing.four, gap: Spacing.three },
  stepBody: { gap: Spacing.two },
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
  chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: { borderWidth: 1, borderRadius: 16, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  summaryCard: { borderWidth: 1, borderRadius: Spacing.three, padding: Spacing.three, gap: Spacing.one, marginTop: Spacing.two },
  footer: { flexDirection: 'row', gap: Spacing.two, padding: Spacing.four },
});
