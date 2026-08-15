import type {
  InitPaymentInput,
  InitPaymentResult,
  PaymentDetails,
  PaymentProvider,
  PaymentResult,
  ProcessPaymentInput,
} from './types';

/**
 * AmeriaBank vPOS 3.1 provider (REST, hosted payment page).
 *
 * Flow: InitPayment -> redirect user to /Payments/Pay?id=... -> bank
 * redirects to BackURL with (paymentID, orderID, resposneCode, opaque) ->
 * GetPaymentDetails to confirm the captured status.
 *
 * NOTE: the credentials below are merchant secrets. Direct client-side calls
 * are acceptable for the sandbox, but production traffic should go through a
 * server-side proxy (e.g. a Supabase Edge Function) so the password is not
 * shipped in the app bundle.
 */

export type VposConfig = {
  /** Base URL for API calls (InitPayment/GetPaymentDetails/Refund), no trailing slash. */
  baseUrl: string;
  /**
   * Base URL for the hosted payment page redirect. Defaults to baseUrl, but
   * for browser testing this should be the REAL bank host (not the CORS
   * proxy) so the page's relative assets load correctly. No trailing slash.
   */
  payPageBaseUrl?: string;
  clientId: string;
  username: string;
  password: string;
  /** Inclusive range for generated numeric OrderIDs. */
  orderIdMin: number;
  orderIdMax: number;
  /** Interface language for the hosted payment page. */
  lang?: 'am' | 'ru' | 'en';
  /**
   * Sandbox-only override. When set, InitPayment ignores the booking's
   * currency/amount and uses these (bank test requires AMD 051 + amount 10).
   */
  testOverride?: { currency: string; amount: number };
};

/** App currency code -> ISO 4217 numeric code expected by vPOS. */
const CURRENCY_TO_ISO: Record<string, string> = {
  AMD: '051',
  EUR: '978',
  USD: '840',
  RUB: '643',
};

function toIsoCurrency(currency: string): string {
  const upper = currency.toUpperCase();
  return CURRENCY_TO_ISO[upper] ?? currency;
}

function generateOrderId(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

type VposInitResponse = {
  PaymentID?: string;
  ResponseCode?: number;
  ResponseMessage?: string;
};

type VposDetailsResponse = {
  PaymentID?: string;
  Amount?: number;
  Currency?: string;
  OrderID?: number | string;
  OrderStatus?: number | string;
  PaymentState?: string;
  ResponseCode?: string;
  ResponseMessage?: string;
};

type VposActionResponse = {
  ResponseCode?: string;
  ResponseMessage?: string;
  Opaque?: string;
};

async function post<T>(url: string, body: Record<string, unknown>): Promise<T> {
  // Redact the password before logging.
  const safeBody = { ...body, Password: body.Password ? '***' : body.Password };
  // eslint-disable-next-line no-console
  console.log('[vPOS] → POST', url, safeBody);

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // Non-JSON error page (e.g. gateway HTML error)
  }

  // eslint-disable-next-line no-console
  console.log('[vPOS] ←', res.status, json ?? text);

  if (!res.ok) {
    const message =
      (json as { ResponseMessage?: string; Message?: string } | null)?.ResponseMessage ??
      (json as { Message?: string } | null)?.Message ??
      `HTTP ${res.status}`;
    throw new Error(`vPOS request failed: ${message}`);
  }
  return (json ?? {}) as T;
}

export function createVposProvider(config: VposConfig): PaymentProvider {
  const api = `${config.baseUrl.replace(/\/$/, '')}/api/VPOS`;

  const auth = {
    ClientID: config.clientId,
    Username: config.username,
    Password: config.password,
  };

  return {
    mode: 'redirect',

    processPayment(_input: ProcessPaymentInput): Promise<PaymentResult> {
      throw new Error('vPOS is a redirect provider; use initiatePayment instead');
    },

    async initiatePayment(input: InitPaymentInput): Promise<InitPaymentResult> {
      const orderId =
        input.orderId ?? generateOrderId(config.orderIdMin, config.orderIdMax);
      try {
        const amount = config.testOverride ? config.testOverride.amount : input.amount;
        const currency = config.testOverride
          ? config.testOverride.currency
          : toIsoCurrency(input.currency);
        const res = await post<VposInitResponse>(`${api}/InitPayment`, {
          ...auth,
          Amount: amount,
          OrderID: orderId,
          Description: input.description,
          Currency: currency,
          BackURL: input.backUrl,
          ...(input.opaque != null ? { Opaque: input.opaque } : {}),
          Timeout: 1200,
        });
        if (res.ResponseCode !== 1 || !res.PaymentID) {
          return {
            success: false,
            orderId,
            error: `InitPayment failed (${res.ResponseCode ?? '?'}): ${res.ResponseMessage ?? 'unknown error'}`,
          };
        }
        const lang = config.lang ?? 'en';
        const payBase = (config.payPageBaseUrl ?? config.baseUrl).replace(/\/$/, '');
        const redirectUrl = `${payBase}/Payments/Pay?id=${encodeURIComponent(res.PaymentID)}&lang=${lang}`;
        // eslint-disable-next-line no-console
        console.log('[vPOS] redirect user to', redirectUrl);
        return {
          success: true,
          paymentId: res.PaymentID,
          orderId,
          redirectUrl,
        };
      } catch (e) {
        return { success: false, orderId, error: e instanceof Error ? e.message : String(e) };
      }
    },

    async getPaymentDetails(paymentId: string): Promise<PaymentDetails> {
      const res = await post<VposDetailsResponse>(`${api}/GetPaymentDetails`, {
        PaymentID: paymentId,
        Username: config.username,
        Password: config.password,
      });
      const orderStatus = Number(res.OrderStatus);
      // Table 2: 2 = deposited (captured). One-step payments end here.
      const paid = orderStatus === 2 || res.PaymentState === 'payment_deposited';
      return {
        paymentId,
        orderId: res.OrderID != null ? Number(res.OrderID) : undefined,
        paid,
        amount: res.Amount,
        currency: res.Currency,
        state: res.PaymentState ?? `OrderStatus=${res.OrderStatus ?? '?'} rc=${res.ResponseCode ?? '?'}`,
      };
    },

    async refundPayment(paymentId: string, amount?: number): Promise<PaymentResult> {
      if (amount == null) {
        return { success: false, paymentId, error: 'vPOS refund requires an amount' };
      }
      try {
        const res = await post<VposActionResponse>(`${api}/RefundPayment`, {
          PaymentID: paymentId,
          Username: config.username,
          Password: config.password,
          Amount: amount,
        });
        if (res.ResponseCode !== '00') {
          return {
            success: false,
            paymentId,
            error: `RefundPayment failed (${res.ResponseCode ?? '?'}): ${res.ResponseMessage ?? 'unknown error'}`,
          };
        }
        return { success: true, paymentId };
      } catch (e) {
        return { success: false, paymentId, error: e instanceof Error ? e.message : String(e) };
      }
    },

    /**
     * Cancel (void) a payment. Available within 72h of InitPayment.
     * Not part of the PaymentProvider interface; used for abandoning
     * unpaid/failed sessions if needed.
     */
    async cancelPayment(paymentId: string): Promise<PaymentResult> {
      try {
        const res = await post<VposActionResponse>(`${api}/CancelPayment`, {
          PaymentID: paymentId,
          Username: config.username,
          Password: config.password,
        });
        if (res.ResponseCode !== '00') {
          return {
            success: false,
            paymentId,
            error: `CancelPayment failed (${res.ResponseCode ?? '?'}): ${res.ResponseMessage ?? 'unknown error'}`,
          };
        }
        return { success: true, paymentId };
      } catch (e) {
        return { success: false, paymentId, error: e instanceof Error ? e.message : String(e) };
      }
    },
  } as PaymentProvider & { cancelPayment(paymentId: string): Promise<PaymentResult> };
}
