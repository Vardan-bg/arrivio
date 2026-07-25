import { supabase } from '@/lib/supabase';
import { processPayment, refundPayment } from '@/lib/payment';
import { calculateFeesStatic } from '@/lib/payment/fees';
import { bookTicket } from '@/lib/api/tickets';
import type { Tables } from '@/types/database';

type Ticket = Tables<'tickets'>;

/**
 * Pay for a ticket and book it.
 * Uses mock payment now; swap processPayment import for real API later.
 */
export async function payAndBook(input: {
  queueId: string;
  userId: string;
  orgId: string;
  ticketPrice: number;
  currency: string;
  assignmentId?: string | null;
  slotStart?: Date | null;
  slotEnd?: Date | null;
}): Promise<{ success: boolean; ticket?: Ticket | null; error?: string }> {
  const { queueId, userId, orgId, ticketPrice, currency, assignmentId, slotStart, slotEnd } = input;

  // Calculate fees
  const { commissionRate, flatFee } = await getOrgRates(orgId);
  const { platformFee, orgPayout } = calculateFeesStatic(ticketPrice, commissionRate, flatFee);

  // Process payment
  const payment = await processPayment(ticketPrice, currency, queueId);
  if (!payment.success) {
    return { success: false, error: payment.error ?? 'Payment failed' };
  }

  // Create ticket with payment info
  const ticket = await bookTicket({ queueId, userId, assignmentId, slotStart, slotEnd });
  if (!ticket) {
    // Refund if ticket creation fails
    await refundPayment(payment.paymentId).catch(() => {});
    return { success: false, error: 'Failed to create ticket. Payment refunded.' };
  }

  // Update ticket with payment details
  await supabase
    .from('tickets')
    .update({
      payment_status: 'paid',
      payment_id: payment.paymentId,
      amount_paid: ticketPrice,
      platform_fee: platformFee,
      org_payout: orgPayout,
      currency,
    })
    .eq('id', ticket.id);

  return { success: true, ticket: { ...ticket, payment_status: 'paid', amount_paid: ticketPrice, platform_fee: platformFee, org_payout: orgPayout, currency } as Ticket };
}

async function getOrgRates(orgId: string): Promise<{ commissionRate: number; flatFee: number }> {
  const { data } = await supabase
    .from('organizations')
    .select('commission_rate, flat_fee')
    .eq('id', orgId)
    .single();
  return {
    commissionRate: data?.commission_rate ?? 0.03,
    flatFee: data?.flat_fee ?? 0.5,
  };
}

export async function getOrgPayoutHistory(orgId: string): Promise<Tables<'payouts'>[]> {
  const { data } = await supabase
    .from('payouts')
    .select('*')
    .eq('organization_id', orgId)
    .order('period_end', { ascending: false });
  return data ?? [];
}

export type OrgAnalytics = {
  totalRevenue: number;
  totalFees: number;
  netPayout: number;
  totalTickets: number;
  last7: { revenue: number; tickets: number };
  last30: { revenue: number; tickets: number };
};

export async function getOrgAnalytics(orgId: string): Promise<OrgAnalytics> {
  const { data: queues } = await supabase
    .from('queues')
    .select('id')
    .eq('organization_id', orgId);
  if (!queues || queues.length === 0) {
    return { totalRevenue: 0, totalFees: 0, netPayout: 0, totalTickets: 0, last7: { revenue: 0, tickets: 0 }, last30: { revenue: 0, tickets: 0 } };
  }
  const queueIds = queues.map((q) => q.id);
  const { data } = await supabase
    .from('tickets')
    .select('amount_paid, platform_fee, org_payout, created_at')
    .in('queue_id', queueIds)
    .eq('payment_status', 'paid');
  const tickets = data ?? [];
  const now = Date.now();
  const day7 = new Date(now - 7 * 86400000).toISOString();
  const day30 = new Date(now - 30 * 86400000).toISOString();
  const totalRevenue = tickets.reduce((s, t) => s + (t.amount_paid ?? 0), 0);
  const totalFees = tickets.reduce((s, t) => s + (t.platform_fee ?? 0), 0);
  const netPayout = tickets.reduce((s, t) => s + (t.org_payout ?? 0), 0);
  const last7 = tickets.filter((t) => t.created_at >= day7);
  const last30 = tickets.filter((t) => t.created_at >= day30);
  return {
    totalRevenue, totalFees, netPayout, totalTickets: tickets.length,
    last7: { revenue: last7.reduce((s, t) => s + (t.amount_paid ?? 0), 0), tickets: last7.length },
    last30: { revenue: last30.reduce((s, t) => s + (t.amount_paid ?? 0), 0), tickets: last30.length },
  };
}

export async function refundTicket(ticketId: string, paymentId: string): Promise<{ success: boolean; error?: string }> {
  const refund = await refundPayment(paymentId);
  if (!refund.success) {
    return { success: false, error: refund.error ?? 'Refund failed' };
  }
  await supabase
    .from('tickets')
    .update({ payment_status: 'refunded' })
    .eq('id', ticketId);
  return { success: true };
}

export async function getOrgPaidTickets(orgId: string): Promise<Ticket[]> {
  const { data: queues } = await supabase
    .from('queues')
    .select('id')
    .eq('organization_id', orgId);
  if (!queues || queues.length === 0) return [];
  const queueIds = queues.map((q) => q.id);
  const { data } = await supabase
    .from('tickets')
    .select('*, queue:queue_id(name)')
    .in('queue_id', queueIds)
    .eq('payment_status', 'paid')
    .order('created_at', { ascending: false });
  return data ?? [];
}
