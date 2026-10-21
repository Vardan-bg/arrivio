import { fireEvent, render, waitFor } from '@testing-library/react-native';

import { getSubscriptionPromotions } from '@/lib/api/account';
import { router } from 'expo-router';
import { SubscriptionPromoBanner } from '@/components/subscription-promo-banner';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));

jest.mock('@/contexts/auth', () => ({
  useAuth: () => ({ user: { id: 'user-1', email: 'user@example.com' } }),
}));

jest.mock('@/lib/api/account', () => ({
  getSubscriptionPromotions: jest.fn(),
}));

jest.mock('expo-router', () => {
  const React = jest.requireActual('react') as typeof import('react');
  return {
    router: { push: jest.fn() },
    useFocusEffect: (cb: () => void | (() => void)) => {
      React.useEffect(cb, [cb]);
    },
  };
});

const DAY = 86400000;

describe('SubscriptionPromoBanner', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('tells the account when the gift arrives and links to the subscription page', async () => {
    jest.mocked(getSubscriptionPromotions).mockResolvedValue([
      {
        owner_id: 'user-1',
        kind: 'consumer',
        plan_id: 'consumer_pro',
        plan_name: 'Pro',
        campaign_id: 'campaign-1',
        campaign_label: 'Welcome gift',
        custom_title: null,
        custom_body: null,
        duration_days: 50,
        grant_at: new Date(Date.now() + 3 * DAY).toISOString(),
        granted_at: null,
        expires_at: null,
        cancelled_at: null,
      },
    ]);

    const view = await render(<SubscriptionPromoBanner kind="consumer" />);
    await view.findByTestId('subscription-promo-banner');

    expect(view.getByText('promo.pendingTitle')).toBeTruthy();
    expect(view.getByText('promo.pendingBody')).toBeTruthy();

    fireEvent.press(view.getByLabelText('promo.viewSubscription'));
    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith('/en/account/subscription?kind=consumer'),
    );
  });

  it('shows the remaining days while the gift is active', async () => {
    jest.mocked(getSubscriptionPromotions).mockResolvedValue([
      {
        owner_id: 'user-1',
        kind: 'consumer',
        plan_id: 'consumer_pro',
        plan_name: 'Pro',
        campaign_id: 'campaign-1',
        campaign_label: 'Welcome gift',
        custom_title: null,
        custom_body: null,
        duration_days: 50,
        grant_at: new Date(Date.now() - 4 * DAY).toISOString(),
        granted_at: new Date(Date.now() - DAY).toISOString(),
        expires_at: new Date(Date.now() + 49 * DAY).toISOString(),
        cancelled_at: null,
      },
    ]);

    const view = await render(<SubscriptionPromoBanner kind="consumer" />);
    await view.findByTestId('subscription-promo-banner');

    expect(view.getByText('promo.activeTitle')).toBeTruthy();
    expect(view.getByText('promo.activeBody')).toBeTruthy();
    expect(view.getByText('promo.activeFootnote')).toBeTruthy();
  });

  it('renders nothing for a cancelled gift', async () => {
    jest.mocked(getSubscriptionPromotions).mockResolvedValue([
      {
        owner_id: 'user-1',
        kind: 'consumer',
        plan_id: 'consumer_pro',
        plan_name: 'Pro',
        campaign_id: 'campaign-1',
        campaign_label: 'Welcome gift',
        custom_title: null,
        custom_body: null,
        duration_days: 50,
        grant_at: new Date(Date.now() - 4 * DAY).toISOString(),
        granted_at: new Date(Date.now() - DAY).toISOString(),
        expires_at: new Date(Date.now() + 49 * DAY).toISOString(),
        cancelled_at: new Date().toISOString(),
      },
    ]);

    const view = await render(<SubscriptionPromoBanner kind="consumer" />);
    await waitFor(() => expect(getSubscriptionPromotions).toHaveBeenCalled());
    await waitFor(() =>
      expect(view.queryByTestId('subscription-promo-banner')).toBeNull(),
    );
  });
});
