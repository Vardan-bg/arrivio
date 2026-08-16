import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase';
import { getPaymentProvider, isRedirectProvider } from '@/lib/payment';
import { apiFetch } from '@/lib/api-client';
import type { Tables } from '@/types/database';

type Ticket = Tables<'tickets'>;

/**
 * Pay for a ticket and book it (sync providers, e.g. mock).
 * The mock payment is processed on the backend (/api/payments/mock-pay),
 * which books the ticket and records payment columns atomically.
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
  const { queueId, assignmentId, slotStart, slotEnd } = input;

  const provider = getPaymentProvider();
  if (provider.mode === 'redirect') {
    return { success: false, error: 'Active payment provider requires hosted-page redirect' };
  }

  try {
    const res = await apiFetch<{ success: boolean; ticket: Ticket }>('/api/payments/mock-pay', {
      method: 'POST',
      body: {
        queueId,
        assignmentId: assignmentId ?? null,
        slotStart: slotStart?.toISOString() ?? null,
        slotEnd: slotEnd?.toISOString() ?? null,
      },
    });
    return { success: true, ticket: res.ticket };
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : 'Payment failed' };
  }
}

/**
 * Redirect providers (vPOS): the backend registers the order at Ameria
 * (price/currency are read server-side from the queue — never trusted from
 * the client), stores a payment intent, and returns the hosted pay page URL.
 * The bank redirects to the backend callback, which verifies the payment and
 * finalizes the ticket, then redirects back into the app.
 */
export async function startRedirectBooking(input: {
  queueId: string;
  assignmentId?: string | null;
  slotStart?: Date | null;
  slotEnd?: Date | null;
}): Promise<{ success: boolean; redirectUrl?: string; orderId?: number; error?: string }> {
  const { queueId, assignmentId, slotStart, slotEnd } = input;

  if (!isRedirectProvider()) {
    return { success: false, error: 'Active payment provider is not redirect-based' };
  }

  try {
    const res = await apiFetch<{ orderId: number; redirectUrl: string }>('/api/payments/initiate', {
      method: 'POST',
      body: {
        queueId,
        assignmentId: assignmentId ?? null,
        slotStart: slotStart?.toISOString() ?? null,
        slotEnd: slotEnd?.toISOString() ?? null,
        platform: Platform.OS === 'web' ? 'web' : 'native',
      },
    });
    return { success: true, redirectUrl: res.redirectUrl, orderId: res.orderId };
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : 'Failed to start payment' };
  }
}

/**
 * Called from the payment callback route after the backend redirected the
 * user back into the app. The backend has already verified the payment and
 * booked the ticket; this only reads the outcome.
 */
export async function completeRedirectBooking(orderId: string): Promise<{
  success: boolean;
  ticket?: Ticket | null;
  error?: string;
}> {
  if (!isRedirectProvider()) {
    return { success: false, error: 'Active payment provider is not redirect-based' };
  }

  try {
    const res = await apiFetch<{
      status: 'pending' | 'processing' | 'completed' | 'failed';
      ticketId: string | null;
      queueId: string;
      error: string | null;
    }>(`/api/payments/status/${orderId}`);

    if (res.status === 'completed' && res.ticketId) {
      return {
        success: true,
        ticket: { id: res.ticketId, queue_id: res.queueId } as Ticket,
      };
    }
    if (res.status === 'pending' || res.status === 'processing') {
      return { success: false, error: 'Payment is still being processed. Check back shortly.' };
    }
    return { success: false, error: res.error ?? 'Payment failed' };
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : 'Could not confirm payment status' };
  }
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
  // Refund + authorization (org/queue-owner only) happen on the backend for
  // all providers. paymentId/amount are accepted for call-site compatibility;
  // the backend re-reads them from the ticket row.
  void paymentId;
  void amount;
  try {
    await apiFetch('/api/payments/refund', { method: 'POST', body: { ticketId } });
    return { success: true };
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : 'Refund failed' };
  }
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
