import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Check } from 'lucide-react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { ThemedInput } from '@/components/themed-input';
import { Button } from '@/components/button';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  deleteClient,
  getClient,
  updateClient,
  type Client,
  type ClientBooking,
} from '@/lib/api/clients';
import { setTicketClientPaid } from '@/lib/api/tickets';

/** J4 — a client's profile plus the bookings the pro made for them. */
export default function ClientDetailScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [client, setClient] = useState<Client | null>(null);
  const [tickets, setTickets] = useState<ClientBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    getClient(id)
      .then(({ client: c, tickets: tk }) => {
        setClient(c);
        setTickets(tk);
        setName(c.name);
        setPhone(c.phone ?? '');
        setEmail(c.email ?? '');
        setNote(c.note ?? '');
      })
      .catch((e) => setError(e instanceof Error ? e.message : t('common.error')))
      .finally(() => setLoading(false));
  }, [id, t]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function handleSave() {
    if (!id || !name.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await updateClient(id, {
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
        note: note.trim(),
      });
      setClient(updated);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setSaving(false);
    }
  }

  async function togglePaid(ticket: ClientBooking) {
    const next = !ticket.client_paid;
    setTickets((prev) => prev.map((tk) => (tk.id === ticket.id ? { ...tk, client_paid: next } : tk)));
    try {
      await setTicketClientPaid(ticket.id, next);
    } catch {
      setTickets((prev) =>
        prev.map((tk) => (tk.id === ticket.id ? { ...tk, client_paid: ticket.client_paid } : tk)),
      );
      setError(t('clients.errPaid'));
    }
  }

  async function handleDelete() {
    if (!id) return;
    try {
      await deleteClient(id);
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('common.error'));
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

  if (!client) {
    return (
      <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
        <ThemedView style={styles.center}>
          <ThemedText>{t('common.notFound')}</ThemedText>
        </ThemedView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: client.name }} />
      <ScrollView contentContainerStyle={styles.scroll}>
        {error ? (
          <ThemedText type="small" style={{ color: theme.danger }}>
            {error}
          </ThemedText>
        ) : null}

        <ThemedInput label={t('clients.name')} value={name} onChangeText={setName} />
        <ThemedInput
          label={t('clients.phone')}
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
        />
        <ThemedInput
          label={t('clients.email')}
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
        />
        <ThemedInput label={t('clients.note')} value={note} onChangeText={setNote} />
        <Button title={t('common.save')} onPress={handleSave} disabled={saving} loading={saving} />

        <ThemedText type="subtitle" style={styles.sectionTitle}>
          {t('clients.bookings')}
        </ThemedText>
        {tickets.length === 0 ? (
          <ThemedText type="small" themeColor="textSecondary">
            {t('clients.noBookings')}
          </ThemedText>
        ) : (
          tickets.map((ticket) => (
            <ThemedView key={ticket.id} style={[styles.card, { borderColor: theme.border }]}>
              <ThemedText type="subtitle">{ticket.queue_name ?? t('queue.unknown')}</ThemedText>
              {ticket.slot_start ? (
                <ThemedText type="small">
                  {new Date(ticket.slot_start).toLocaleString([], {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </ThemedText>
              ) : null}
              <View style={styles.ticketRow}>
                <ThemedText type="small">
                  {t(`queue.ticketStatus.${ticket.status}`)}
                </ThemedText>
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: ticket.client_paid === true }}
                  onPress={() => togglePaid(ticket)}
                  style={styles.paidRow}
                >
                  <View
                    style={[
                      styles.checkBox,
                      ticket.client_paid
                        ? { borderColor: theme.primary, backgroundColor: theme.primary }
                        : { borderColor: theme.border },
                    ]}
                  >
                    {ticket.client_paid && <Check size={11} color={theme.textOnPrimary} />}
                  </View>
                  <ThemedText type="small">
                    {ticket.client_paid ? t('clients.paid') : t('clients.unpaid')}
                  </ThemedText>
                </Pressable>
              </View>
            </ThemedView>
          ))
        )}

        {confirmDelete ? (
          <View style={styles.deleteRow}>
            <ThemedText type="small">{t('clients.confirmDelete')}</ThemedText>
            <View style={styles.deleteActions}>
              <Button
                title={t('common.cancel')}
                variant="secondary"
                onPress={() => setConfirmDelete(false)}
              />
              <Button title={t('clients.delete')} onPress={handleDelete} />
            </View>
          </View>
        ) : (
          <Pressable onPress={() => setConfirmDelete(true)} style={styles.deleteRow}>
            <ThemedText type="small" themeColor="danger">
              {t('clients.delete')}
            </ThemedText>
          </Pressable>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.three },
  scroll: { padding: Spacing.four, gap: Spacing.two, width: '100%', maxWidth: 640, alignSelf: 'center' },
  sectionTitle: { marginTop: Spacing.three },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one, borderWidth: 1 },
  ticketRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  paidRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  checkBox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteRow: { marginTop: Spacing.four, alignItems: 'center', gap: Spacing.two },
  deleteActions: { flexDirection: 'row', gap: Spacing.two },
});
