import { fireEvent, render, waitFor } from '@testing-library/react-native';

import { AdminPromotions } from '@/components/admin-promotions';
import { getAccountPlans } from '@/lib/api/account';
import {
  getAdminPromotions,
  updateAdminPromotion,
  type AdminPromoCampaign,
} from '@/lib/api/admin';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));

jest.mock('expo-router', () => {
  const React = jest.requireActual('react') as typeof import('react');
  return {
    useFocusEffect: (cb: () => void | (() => void)) => {
      React.useEffect(cb, [cb]);
    },
  };
});

jest.mock('@/lib/api/account', () => ({
  getAccountPlans: jest.fn(),
}));

jest.mock('@/lib/api/admin', () => ({
  getAdminPromotions: jest.fn(),
  createAdminPromotion: jest.fn(),
  updateAdminPromotion: jest.fn(),
  deleteAdminPromotion: jest.fn(),
}));

const campaign: AdminPromoCampaign = {
  id: 'c1',
  label: 'Welcome gift',
  kind: 'consumer',
  plan_id: 'consumer_premium',
  plan_name: 'Personal',
  delay_days: 3,
  duration_days: 50,
  title: null,
  body: null,
  enabled: true,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  granted_count: 2,
  pending_count: 5,
};

describe('AdminPromotions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getAccountPlans).mockImplementation(async (kind) =>
      kind === 'owner'
        ? [
            { id: 'free', name: 'Free', kind: 'owner', price_monthly: 0, commission_rate: null, flat_fee: null },
            { id: 'premium', name: 'Premium', kind: 'owner', price_monthly: 99, commission_rate: 0.02, flat_fee: 0.3 },
          ]
        : [
            { id: 'consumer_free', name: 'Free', kind: 'consumer', price_monthly: 0, commission_rate: null, flat_fee: null },
            { id: 'consumer_premium', name: 'Personal', kind: 'consumer', price_monthly: 4.99, commission_rate: null, flat_fee: null },
          ],
    );
    jest.mocked(getAdminPromotions).mockResolvedValue([campaign]);
    jest.mocked(updateAdminPromotion).mockResolvedValue({ ...campaign, enabled: false });
  });

  it('lists campaigns and toggles them through the admin API', async () => {
    const view = await render(<AdminPromotions />);
    await view.findByTestId('admin-promo-c1');

    expect(view.getAllByText('Welcome gift').length).toBeGreaterThan(0);
    expect(view.getByText(/adminPromo\.granted/)).toBeTruthy();
    expect(view.getByText(/adminPromo\.pending/)).toBeTruthy();

    fireEvent.press(view.getByTestId('admin-promo-toggle-c1'));
    await waitFor(() =>
      expect(updateAdminPromotion).toHaveBeenCalledWith('c1', { enabled: false }),
    );
    await waitFor(() => expect(getAdminPromotions).toHaveBeenCalledTimes(2));
  });
});
