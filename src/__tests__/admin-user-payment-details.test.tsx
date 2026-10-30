import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { AdminUserPaymentDetails } from '@/components/admin-user-payment-details';
import { getAdminUserPayments, type AdminUserPayments } from '@/lib/api/admin';
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/lib/api/admin', () => ({ getAdminUserPayments: jest.fn() }));
jest.mock('react-i18next', () => {
  const en = jest.requireActual('@/i18n/locales/en.json');
  return {
    useTranslation: () => ({
      t: (key: string, o: Record<string, unknown> = {}) =>
        String(key.split('.').reduce((n: any, k) => n?.[k], en) ?? key).replace(
          /\{\{(\w+)\}\}/g,
          (_, k) => String(o[k] ?? ''),
        ),
      i18n: { resolvedLanguage: 'en' },
    }),
  };
});
const result: AdminUserPayments = {
  user: { id: 'a', email: 'a@example.test' },
  location: {
    country_code: 'AM',
    city: 'Yerevan / Kentron',
    source: 'manual',
    updated_at: '2026-10-30T08:00:00Z',
  },
  bankCountry: { country_code: 'US', source: 'ameria', verified_at: '2026-10-29T08:00:00Z' },
  total: 11,
  payments: [
    {
      id: 'p',
      order_id: 42,
      plan_name: 'Personal',
      kind: 'consumer',
      status: 'authorized',
      payment_flow: 'two_step',
      agreed_amount: 2,
      authorized_amount: 3,
      currency: 'USD',
      selected_country: 'AM',
      issuer_country: 'US',
      created_at: '2026-10-30T08:00:00Z',
      expires_at: null,
      capture_requested_at: null,
      cancel_requested_at: '2026-10-30T08:01:00Z',
      refund_requested_at: null,
      confirmed_at: null,
      released_at: null,
    },
  ],
};
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getAdminUserPayments).mockResolvedValue(result);
});
it('loads only when opened and distinguishes current area, bank evidence and a pending release', async () => {
  const view = await render(<AdminUserPaymentDetails userId="a" />);
  expect(getAdminUserPayments).not.toHaveBeenCalled();
  await fireEvent.press(view.getByText('Payment details'));
  expect(await view.findByText('Current city / area: Yerevan / Kentron')).toBeTruthy();
  expect(view.getByText(/Saved account bank country: United States/)).toBeTruthy();
  expect(view.getByText(/Billing address: not provided by Ameria/)).toBeTruthy();
  expect(view.getByText(/Agreed price: \$2.00/)).toBeTruthy();
  expect(view.getByText(/Maximum temporary hold: \$3.00/)).toBeTruthy();
  expect(view.getByText('Personal · Hold release awaiting confirmation')).toBeTruthy();
  expect(view.queryByText(/Reversal \/ refund confirmed:/)).toBeNull();
  expect(getAdminUserPayments).toHaveBeenCalledWith('a', 0, 10);
});
it('paginates and refreshes instead of loading an unbounded history', async () => {
  const view = await render(<AdminUserPaymentDetails userId="a" />);
  await fireEvent.press(view.getByText('Payment details'));
  await view.findByText('Current city / area: Yerevan / Kentron');
  await fireEvent.press(view.getByText('Next'));
  await waitFor(() => expect(getAdminUserPayments).toHaveBeenCalledWith('a', 10, 10));
  await view.findByText('Current city / area: Yerevan / Kentron');
  await fireEvent.press(view.getByText('Refresh'));
  await waitFor(() => expect(getAdminUserPayments).toHaveBeenCalledTimes(3));
});
it('shows missing data and identifies mock bank evidence', async () => {
  jest
    .mocked(getAdminUserPayments)
    .mockResolvedValue({
      ...result,
      location: null,
      bankCountry: { ...result.bankCountry!, source: 'mock' },
      payments: [],
      total: 0,
    });
  const view = await render(<AdminUserPaymentDetails userId="a" />);
  await fireEvent.press(view.getByText('Payment details'));
  expect(await view.findByText('Current city / area: Not available')).toBeTruthy();
  expect(view.getByText('Bank country evidence: Simulated bank record (development)')).toBeTruthy();
  expect(view.getByText('No subscription payments for this user.')).toBeTruthy();
  expect(view.queryByText('Countries differ')).toBeNull();
});
it('provides a recoverable error without showing old data from another user', async () => {
  let resolveOld!: (value: AdminUserPayments) => void;
  jest
    .mocked(getAdminUserPayments)
    .mockReturnValueOnce(
      new Promise((resolve) => {
        resolveOld = resolve;
      }),
    )
    .mockRejectedValueOnce(Error('offline'));
  const view = await render(<AdminUserPaymentDetails userId="a" />);
  await fireEvent.press(view.getByText('Payment details'));
  await view.rerender(<AdminUserPaymentDetails userId="b" />);
  expect(await view.findByText('Could not load payment details. Try refreshing.')).toBeTruthy();
  await act(async () => {
    resolveOld(result);
  });
  expect(view.queryByText('a@example.test')).toBeNull();
  jest
    .mocked(getAdminUserPayments)
    .mockResolvedValue({ ...result, user: { id: 'b', email: 'b@example.test' } });
  await fireEvent.press(view.getByText('Refresh'));
  expect(await view.findByText('b@example.test')).toBeTruthy();
});
