import { supabase } from '@/lib/supabase';
import { getPaymentProvider } from '@/lib/payment';
import { calculateFeesStatic } from '@/lib/payment/fees';
import { bookTicket } from '@/lib/api/tickets';
import {
  clearPendingBooking,
  loadPendingBooking,
  savePendingBooking,
  type PendingBooking,
} from '@/lib/payment/pending-booking';
import type { Tables } from '@/types/database';

type Ticket = Tables<'tickets'>;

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

async function finalizePaidBooking(input: {
  queueId: string;
  userId: string;
  orgId: string;
  ticketPrice: number;
  currency: string;
  assignmentId?: string | null;
  slotStart?: Date | null;
  slotEnd?: Date | null;
  paymentId: string;
}): Promise<{ success: boolean; ticket?: Ticket | null; error?: string }> {
  const { queueId, userId, orgId, ticketPrice, currency, assignmentId, slotStart, slotEnd, paymentId } = input;

  // Calculate fees
  const { commissionRate, flatFee } = await getOrgRates(orgId);
  const { platformFee, orgPayout } = calculateFeesStatic(ticketPrice, commissionRate, flatFee);

  // Create ticket with payment info
  const ticket = await bookTicket({ queueId, userId, assignmentId, slotStart, slotEnd });
  if (!ticket) {
    return { success: false, error: 'Failed to create ticket. Contact support.' };
  }

  // Update ticket with payment details
  await supabase
    .from('tickets')
    .update({
      payment_status: 'paid',
      payment_id: paymentId,
      amount_paid: ticketPrice,
      platform_fee: platformFee,
      org_payout: orgPayout,
      currency,
    })
    .eq('id', ticket.id);

  return { success: true, ticket: { ...ticket, payment_status: 'paid', amount_paid: ticketPrice, platform_fee: platformFee, org_payout: orgPayout, currency } as Ticket };
}

/**
 * Pay for a ticket and book it (sync providers, e.g. mock).
 * For redirect providers (vPOS) this returns an error — use
 * startRedirectBooking instead.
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

  const provider = getPaymentProvider();
  if (provider.mode === 'redirect') {
    return { success: false, error: 'Active payment provider requires hosted-page redirect' };
  }

  // Process payment
  const payment = await provider.processPayment({ amount: ticketPrice, currency, queueId });
  if (!payment.success) {
    return { success: false, error: payment.error ?? 'Payment failed' };
  }

  const result = await finalizePaidBooking({
    queueId,
    userId,
    orgId,
    ticketPrice,
    currency,
    assignmentId,
    slotStart,
    slotEnd,
    paymentId: payment.paymentId,
  });
  if (!result.success) {
    // Refund if ticket creation fails
    await provider.refundPayment(payment.paymentId, ticketPrice).catch(() => {});
    return { success: false, error: 'Failed to create ticket. Payment refunded.' };
  }
  return result;
}

/**
 * Redirect providers (vPOS): register the order at the gateway, stash the
 * booking intent, and return the hosted payment page URL. The UI should then
 * send the user to `redirectUrl`; when the bank redirects back to
 * `payment/callback`, completeRedirectBooking finalizes the ticket.
 */
export async function startRedirectBooking(input: {
  queueId: string;
  userId: string;
  orgId: string;
  ticketPrice: number;
  currency: string;
  assignmentId?: string | null;
  slotStart?: Date | null;
  slotEnd?: Date | null;
  backUrl: string;
}): Promise<{ success: boolean; redirectUrl?: string; error?: string }> {
  const { queueId, userId, orgId, ticketPrice, currency, assignmentId, slotStart, slotEnd, backUrl } = input;

  const provider = getPaymentProvider();
  if (provider.mode !== 'redirect') {
    return { success: false, error: 'Active payment provider is not redirect-based' };
  }

  const pending: PendingBooking = {
    queueId,
    userId,
    orgId,
    ticketPrice,
    currency,
    assignmentId,
    slotStart: slotStart?.toISOString() ?? null,
    slotEnd: slotEnd?.toISOString() ?? null,
  };
  await savePendingBooking(pending);

  const init = await provider.initiatePayment({
    amount: ticketPrice,
    currency,
    description: `Arrivio booking`,
    backUrl,
    opaque: `${pending.queueId.slice(0, 16)}`,
  });

  if (!init.success || !init.redirectUrl) {
    await clearPendingBooking().catch(() => {});
    return { success: false, error: init.error ?? 'Failed to start payment' };
  }

  return { success: true, redirectUrl: init.redirectUrl };
}

/**
 * Called from the payment callback route after the bank redirects the user
 * back. Confirms the payment status, then books the ticket if captured.
 */
export async function completeRedirectBooking(paymentId: string): Promise<{
  success: boolean;
  ticket?: Ticket | null;
  error?: string;
}> {
  const pending = await loadPendingBooking();
  if (!pending) {
    return { success: false, error: 'Booking session not found. Please start a new booking.' };
  }

  const provider = getPaymentProvider();
  if (provider.mode !== 'redirect') {
    await clearPendingBooking().catch(() => {});
    return { success: false, error: 'Active payment provider is not redirect-based' };
  }

  const details = await provider.getPaymentDetails(paymentId).catch(() => null);
  if (!details) {
    await clearPendingBooking().catch(() => {});
    return { success: false, error: 'Could not confirm payment status. Contact support.' };
  }

  if (!details.paid) {
    await clearPendingBooking().catch(() => {});
    return { success: false, error: `Payment not completed (${details.state ?? 'unknown status'}).` };
  }

  const result = await finalizePaidBooking({
    queueId: pending.queueId,
    userId: pending.userId,
    orgId: pending.orgId,
    ticketPrice: pending.ticketPrice,
    currency: pending.currency,
    assignmentId: pending.assignmentId ?? null,
    slotStart: pending.slotStart ? new Date(pending.slotStart) : null,
    slotEnd: pending.slotEnd ? new Date(pending.slotEnd) : null,
    paymentId,
  });

  await clearPendingBooking().catch(() => {});
  return result;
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

export async function refundTicket(
  ticketId: string,
  paymentId: string,
  amount?: number,
): Promise<{ success: boolean; error?: string }> {
  const provider = getPaymentProvider();
  const refund = await provider.refundPayment(paymentId, amount);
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
