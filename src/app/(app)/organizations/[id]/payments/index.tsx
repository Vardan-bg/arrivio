import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, FlatList, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/button';
import { Spacing } from '@/constants/theme';
import { AppColors } from '@/constants/colors';
import { useTheme } from '@/hooks/use-theme';
import { RequireRole } from '@/lib/guards';
import { getOrgPayoutHistory, getOrgPaidTickets, refundTicket } from '@/lib/api/payment';
import type { Tables } from '@/types/database';

type Payout = Tables<'payouts'>;
type Ticket = Tables<'tickets'> & { queue?: { name: string } };

export default function PaymentsScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [refundingId, setRefundingId] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      setLoading(true);
      Promise.all([
        getOrgPayoutHistory(id),
        getOrgPaidTickets(id),
      ]).then(([p, t]) => {
        setPayouts(p);
        setTickets(t);
        setLoading(false);
      });
    }, [id]),
  );

  async function handleRefund(ticket: Ticket) {
    Alert.alert(t('common.confirm'), t('org.refundConfirm'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('org.refund'),
        style: 'destructive',
        onPress: async () => {
          if (!ticket.payment_id) return;
          setRefundingId(ticket.id);
          const result = await refundTicket(ticket.id, ticket.payment_id, ticket.amount_paid ?? undefined);
          setRefundingId(null);
          if (result.success) {
            setTickets((prev) => prev.map((t) =>
              t.id === ticket.id ? { ...t, payment_status: 'refunded' } : t,
            ));
            Alert.alert(t('common.success'), t('org.refundSuccess'));
          } else {
            Alert.alert(t('common.error'), result.error ?? '');
          }
        },
      },
    ]);
  }

  function formatDate(iso: string): string {
    return new Date(iso).toLocaleDateString();
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <ThemedView style={styles.center}><ThemedText>{t('common.loading')}</ThemedText></ThemedView>
      </SafeAreaView>
    );
  }

  return (
    <RequireRole role="owner">
      <SafeAreaView style={styles.container}>
        <Stack.Screen options={{ title: t('org.payments') }} />
        <FlatList
          contentContainerStyle={styles.scroll}
          ListHeaderComponent={
            <>
              <ThemedText type="title">{t('org.payouts')}</ThemedText>
              {payouts.length === 0 ? (
                <ThemedText type="small" style={{ marginBottom: Spacing.three }}>{t('org.noPayouts')}</ThemedText>
              ) : (
                payouts.map((p) => (
                  <ThemedView key={p.id} style={[styles.card, { borderColor: theme.border }]}>
                    <ThemedView style={styles.cardRow}>
                      <ThemedText type="smallBold">
                        {t('org.payoutPeriod', { start: formatDate(p.period_start), end: formatDate(p.period_end) })}
                      </ThemedText>
                      <ThemedText type="small" style={{ color: p.status === 'paid' ? AppColors.primary : theme.textSecondary }}>
                        {t('org.payoutStatus', { status: p.status })}
                      </ThemedText>
                    </ThemedView>
                    <ThemedText type="small">
                      {t('org.payoutTotal', {
                        count: p.total_tickets,
                        revenue: Number(p.total_revenue).toFixed(2),
                        commission: Number(p.total_commission).toFixed(2),
                        payout: Number(p.net_payout).toFixed(2),
                      })}
                    </ThemedText>
                  </ThemedView>
                ))
              )}

              <ThemedText type="title" style={{ marginTop: Spacing.four }}>{t('org.recentPayments')}</ThemedText>
            </>
          }
          data={tickets}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <ThemedView style={[styles.ticketRow, { borderColor: theme.border }]}>
              <ThemedView style={{ flex: 1 }}>
                <ThemedText type="small">
                  {t('org.ticketPaid', {
                    amount: Number(item.amount_paid ?? 0).toFixed(2),
                    queue: item.queue?.name ?? '-',
                    date: formatDate(item.created_at),
                  })}
                </ThemedText>
              </ThemedView>
              {item.payment_status === 'paid' ? (
                <Button
                  title={refundingId === item.id ? t('org.refunding') : t('org.refund')}
                  variant="danger"
                  disabled={refundingId === item.id}
                  onPress={() => handleRefund(item)}
                />
              ) : (
                <ThemedText type="small">{t('org.ticketRefunded')}</ThemedText>
              )}
            </ThemedView>
          )}
          ListEmptyComponent={<ThemedText type="small">{t('org.noPaidTickets')}</ThemedText>}
        />
      </SafeAreaView>
    </RequireRole>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.three, padding: Spacing.four },
  scroll: { padding: Spacing.four, gap: Spacing.one },
  card: {
    padding: Spacing.two,
    borderRadius: Spacing.two,
    borderWidth: 1,
    marginBottom: Spacing.one,
    gap: Spacing.half,
  },
  cardRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  ticketRow: {
    padding: Spacing.one,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
});
