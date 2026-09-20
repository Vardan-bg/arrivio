import type {
  InitPaymentResult,
  PaymentDetails,
  PaymentProvider,
  PaymentResult,
} from './types';

/**
 * AmeriaBank vPOS is owned by the backend (backend/src/lib/ameria.ts). The
 * client NEVER talks to Ameria directly: merchant credentials exist only on
 * the server. This placeholder only marks the provider as redirect-mode and
 * is used for account-subscription checkout via src/lib/api/payment.ts:
 *   - startSubscriptionRedirect -> POST /api/account/subscription/initiate
 *   - completeRedirectBooking   -> GET /api/payments/status/:orderId
 * Ticket payments are frozen (paid queues are informational).
 */
export const backendVposProvider: PaymentProvider = {
  mode: 'redirect',

  processPayment(): Promise<PaymentResult> {
    throw new Error('vPOS is a redirect provider; use startSubscriptionRedirect instead');
  },

  initiatePayment(): Promise<InitPaymentResult> {
    throw new Error('Payments are initiated by the backend; use startSubscriptionRedirect instead');
  },

  getPaymentDetails(): Promise<PaymentDetails> {
    throw new Error('Payment verification is done by the backend; use completeRedirectBooking');
  },

  refundPayment(): Promise<PaymentResult> {
    throw new Error('Refunds are not supported: the platform does not collect ticket money');
  },
};
