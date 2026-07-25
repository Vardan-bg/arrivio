export type PaymentResult = {
  success: boolean;
  paymentId: string;
  error?: string;
};

const MOCK_DELAY_MS = 800;
const MOCK_FAILURE_RATE = 0.05; // 5% chance of failure for testing

function generateMockPaymentId(): string {
  return `pay_mock_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function processPayment(
  amount: number,
  currency: string,
  _queueId: string,
): Promise<PaymentResult> {
  await delay(MOCK_DELAY_MS);

  const shouldFail = Math.random() < MOCK_FAILURE_RATE;

  if (shouldFail) {
    return { success: false, paymentId: '', error: 'Payment declined (mock test failure)' };
  }

  return {
    success: true,
    paymentId: generateMockPaymentId(),
  };
}

export async function refundPayment(paymentId: string): Promise<PaymentResult> {
  await delay(MOCK_DELAY_MS);
  return {
    success: true,
    paymentId,
  };
}
