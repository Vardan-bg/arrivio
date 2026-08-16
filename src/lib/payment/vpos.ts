import type {
  InitPaymentResult,
  PaymentDetails,
  PaymentProvider,
  PaymentResult,
} from './types';

/**
 * AmeriaBank vPOS is now owned by the backend (backend/src/lib/ameria.ts).
 * The client NEVER talks to Ameria directly: merchant credentials exist only
 * on the server. This placeholder only marks the provider as redirect-mode;
 * actual operations live in src/lib/api/payment.ts:
 *   - startRedirectBooking  -> POST /api/payments/initiate
 *   - completeRedirectBooking -> GET /api/payments/status/:orderId
 *   - refundTicket          -> POST /api/payments/refund
 */
export const backendVposProvider: PaymentProvider = {
  mode: 'redirect',

  processPayment(): Promise<PaymentResult> {
    throw new Error('vPOS is a redirect provider; use startRedirectBooking instead');
  },

  initiatePayment(): Promise<InitPaymentResult> {
    throw new Error('Payments are initiated by the backend; use startRedirectBooking instead');
  },

  getPaymentDetails(): Promise<PaymentDetails> {
    throw new Error('Payment verification is done by the backend; use completeRedirectBooking');
  },

  refundPayment(): Promise<PaymentResult> {
    throw new Error('Refunds are processed by the backend; use refundTicket instead');
  },
};
