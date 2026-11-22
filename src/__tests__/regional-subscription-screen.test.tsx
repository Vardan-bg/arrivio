import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';

import AccountSubscriptionScreen from '@/app/[locale]/(app)/account/subscription';
import {
  getAccountPlans,
  getAccountPlansWithDiscount,
  getAccountSubscription,
  getAccountRegion,
  getSubscriptionPromotions,
} from '@/lib/api/account';
import { mockPaySubscription, startSubscriptionRedirect } from '@/lib/api/payment';
import type { UserLocation } from '@/contexts/location';
import type { SubscriptionPriceQuote } from '@/lib/subscription-pricing';

let mockProvider = 'mock';
let mockSubscriptionKind: 'owner' | 'consumer' = 'owner';

jest.mock('react-i18next', () => {
  const english = jest.requireActual('@/i18n/locales/en.json');
  const t = (key: string, options: Record<string, unknown> = {}) => {
    const value = key.split('.').reduce((node: any, part) => node?.[part], english);
    const text = typeof value === 'string' ? value : String(options.defaultValue ?? key);
    return text.replace(/\{\{(\w+)\}\}/g, (_, field: string) => String(options[field] ?? ''));
  };
  return { useTranslation: () => ({ t, i18n: { resolvedLanguage: 'en' } }) };
});
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/contexts/auth', () => ({ useAuth: () => ({ activeView: 'owner' }) }));
const mockLocation = {
  location: {
    country: '',
    city: '',
    source: 'default',
    latitude: null,
    longitude: null,
  } as UserLocation,
  locating: false,
  regionConfirmed: true,
  syncRegion: jest.fn(async () => {}),
};
jest.mock('@/contexts/location', () => ({ useLocation: () => mockLocation }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
}));
jest.mock('@/components/attndio-logo', () => ({ AttndioLogo: () => null }));
jest.mock('@/components/premium', () => ({
  PremiumButton: (props: any) => {
    const { Pressable, Text } = jest.requireActual('react-native');
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={props.title}
        disabled={props.disabled}
        onPress={props.onPress}
      >
        <Text>{props.title}</Text>
      </Pressable>
    );
  },
}));
jest.mock('@/components/refreshable', () => ({
  RefreshableScrollView: jest.requireActual('react-native').View,
}));
jest.mock('@/components/location-chip', () => ({
  LocationChip: ({ requireSelection }: { requireSelection: boolean }) => {
    const { Text } = jest.requireActual('react-native');
    return (
      <Text>{requireSelection ? 'Map region selection required' : 'Shared region picker'}</Text>
    );
  },
}));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    Stack: { Screen: () => null },
    router: { push: jest.fn() },
    useLocalSearchParams: () => ({ kind: mockSubscriptionKind }),
    useFocusEffect: (callback: () => void) => React.useEffect(callback, [callback]),
  };
});
jest.mock('@/lib/api/account', () => ({
  getAccountPlans: jest.fn(),
  getAccountPlansWithDiscount: jest.fn(),
  getAccountSubscription: jest.fn(),
  getAccountRegion: jest.fn(),
  getSubscriptionPromotions: jest.fn(),
  applyAccountSubscription: jest.fn(),
}));
jest.mock('@/lib/api/payment', () => ({
  mockPaySubscription: jest.fn(),
  startSubscriptionRedirect: jest.fn(),
}));
jest.mock('@/lib/payment', () => ({ getPaymentProviderName: () => mockProvider }));
jest.mock('@/lib/payment/redirect', () => ({ openPaymentUrl: jest.fn() }));

const quote: SubscriptionPriceQuote = {
  countryCode: 'AM',
  coefficient: 0.7,
  version: 'regional-2026-10-v2',
  baseAmount: 20,
  listAmount: 14,
  amount: 14,
  currency: 'USD',
  holdAmount: 20,
  priceSource: 'band',
  priceSourceLabel: null,
  discountAmount: 0,
  discountCode: null,
  discountLabel: null,
};
const free = {
  id: 'free',
  name: 'Free',
  kind: 'owner' as const,
  price_monthly: 0,
  commission_rate: null,
  flat_fee: null,
  feature_list: [],
};
const premium = {
  ...free,
  id: 'premium',
  name: 'Business',
  price_monthly: 14,
  base_price_monthly: 20,
  pricing: quote,
  feature_list: ['Analytics'],
};
const account = {
  owner_id: 'owner',
  kind: 'owner' as const,
  plan_id: 'free',
  commission_rate: null,
  flat_fee: null,
  started_at: null,
  expires_at: null,
};

describe('regional subscription screen', () => {
  it('blocks Android checkout even when the backend offers Ameria', async () => {
    const original = Platform.OS;
    Platform.OS = 'android';
    try {
      jest.mocked(getAccountSubscription).mockResolvedValue({
        subscription: account,
        features: {},
        payments: { available: true, provider: 'ameria' },
      });
      const view = await render(<AccountSubscriptionScreen />);
      const upgrade = await view.findByLabelText('Upgrade to Premium');
      expect(upgrade).toBeDisabled();
      await fireEvent.press(upgrade);
      expect(startSubscriptionRedirect).not.toHaveBeenCalled();
      expect(mockPaySubscription).not.toHaveBeenCalled();
    } finally {
      Platform.OS = original;
    }
  });
  beforeEach(() => {
    jest.clearAllMocks();
    mockSubscriptionKind = 'owner';
    mockProvider = 'mock';
    mockLocation.locating = false;
    mockLocation.regionConfirmed = true;
    mockLocation.location = {
      country: '',
      city: '',
      source: 'default',
      latitude: null,
      longitude: null,
    };
    mockLocation.syncRegion.mockResolvedValue(undefined);
    jest.mocked(getSubscriptionPromotions).mockResolvedValue([]);
    jest.mocked(getAccountSubscription).mockResolvedValue({ subscription: account, features: {} });
    jest.mocked(getAccountPlans).mockResolvedValue([free, premium]);
    jest.mocked(getAccountPlansWithDiscount).mockImplementation(async (kind, country) => ({
      plans: country
        ? await jest.mocked(getAccountPlans)(kind, country)
        : await jest.mocked(getAccountPlans)(kind),
      discount: null,
      discountError: null,
    }));
    jest
      .mocked(getAccountRegion)
      .mockResolvedValue({ region: { countryCode: 'AM', city: 'Yerevan', source: 'manual' } });
    jest
      .mocked(mockPaySubscription)
      .mockResolvedValue({ success: true, subscription: { ...account, plan_id: 'premium' } });
  });

  it('syncs the shared usage region before reading prices and sends the displayed quote', async () => {
    const view = await render(<AccountSubscriptionScreen />);
    expect(await view.findByText('$14.00/month')).toBeTruthy();
    expect(view.queryByText(/standard .*month/)).toBeNull();
    expect(
      view.queryByText(/regional|recalculated|selected region|subscription region/i),
    ).toBeNull();
    expect(view.getByText('$0.00/month')).toBeTruthy();
    expect(mockLocation.syncRegion.mock.invocationCallOrder[0]).toBeLessThan(
      jest.mocked(getAccountPlans).mock.invocationCallOrder[0],
    );
    await fireEvent.press(view.getByLabelText('Upgrade to Premium'));
    await waitFor(() =>
      expect(mockPaySubscription).toHaveBeenCalledWith({ planId: 'premium', quote }),
    );
    await waitFor(() => expect(getAccountPlans).toHaveBeenCalledTimes(2));
  });

  it('shows "coming soon" and disables paid checkout when payments are unavailable', async () => {
    jest.mocked(getAccountSubscription).mockResolvedValue({
      subscription: account,
      features: {},
      payments: { available: false, provider: 'disabled' },
    });
    const view = await render(<AccountSubscriptionScreen />);
    expect(await view.findByText('Subscriptions are not available yet — coming soon')).toBeTruthy();
    const upgrade = view.getByLabelText('Upgrade to Premium');
    expect(upgrade).toBeDisabled();
    await fireEvent.press(upgrade);
    expect(mockPaySubscription).not.toHaveBeenCalled();
    expect(startSubscriptionRedirect).not.toHaveBeenCalled();
  });

  it('shows the user catalog separately and sends its rounded Personal quote to payment', async () => {
    mockSubscriptionKind = 'consumer';
    const personalQuote = { ...quote, baseAmount: 3, amount: 2 };
    jest.mocked(getAccountSubscription).mockResolvedValue({
      subscription: { ...account, kind: 'consumer', plan_id: 'consumer_free' },
      features: {},
    });
    jest.mocked(getAccountPlans).mockResolvedValue([
      { ...free, id: 'consumer_free', kind: 'consumer' },
      {
        ...premium,
        id: 'consumer_premium',
        kind: 'consumer',
        name: 'Personal',
        price_monthly: 2,
        base_price_monthly: 3,
        pricing: personalQuote,
      },
      {
        ...premium,
        id: 'consumer_pro',
        kind: 'consumer',
        name: 'Pro',
        price_monthly: 5,
        base_price_monthly: 7,
        pricing: { ...quote, baseAmount: 7, amount: 5 },
      },
    ]);
    const view = await render(<AccountSubscriptionScreen />);
    expect(await view.findByText('$2.00/month')).toBeTruthy();
    expect(view.getByText('$5.00/month')).toBeTruthy();
    expect(view.queryByText(/standard .*month/)).toBeNull();
    expect(view.queryByText('Business')).toBeNull();
    expect(view.queryByText(/30% regional reduction/)).toBeNull();
    expect(getAccountPlans).toHaveBeenCalledWith('consumer');
    await fireEvent.press(view.getAllByLabelText('Upgrade to Premium')[0]);
    await waitFor(() =>
      expect(mockPaySubscription).toHaveBeenCalledWith({
        planId: 'consumer_premium',
        quote: personalQuote,
      }),
    );
    await waitFor(() => expect(getAccountPlans).toHaveBeenCalledTimes(2));
  });

  it('shows the IP-based preview while confirmation and checkout remain pending', async () => {
    mockLocation.location = {
      country: 'Armenia',
      countryCode: 'AM',
      city: 'Yerevan',
      source: 'ip',
      confirmed: false,
      latitude: null,
      longitude: null,
    };
    mockLocation.regionConfirmed = false;
    jest
      .mocked(getAccountRegion)
      .mockResolvedValue({ region: { countryCode: null, city: null, source: null } });
    const view = await render(<AccountSubscriptionScreen />);
    expect(await view.findByText('$14.00/month')).toBeTruthy();
    expect(getAccountPlans).toHaveBeenCalledWith('owner', 'AM');
    await fireEvent.press(view.getByLabelText('Upgrade to Premium'));
    expect(mockPaySubscription).not.toHaveBeenCalled();
  });

  it('requires a confirmed region before checkout without opening a subscription-only dialog', async () => {
    jest
      .mocked(getAccountRegion)
      .mockResolvedValue({ region: { countryCode: null, city: null, source: null } });
    const view = await render(<AccountSubscriptionScreen />);
    expect(await view.findByText('Shared region picker')).toBeTruthy();
    expect(
      view.getByText('Choose your country and city to complete your profile before subscribing.'),
    ).toBeTruthy();
    await fireEvent.press(view.getByLabelText('Upgrade to Premium'));
    expect(mockPaySubscription).not.toHaveBeenCalled();
  });

  it('keeps active paid access separate from current catalog prices after a country change', async () => {
    const expiresAt = new Date(Date.now() + 20 * 86400000).toISOString();
    jest.mocked(getAccountSubscription).mockResolvedValue({
      subscription: {
        ...account,
        plan_id: 'premium',
        expires_at: expiresAt,
        paid_pricing: quote,
      },
      features: { analytics: true },
    });
    jest.mocked(getAccountPlans).mockResolvedValue([
      free,
      {
        ...premium,
        price_monthly: 20,
        pricing: { ...quote, countryCode: 'US', coefficient: 1, amount: 20 },
      },
    ]);
    jest
      .mocked(getAccountRegion)
      .mockResolvedValue({ region: { countryCode: 'US', city: 'Boston', source: 'ip' } });
    const view = await render(<AccountSubscriptionScreen />);
    expect(await view.findByText('Billing & renewal')).toBeTruthy();
    expect(view.queryByText(/Your Business access stays active until/)).toBeNull();
    expect(view.queryByText(/Your next subscription will cost/)).toBeNull();
    expect(view.queryByText(/regional price|selected region|standard .*month/i)).toBeNull();
    expect(view.queryByLabelText('Upgrade to Premium')).toBeNull();
    expect(view.queryByLabelText('Subscribe again')).toBeNull();
    expect(mockPaySubscription).not.toHaveBeenCalled();
  });

  it.each(['legacy', 'gift'])(
    'keeps the access explanation for an active %s period without a paid snapshot',
    async (period) => {
      const expiresAt = new Date(Date.now() + 20 * 86400000).toISOString();
      jest.mocked(getAccountSubscription).mockResolvedValue({
        subscription: { ...account, plan_id: 'premium', expires_at: expiresAt, paid_pricing: null },
        features: { analytics: true },
      });
      if (period === 'gift') {
        const grantedAt = new Date(Date.now() - 30 * 86400000).toISOString();
        jest.mocked(getSubscriptionPromotions).mockResolvedValue([
          {
            owner_id: 'owner',
            kind: 'owner',
            plan_id: 'premium',
            plan_name: 'Business',
            campaign_id: null,
            campaign_label: null,
            custom_title: null,
            custom_body: null,
            duration_days: 50,
            grant_at: grantedAt,
            granted_at: grantedAt,
            expires_at: expiresAt,
            cancelled_at: null,
          },
        ]);
      }
      const view = await render(<AccountSubscriptionScreen />);
      expect(await view.findByText('Billing & renewal')).toBeTruthy();
      expect(view.queryByText(/Your Business access stays active until/)).toBeNull();
      expect(view.queryByText(/Your next subscription will cost/)).toBeNull();
      expect(view.queryByText(/regional price|selected region|standard .*month/i)).toBeNull();
      expect(mockPaySubscription).not.toHaveBeenCalled();
    },
  );

  it('offers explicit resubscription after expiry at the current region price', async () => {
    jest.mocked(getAccountSubscription).mockResolvedValue({
      subscription: {
        ...account,
        plan_id: 'premium',
        expires_at: new Date(Date.now() - 86400000).toISOString(),
        paid_pricing: quote,
      },
      features: {},
    });
    const nextQuote = { ...quote, countryCode: 'US', coefficient: 1, amount: 20 };
    jest
      .mocked(getAccountPlans)
      .mockResolvedValue([free, { ...premium, price_monthly: 20, pricing: nextQuote }]);
    jest
      .mocked(getAccountRegion)
      .mockResolvedValue({ region: { countryCode: 'US', city: 'Boston', source: 'ip' } });
    const view = await render(<AccountSubscriptionScreen />);
    await fireEvent.press(await view.findByLabelText('Subscribe again'));
    await waitFor(() =>
      expect(mockPaySubscription).toHaveBeenCalledWith({ planId: 'premium', quote: nextQuote }),
    );
    await waitFor(() => expect(getAccountPlans).toHaveBeenCalledTimes(2));
  });

  it('refreshes stale prices and requires another explicit payment action', async () => {
    jest.mocked(mockPaySubscription).mockImplementation(async () => {
      jest.mocked(getAccountPlans).mockResolvedValue([
        free,
        {
          ...premium,
          price_monthly: 16,
          pricing: { ...quote, amount: 16, coefficient: 0.8, version: 'new-policy' },
        },
      ]);
      return { success: false, code: 'subscription_price_changed', error: 'stale' };
    });
    const view = await render(<AccountSubscriptionScreen />);
    await view.findByText('$14.00/month');
    await fireEvent.press(view.getByLabelText('Upgrade to Premium'));
    expect(
      await view.findByText('The price has changed. Review the updated prices and try again.'),
    ).toBeTruthy();
    expect(view.getByText('$16.00/month')).toBeTruthy();
    expect(mockPaySubscription).toHaveBeenCalledTimes(1);
  });

  it('shows a failed region sync without offering payment at stale prices', async () => {
    mockLocation.syncRegion.mockRejectedValue(new Error('Offline'));
    const view = await render(<AccountSubscriptionScreen />);
    expect(
      await view.findByText('Could not load current plans. Refresh this page to try again.'),
    ).toBeTruthy();
    expect(view.queryByLabelText('Upgrade to Premium')).toBeNull();
  });
  it('discloses the maximum hold and agreed regional collection amount before opening Ameria', async () => {
    mockProvider = 'ameria';
    jest
      .mocked(startSubscriptionRedirect)
      .mockResolvedValue({ success: true, redirectUrl: 'https://bank.test/pay' });
    const view = await render(<AccountSubscriptionScreen />);
    expect(await view.findByText(/temporarily hold up to \$20.00.*collect \$14.00/)).toBeTruthy();
    await fireEvent.press(view.getByLabelText('Upgrade to Premium'));
    await waitFor(() =>
      expect(startSubscriptionRedirect).toHaveBeenCalledWith({ planId: 'premium', quote }),
    );
  });
});
