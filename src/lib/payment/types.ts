/**
 * Payment provider abstraction.
 *
 * Two provider modes:
 * - `sync`: payment completes immediately in-app (mock).
 * - `redirect`: user is sent to a hosted payment page (vPOS); the bank
 *   redirects back to the app, then the payment is confirmed server-side.
 */

export type PaymentProviderMode = 'sync' | 'redirect';

export type PaymentResult = {
  success: boolean;
  paymentId: string;
  error?: string;
};

export type ProcessPaymentInput = {
  amount: number;
  currency: string;
  queueId: string;
};

export type InitPaymentInput = {
  amount: number;
  /** Alphabetic currency code used by the app, e.g. 'AMD', 'USD'. */
  currency: string;
  description: string;
  /** URL the bank redirects the user to after the hosted payment page. */
  backUrl: string;
  /** Extra data echoed back by the bank after redirect. Keep it short. */
  opaque?: string;
  /** Override the generated order id (mainly for tests). */
  orderId?: number;
};

export type InitPaymentResult = {
  success: boolean;
  paymentId?: string;
  /** Numeric order id sent to the gateway; used to correlate the callback. */
  orderId?: number;
  /** Absolute URL of the hosted payment page to redirect the user to. */
  redirectUrl?: string;
  error?: string;
};

export type PaymentDetails = {
  paymentId: string;
  orderId?: number;
  /** True only when the amount was actually captured (deposited). */
  paid: boolean;
  amount?: number;
  currency?: string;
  /** Raw gateway state string/code, useful for logging. */
  state?: string;
};

export interface PaymentProvider {
  readonly mode: PaymentProviderMode;

  /** Sync providers only. Completes the payment immediately. */
  processPayment(input: ProcessPaymentInput): Promise<PaymentResult>;

  /** Redirect providers only. Registers the order and returns the pay URL. */
  initiatePayment(input: InitPaymentInput): Promise<InitPaymentResult>;

  /** Redirect providers only. Confirms the final status after redirect. */
  getPaymentDetails(paymentId: string): Promise<PaymentDetails>;

  /** Full or partial refund. `amount` required by redirect providers. */
  refundPayment(paymentId: string, amount?: number): Promise<PaymentResult>;
}
