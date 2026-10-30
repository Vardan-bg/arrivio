import { config } from '../config';
import { normalizeBillingCountry } from '../shared/subscription-pricing';

/**
 * AmeriaBank vPOS 3.1 REST client. Merchant credentials live ONLY here
 * (backend env). The client app never talks to Ameria directly.
 */

/** App currency code -> ISO 4217 numeric code expected by vPOS. */
const CURRENCY_TO_ISO: Record<string, string> = {
  AMD: '051',
  EUR: '978',
  USD: '840',
  RUB: '643',
};

export function toIsoCurrency(currency: string): string {
  const upper = currency.toUpperCase();
  return CURRENCY_TO_ISO[upper] ?? currency;
}

type VposInitResponse = {
  PaymentID?: string;
  ResponseCode?: number;
  ResponseMessage?: string;
};

type VposDetailsResponse = {
  BankInfo?: { BankCountryCode?: unknown } | null;
  PaymentID?: string;
  Amount?: number;
  Currency?: string;
  OrderID?: number | string;
  OrderStatus?: number | string;
  PaymentState?: string;
  ApprovedAmount?: number;
  DepositedAmount?: number;
  RefundedAmount?: number;
  ResponseCode?: string;
  ResponseMessage?: string;
};

type VposActionResponse = {
  ResponseCode?: string;
  ResponseMessage?: string;
};

async function post<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const url = `${config.ameria.baseUrl}/api/VPOS${path}`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(10000),
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // Non-JSON error page from the gateway.
  }
  if (!res.ok) {
    const message =
      (json as { ResponseMessage?: string; Message?: string } | null)?.ResponseMessage ??
      (json as { Message?: string } | null)?.Message ??
      `HTTP ${res.status}`;
    throw new Error(`vPOS request failed: ${message}`);
  }
  return (json ?? {}) as T;
}

const authFields = () => ({
  ClientID: config.ameria.clientId,
  Username: config.ameria.username,
  Password: config.ameria.password,
});

export type InitPaymentInput = {
  amount: number;
  currency: string;
  orderId: number;
  description: string;
  backUrl: string;
  opaque?: string;
};

export type InitPaymentResult =
  { ok: true; paymentId: string; redirectUrl: string } | { ok: false; error: string };

export async function initPayment(input: InitPaymentInput): Promise<InitPaymentResult> {
  try {
    const amount = config.ameria.testOverride ? 10 : input.amount;
    const currency = config.ameria.testOverride ? '051' : toIsoCurrency(input.currency);
    const res = await post<VposInitResponse>('/InitPayment', {
      ...authFields(),
      Amount: amount,
      OrderID: input.orderId,
      Description: input.description,
      Currency: currency,
      BackURL: input.backUrl,
      ...(input.opaque != null ? { Opaque: input.opaque } : {}),
      Timeout: 1200,
    });
    if (res.ResponseCode !== 1 || !res.PaymentID) {
      return {
        ok: false,
        error: `InitPayment failed (${res.ResponseCode ?? '?'}): ${res.ResponseMessage ?? 'unknown error'}`,
      };
    }
    const redirectUrl = `${config.ameria.payPageBaseUrl}/Payments/Pay?id=${encodeURIComponent(
      res.PaymentID,
    )}&lang=${config.ameria.lang}`;
    return { ok: true, paymentId: res.PaymentID, redirectUrl };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export type PaymentDetails = {
  paid: boolean;
  authorized?: boolean;
  reversed?: boolean;
  refunded?: boolean;
  orderStatus?: number;
  approvedAmount?: number;
  depositedAmount?: number;
  refundedAmount?: number;
  amount?: number;
  currency?: string;
  orderId?: number;
  state: string;
  issuerCountry?: string | null;
};

export async function getPaymentDetails(paymentId: string): Promise<PaymentDetails> {
  const res = await post<VposDetailsResponse>('/GetPaymentDetails', {
    PaymentID: paymentId,
    Username: config.ameria.username,
    Password: config.ameria.password,
  });
  const orderStatus = Number(res.OrderStatus);
  // vPOS 3.1 table 2: OrderStatus 2 = deposited (captured). One-step ends here.
  const paid =
    res.ResponseCode === '00' && (orderStatus === 2 || res.PaymentState === 'payment_deposited');
  return {
    paid,
    authorized:
      res.ResponseCode === '00' && (orderStatus === 1 || res.PaymentState === 'payment_approved'),
    reversed:
      res.ResponseCode === '00' && (orderStatus === 3 || res.PaymentState === 'payment_reversed'),
    refunded: res.ResponseCode === '00' && orderStatus === 4,
    orderStatus: Number.isInteger(orderStatus) ? orderStatus : undefined,
    approvedAmount: res.ApprovedAmount,
    depositedAmount: res.DepositedAmount,
    refundedAmount: res.RefundedAmount,
    // Only explicit valid ISO alpha-2 issuer data is accepted. No IP/currency/name fallback.
    issuerCountry: normalizeBillingCountry(res.BankInfo?.BankCountryCode),
    amount: res.Amount,
    currency: res.Currency,
    orderId: res.OrderID != null ? Number(res.OrderID) : undefined,
    state:
      res.PaymentState ?? `OrderStatus=${res.OrderStatus ?? '?'} rc=${res.ResponseCode ?? '?'}`,
  };
}

export type RefundResult = { ok: true } | { ok: false; error: string };

export async function refundPayment(paymentId: string, amount: number): Promise<RefundResult> {
  try {
    const res = await post<VposActionResponse>('/RefundPayment', {
      PaymentID: paymentId,
      Username: config.ameria.username,
      Password: config.ameria.password,
      Amount: amount,
    });
    if (res.ResponseCode !== '00') {
      return {
        ok: false,
        error: `RefundPayment failed (${res.ResponseCode ?? '?'}): ${res.ResponseMessage ?? 'unknown error'}`,
      };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Capture an existing authorization. A caller must persist its attempt before calling. */
export async function confirmPayment(paymentId: string, amount: number): Promise<RefundResult> {
  return paymentAction('/ConfirmPayment', paymentId, amount);
}

/** Release an authorization; this does not refund an already captured payment. */
export async function cancelPayment(paymentId: string): Promise<RefundResult> {
  return paymentAction('/CancelPayment', paymentId);
}

async function paymentAction(
  path: string,
  paymentId: string,
  amount?: number,
): Promise<RefundResult> {
  try {
    const result = await post<VposActionResponse>(path, {
      PaymentID: paymentId,
      Username: config.ameria.username,
      Password: config.ameria.password,
      ...(amount === undefined ? {} : { Amount: amount }),
    });
    return result.ResponseCode === '00'
      ? { ok: true }
      : { ok: false, error: 'Bank action was not confirmed' };
  } catch {
    return { ok: false, error: 'Bank action outcome is unknown' };
  }
}
