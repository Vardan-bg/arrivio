import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { View } from 'react-native';
import { AdminUserCountryTags } from '@/components/admin-user-country-tags';
import { AdminPaymentCountryEditor } from '@/components/admin-payment-country-editor';
import { updateAdminUserPaymentCountry } from '@/lib/api/admin';
import { ApiError } from '@/lib/api-client';
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/lib/api/admin', () => ({ updateAdminUserPaymentCountry: jest.fn() }));
jest.mock('react-i18next', () => {
  const en = jest.requireActual('@/i18n/locales/en.json');
  return {
    useTranslation: () => ({
      t: (key: string, o: Record<string, unknown> = {}) =>
        String(key.split('.').reduce((n: any, k) => n?.[k], en) ?? key).replace(
          /\{\{(\w+)\}\}/g,
          (_, k) => String(o[k] ?? ''),
        ),
    }),
  };
});
beforeEach(() => {
  jest.clearAllMocks();
  jest
    .mocked(updateAdminUserPaymentCountry)
    .mockResolvedValue({
      bankCountry: { country_code: 'AM', source: 'admin', verified_at: '2026-10-30T08:00:00Z' },
      changed: true,
    });
});
it('shows exactly location then payment code tags with explicit missing values', async () => {
  const view = await render(
    <View>
      <AdminUserCountryTags locationCountry="AM" paymentCountry="US" />
    </View>,
  );
  expect(view.getAllByText(/Location:|Payment:/).map((n) => n.props.children)).toEqual([
    'Location: AM',
    'Payment: US',
  ]);
  await view.rerender(<AdminUserCountryTags locationCountry={null} paymentCountry={null} />);
  expect(view.getByText('Location: —')).toBeTruthy();
  expect(view.getByText('Payment: —')).toBeTruthy();
});
it('requires a supported country and reason and submits a correction with the displayed old country', async () => {
  const saved = jest.fn();
  const view = await render(
    <AdminPaymentCountryEditor userId="a" currentCountry="US" onSaved={saved} />,
  );
  await fireEvent.press(view.getByText('Edit payment country'));
  await fireEvent.press(view.getByText('Save payment country'));
  expect(updateAdminUserPaymentCountry).not.toHaveBeenCalled();
  await fireEvent.changeText(view.getByLabelText('Payment country code (e.g. AM)'), 'am');
  await fireEvent.changeText(view.getByLabelText('Reason for correction'), ' Verified relocation ');
  await fireEvent.press(view.getByText('Save payment country'));
  await waitFor(() =>
    expect(updateAdminUserPaymentCountry).toHaveBeenCalledWith('a', {
      countryCode: 'AM',
      expectedCountryCode: 'US',
      reason: 'Verified relocation',
    }),
  );
  expect(saved).toHaveBeenCalledTimes(1);
});
it.each([
  ['payment_in_progress', 'Resolve the user’s pending payments or holds'],
  ['payment_country_changed', 'The payment country changed while you were editing'],
])('explains a rejected %s correction without claiming success', async (code, message) => {
  jest
    .mocked(updateAdminUserPaymentCountry)
    .mockRejectedValue(
      new ApiError('private diagnostic', 409, '/api/admin/users/a/payment-country', code),
    );
  const saved = jest.fn();
  const view = await render(
    <AdminPaymentCountryEditor userId="a" currentCountry="US" onSaved={saved} />,
  );
  await fireEvent.press(view.getByText('Edit payment country'));
  await fireEvent.changeText(view.getByLabelText('Payment country code (e.g. AM)'), 'AM');
  await fireEvent.changeText(view.getByLabelText('Reason for correction'), 'Reviewed');
  await fireEvent.press(view.getByText('Save payment country'));
  expect(await view.findByText(new RegExp(message))).toBeTruthy();
  expect(saved).not.toHaveBeenCalled();
  expect(view.queryByText('private diagnostic')).toBeNull();
});
