import { Platform } from 'react-native';

import { isRedirectProvider } from '@/lib/payment';
import { ApiError, apiFetch } from '@/lib/api-client';
import type { AccountSubscription } from '@/lib/api/account';
import type { SubscriptionPriceQuote } from '@/lib/subscription-pricing';
import type { Tables } from '@/types/database';

type Ticket = Tables<'tickets'>;

/**
 * Account-subscription checkout only.
 *
 * Ticket payments are intentionally not implemented: a paid queue is
 * informational (the customer pays the organizer at the venue), so the
 * platform never touches ticket money — no chargebacks, no payouts, no KYC.
 * The backend ticket-payment endpoints remain frozen until a payout model
 * (sub-merchant / holdback) is chosen.
 */

/** Start a redirect (vPOS) checkout for a paid account subscription. */
export async function startSubscriptionRedirect(input: {
  planId: string;
  quote?: SubscriptionPriceQuote;
}): Promise<{ success: boolean; redirectUrl?: string; error?: string; code?: string }> {
  const { planId, quote } = input;
  if (!isRedirectProvider()) {
    return { success: false, error: 'Active payment provider is not redirect-based' };
  }
  try {
    const res = await apiFetch<{ orderId: number; redirectUrl: string }>(
      '/api/account/subscription/initiate',
      {
        method: 'POST',
        body: {
          planId,
          quote,
          holdConsent: quote ? { amount: quote.baseAmount, currency: quote.currency } : undefined,
          platform: Platform.OS === 'web' ? 'web' : 'native',
        },
      },
    );
    return { success: true, redirectUrl: res.redirectUrl };
  } catch (e) {
    return {
      success: false,
      error: e instanceof Error ? e.message : 'Failed to start payment',
      code: e instanceof ApiError ? e.code : undefined,
    };
  }
}

/** Mock (sync) provider path for a paid account subscription. */
export async function mockPaySubscription(input: {
  planId: string;
  quote?: SubscriptionPriceQuote;
}): Promise<{
  success: boolean;
  subscription?: AccountSubscription | null;
  error?: string;
  code?: string;
}> {
  const { planId, quote } = input;
  try {
    const res = await apiFetch<{ success: boolean; subscription: AccountSubscription }>(
      '/api/account/subscription/mock-pay',
      { method: 'POST', body: { planId, quote } },
    );
    return { success: true, subscription: res.subscription };
  } catch (e) {
    return {
      success: false,
      error: e instanceof Error ? e.message : 'Payment failed',
      code: e instanceof ApiError ? e.code : undefined,
    };
  }
}

/**
 * Called from the payment callback route after the backend redirected the
 * user back into the app. The backend has already verified the payment and
 * applied the plan; this only reads the outcome.
 */
export async function completeRedirectBooking(orderId: string): Promise<{
  success: boolean;
  ticket?: Ticket | null;
  orgId?: string | null;
  planId?: string | null;
  error?: string;
  pending?: boolean;
  code?: string | null;
  issuerCountry?: string | null;
  selectedCountry?: string | null;
  holdReleased?: boolean;
  twoStep?: boolean;
}> {
  if (!isRedirectProvider()) {
    return { success: false, error: 'Active payment provider is not redirect-based' };
  }

  try {
    const res = await apiFetch<{
      status: 'pending' | 'processing' | 'authorized' | 'completed' | 'failed';
      code?: string | null;
      issuerCountry?: string | null;
      selectedCountry?: string | null;
      holdReleased?: boolean;
      twoStep?: boolean;
      ticketId: string | null;
      queueId: string | null;
      orgId: string | null;
      planId: string | null;
      error: string | null;
    }>(`/api/payments/status/${orderId}`);

    if (res.status === 'completed') {
      if (res.planId && !res.queueId) {
        return { success: true, planId: res.planId };
      }
      if (res.ticketId) {
        return { success: true, ticket: { id: res.ticketId, queue_id: res.queueId! } as Ticket };
      }
    }
    return {
      success: false,
      pending: res.status !== 'failed',
      code: res.code,
      issuerCountry: res.issuerCountry,
      selectedCountry: res.selectedCountry,
      holdReleased: res.holdReleased,
      twoStep: res.twoStep,
      error: res.error ?? 'Payment failed',
    };
  } catch (e) {
    return {
      success: false,
      pending: true,
      error: e instanceof Error ? e.message : 'Could not confirm payment status',
    };
  }
}
