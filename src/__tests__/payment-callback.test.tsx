import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import PaymentCallbackScreen from '@/app/[locale]/(app)/payment/callback';
import { completeRedirectBooking } from '@/lib/api/payment';
const mockReplace = jest.fn();
const mockSupport = jest.fn();
const mockParams = {
  orderId: '42',
  kind: 'consumer',
  planId: 'consumer_premium',
  status: 'success',
};
jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  router: { replace: (...args: unknown[]) => mockReplace(...args) },
  useLocalSearchParams: () => mockParams,
}));
jest.mock('react-i18next', () => {
  const en = jest.requireActual('@/i18n/locales/en.json');
  return {
    useTranslation: () => ({
      t: (key: string, opts: Record<string, unknown> = {}) =>
        String(key.split('.').reduce((n: any, k) => n?.[k], en) ?? key).replace(
          /\{\{(\w+)\}\}/g,
          (_, k) => String(opts[k] ?? ''),
        ),
      i18n: { resolvedLanguage: 'en' },
    }),
  };
});
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
}));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/contexts/support', () => ({ useSupport: () => mockSupport }));
jest.mock('@/lib/api/payment', () => ({ completeRedirectBooking: jest.fn() }));
jest.mock('@/lib/i18n/href', () => ({ lhref: (p: string) => '/en' + p }));
jest.mock('@/components/location-chip', () => ({
  LocationChip: ({ labelOverride }: { labelOverride: string }) => {
    const { Text } = jest.requireActual('react-native');
    return <Text>{labelOverride}</Text>;
  },
}));
beforeEach(() => {
  jest.clearAllMocks();
  jest
    .mocked(completeRedirectBooking)
    .mockResolvedValue({
      success: false,
      twoStep: true,
      holdReleased: true,
      code: 'bank_country_mismatch',
      selectedCountry: 'AM',
      issuerCountry: 'US',
    });
});
it('uses the authenticated outcome despite a forged success redirect and offers country correction and support after release', async () => {
  const view = await render(<PaymentCallbackScreen />);
  expect(await view.findByText('Your countries do not match')).toBeTruthy();
  expect(
    view.getByText(/Your chosen country is AM; your card was issued by a bank in US/),
  ).toBeTruthy();
  expect(view.getByText('Change country of use')).toBeTruthy();
  expect(view.getByText(/confirmed the hold reversal/)).toBeTruthy();
  expect(view.queryByText('Payment successful')).toBeNull();
  await fireEvent.press(view.getByText('Review prices and try again'));
  expect(mockReplace).toHaveBeenCalledWith('/en/account/subscription?kind=consumer');
  await fireEvent.press(view.getByText('Contact support'));
  expect(mockSupport).toHaveBeenCalledWith('en');
});
it('does not claim a hold was released while reversal is uncertain', async () => {
  jest
    .mocked(completeRedirectBooking)
    .mockResolvedValue({
      success: false,
      pending: true,
      twoStep: true,
      code: 'bank_country_mismatch',
      holdReleased: false,
    });
  const view = await render(<PaymentCallbackScreen />);
  expect(await view.findByText(/checking the hold release/)).toBeTruthy();
  expect(view.queryByText('Change country of use')).toBeNull();
  expect(view.queryByText(/confirmed the hold reversal/)).toBeNull();
});
it('polls an intermediate authorization until the server confirms success', async () => {
  jest.useFakeTimers();
  try {
    jest
      .mocked(completeRedirectBooking)
      .mockResolvedValueOnce({ success: false, pending: true })
      .mockResolvedValue({ success: true, planId: 'consumer_premium' });
    const view = await render(<PaymentCallbackScreen />);
    await waitFor(() => expect(completeRedirectBooking).toHaveBeenCalledTimes(1));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(2000);
    });
    expect(completeRedirectBooking).toHaveBeenCalledTimes(2);
    expect(view.queryByText('Checking your payment')).toBeNull();
    await fireEvent.press(view.getByText('Back'));
    expect(mockReplace).toHaveBeenCalledWith('/en/account/subscription?kind=consumer');
  } finally {
    jest.useRealTimers();
  }
});
