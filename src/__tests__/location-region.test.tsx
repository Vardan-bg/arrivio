import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Button, Text, View } from 'react-native';
import * as Location from 'expo-location';

import { LocationProvider, useLocation } from '@/contexts/location';
import { RegionChangeNotification } from '@/components/region-change-notification';
import { RegionConfirmation } from '@/components/region-confirmation';
import { getAccountRegion, setAccountRegion } from '@/lib/api/account';
import { detectIpRegion } from '@/lib/ip-region';
import { selectedRegion } from '@/lib/location-region';
import { storage } from '@/lib/storage';

const mockPush = jest.fn();
let mockPathname = '/en/owner';
let mockKindParam: string | undefined;
jest.mock('expo-router', () => ({
  router: { push: (...args: unknown[]) => mockPush(...args) },
  usePathname: () => mockPathname,
  useGlobalSearchParams: () => ({ kind: mockKindParam }),
}));

jest.mock('react-i18next', () => {
  const english = jest.requireActual('@/i18n/locales/en.json');
  const t = (key: string, options: Record<string, unknown> = {}) => {
    const value = key.split('.').reduce((node: any, part) => node?.[part], english);
    return String(value ?? key).replace(/\{\{(\w+)\}\}/g, (_, field: string) =>
      String(options[field] ?? ''),
    );
  };
  return { useTranslation: () => ({ t, i18n: { resolvedLanguage: 'en' } }) };
});
let mockActiveView = 'owner';
jest.mock('@/contexts/auth', () => ({
  useAuth: () => ({ user: { id: 'region-user' }, activeView: mockActiveView }),
}));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
}));
jest.mock('@/lib/api/account', () => ({
  getAccountRegion: jest.fn(),
  setAccountRegion: jest.fn(),
}));
jest.mock('@/lib/ip-region', () => ({ detectIpRegion: jest.fn() }));
jest.mock('@/lib/geocode', () => ({ reverseGeocode: jest.fn(async () => null) }));
jest.mock('@/lib/storage', () => ({ storage: { get: jest.fn(), set: jest.fn() } }));
jest.mock('expo-location', () => ({
  getForegroundPermissionsAsync: jest.fn(async () => ({ status: 'denied' })),
  requestForegroundPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  getCurrentPositionAsync: jest.fn(async () => ({ coords: { latitude: 48.85, longitude: 2.35 } })),
  reverseGeocodeAsync: jest.fn(async () => []),
  Accuracy: { Balanced: 3 },
}));
jest.mock('@/components/location-picker', () => ({
  LocationPicker: (props: any) => {
    const { Button } = jest.requireActual('react-native');
    return (
      <Button
        title="Use Paris area"
        onPress={() =>
          props.onLocationSelect(48.8566, 2.3522, {
            country: 'France',
            countryCode: 'FR',
            city: 'Paris',
            stateRegion: '',
            address: 'Exact street must not be retained',
            postcode: '75001',
          })
        }
      />
    );
  },
}));

function Probe({ picker: _picker = false }: { picker?: boolean }) {
  const context = useLocation();
  return (
    <View>
      <Text testID="location">
        {JSON.stringify({ ...context.location, locating: context.locating })}
      </Text>
      <Button
        title="Choose France"
        onPress={() => context.setManualLocation('France', 'Paris', 'FR')}
      />
      <Button
        title="Choose Germany"
        onPress={() => context.setManualLocation('Germany', 'Berlin', 'DE')}
      />
      <Button title="Use GPS" onPress={() => void context.detectLocation()} />
      <Button
        title="Choose Lyon"
        onPress={() => context.setManualLocation('France', 'Lyon', 'FR')}
      />
      <Button title="Sync region" onPress={() => void context.syncRegion().catch(() => {})} />
      <RegionConfirmation />
      <RegionChangeNotification />
    </View>
  );
}

const germanIp = {
  countryCode: 'DE',
  country: 'Germany',
  city: 'Berlin',
  latitude: 52.52,
  longitude: 13.4,
  source: 'ip' as const,
  confirmed: false,
  detectedAt: Date.now(),
};

describe('shared selected region and change notification', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockActiveView = 'owner';
    mockPathname = '/en/owner';
    mockKindParam = undefined;
    jest.mocked(storage.get).mockResolvedValue(null);
    jest.mocked(storage.set).mockResolvedValue(undefined);
    jest.mocked(detectIpRegion).mockResolvedValue(germanIp);
    jest
      .mocked(getAccountRegion)
      .mockResolvedValue({ region: { countryCode: null, city: null, source: null } });
    jest
      .mocked(setAccountRegion)
      .mockImplementation(async (input) => ({ region: input, notices: [] }));
    jest
      .mocked(Location.getForegroundPermissionsAsync)
      .mockResolvedValue({ status: 'denied' } as any);
  });

  it('does not request geodata or render a prompt during static rendering', () => {
    const { renderToStaticMarkup } = jest.requireActual('react-dom/server');
    expect(
      renderToStaticMarkup(
        <LocationProvider>
          <RegionConfirmation />
        </LocationProvider>,
      ),
    ).toBe('');
    expect(detectIpRegion).not.toHaveBeenCalled();
    expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(setAccountRegion).not.toHaveBeenCalled();
  });

  it('asks for confirmation again after an expired IP cache detects another country', async () => {
    jest.mocked(storage.get).mockResolvedValue(
      JSON.stringify({
        ...germanIp,
        confirmed: true,
        detectedAt: Date.now() - 7 * 3600000,
      }),
    );
    jest
      .mocked(detectIpRegion)
      .mockResolvedValue({ ...germanIp, countryCode: 'FR', country: 'France', city: 'Paris' });
    const view = await render(
      <LocationProvider>
        <Probe />
      </LocationProvider>,
    );
    expect(await view.findByTestId('region-confirmation')).toBeTruthy();
    expect(setAccountRegion).not.toHaveBeenCalled();
    await fireEvent.press(view.getByText('Use this region'));
    await waitFor(() =>
      expect(setAccountRegion).toHaveBeenCalledWith({
        countryCode: 'FR',
        city: 'Paris',
        source: 'ip',
        confirmed: true,
      }),
    );
  });

  it('requires first-visit confirmation of the IP suggestion before syncing country/city/source', async () => {
    const view = await render(
      <LocationProvider>
        <Probe />
      </LocationProvider>,
    );
    expect(await view.findByTestId('region-confirmation')).toBeTruthy();
    expect(setAccountRegion).not.toHaveBeenCalled();
    await fireEvent.press(view.getByText('Use this region'));
    await waitFor(() =>
      expect(setAccountRegion).toHaveBeenCalledWith({
        countryCode: 'DE',
        city: 'Berlin',
        source: 'ip',
        confirmed: true,
      }),
    );
    expect(view.getByTestId('location').props.children).toContain('Germany');
    expect(view.getByTestId('location').props.children).not.toContain('Armenia');
    expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(jest.mocked(setAccountRegion).mock.calls[0][0]).not.toHaveProperty('latitude');
    expect(view.queryByTestId('region-confirmation')).toBeNull();
  });

  it('keeps an explicit saved choice instead of replacing it with an IP suggestion', async () => {
    jest
      .mocked(storage.get)
      .mockResolvedValue(JSON.stringify({ country: 'Armenia', city: 'Yerevan', source: 'manual' }));
    await render(
      <LocationProvider>
        <Probe />
      </LocationProvider>,
    );
    await waitFor(() =>
      expect(setAccountRegion).toHaveBeenCalledWith({
        countryCode: 'AM',
        city: 'Yerevan',
        source: 'manual',
        confirmed: true,
      }),
    );
    expect(detectIpRegion).not.toHaveBeenCalled();
  });

  it('reuses a fresh IP cache and refreshes an expired one', async () => {
    jest
      .mocked(storage.get)
      .mockResolvedValue(JSON.stringify({ ...germanIp, confirmed: true, detectedAt: Date.now() }));
    const first = await render(
      <LocationProvider>
        <Probe />
      </LocationProvider>,
    );
    await waitFor(() => expect(setAccountRegion).toHaveBeenCalled());
    expect(detectIpRegion).not.toHaveBeenCalled();
    await first.unmount();
    jest
      .mocked(storage.get)
      .mockResolvedValue(JSON.stringify({ ...germanIp, detectedAt: Date.now() - 7 * 3600000 }));
    await render(
      <LocationProvider>
        <Probe />
      </LocationProvider>,
    );
    await waitFor(() => expect(detectIpRegion).toHaveBeenCalledTimes(1));
  });

  it('requires map selection when IP fails and does not retain a street address', async () => {
    jest.mocked(detectIpRegion).mockResolvedValue(null);
    const view = await render(
      <LocationProvider>
        <Probe picker />
      </LocationProvider>,
    );
    expect(await view.findByTestId('region-confirmation')).toBeTruthy();
    expect(setAccountRegion).not.toHaveBeenCalled();
    await fireEvent.press(view.getByText('Choose on map'));
    await fireEvent.press(view.getByText('Use Paris area'));
    await waitFor(() =>
      expect(setAccountRegion).toHaveBeenCalledWith({
        countryCode: 'FR',
        city: 'Paris',
        source: 'manual',
        confirmed: true,
      }),
    );
    const saved = JSON.parse(jest.mocked(storage.set).mock.calls.at(-1)![1]);
    expect(saved).not.toHaveProperty('address');
    expect(saved.latitude).toBe(48.86);
    expect(saved.longitude).toBe(2.35);
  });

  it('does not allow the late IP response to overwrite a manual correction', async () => {
    let resolveIp!: (value: typeof germanIp) => void;
    jest.mocked(detectIpRegion).mockReturnValue(
      new Promise((resolve) => {
        resolveIp = resolve;
      }),
    );
    const view = await render(
      <LocationProvider>
        <Probe />
      </LocationProvider>,
    );
    await waitFor(() => expect(detectIpRegion).toHaveBeenCalled());
    await fireEvent.press(view.getByText('Choose France'));
    resolveIp(germanIp);
    await waitFor(() =>
      expect(setAccountRegion).toHaveBeenCalledWith({
        countryCode: 'FR',
        city: 'Paris',
        source: 'manual',
        confirmed: true,
      }),
    );
    expect(view.getByTestId('location').props.children).toContain('France');
  });

  it('never treats failed reverse geocoding as an Armenian GPS location', async () => {
    jest.mocked(detectIpRegion).mockResolvedValue(null);
    const view = await render(
      <LocationProvider>
        <Probe />
      </LocationProvider>,
    );
    await waitFor(() =>
      expect(view.getByTestId('location').props.children).toContain('"locating":false'),
    );
    await fireEvent.press(view.getByText('Use GPS'));
    await waitFor(() => expect(Location.reverseGeocodeAsync).toHaveBeenCalled());
    expect(setAccountRegion).not.toHaveBeenCalled();
    expect(view.getByTestId('location').props.children).not.toContain('Armenia');
    expect(
      selectedRegion({
        country: 'Armenia',
        city: 'Yerevan',
        latitude: 40,
        longitude: 44,
        source: 'default',
      }),
    ).toBeNull();
  });

  it('shows and dismisses the explanation after a country change without any payment call', async () => {
    const view = await render(
      <LocationProvider>
        <Probe />
      </LocationProvider>,
    );
    await fireEvent.press(await view.findByText('Use this region'));
    await waitFor(() => expect(setAccountRegion).toHaveBeenCalled());
    jest.mocked(setAccountRegion).mockImplementation(async (input) => ({
      region: input,
      notices: [
        {
          kind: 'owner',
          planName: 'Business',
          accessUntil: new Date(Date.now() + 86400000).toISOString(),
          nextPrice: 99,
          currency: 'USD',
        },
      ],
    }));
    await fireEvent.press(view.getByText('Choose France'));
    expect(await view.findByText('Your subscription region has changed')).toBeTruthy();
    expect(view.queryByText(/Your next subscription will cost/)).toBeNull();
    expect(view.getByText(/See the Subscription page for current prices/)).toBeTruthy();
    expect(view.getByText(/Nothing is charged now and automatic renewal is off/)).toBeTruthy();
    await fireEvent.press(view.getByText('Got it'));
    await fireEvent.press(view.getByText('Sync region'));
    expect(view.queryByText('Your subscription region has changed')).toBeNull();
    expect(setAccountRegion).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['user', '/en', undefined],
    ['owner', '/en/owner', undefined],
    ['owner', '/en/account/subscription', 'owner'],
    ['user', '/en/account/subscription', 'consumer'],
  ])(
    'shows only the %s area subscription on %s and links to its plans',
    async (area, path, param) => {
      // Even a saved owner view must not leak into the public user home.
      mockActiveView = 'owner';
      mockPathname = path!;
      mockKindParam = param;
      const view = await render(
        <LocationProvider>
          <Probe />
        </LocationProvider>,
      );
      await fireEvent.press(await view.findByText('Use this region'));
      await waitFor(() => expect(setAccountRegion).toHaveBeenCalled());
      jest.mocked(setAccountRegion).mockImplementation(async (input) => ({
        region: input,
        notices: [
          {
            kind: 'consumer',
            planName: 'Pro',
            accessUntil: '2026-11-20T11:08:00Z',
            nextPrice: 5,
            currency: 'USD',
          },
          {
            kind: 'owner',
            planName: 'Premium',
            accessUntil: '2026-12-13T17:33:00Z',
            nextPrice: 14,
            currency: 'USD',
          },
        ],
      }));
      await fireEvent.press(view.getByText('Choose France'));
      await view.findByText('Your subscription region has changed');
      expect(
        view.getByText(area === 'user' ? /Your Pro access/ : /Your Premium access/),
      ).toBeTruthy();
      expect(
        view.queryByText(area === 'user' ? /Your Premium access/ : /Your Pro access/),
      ).toBeNull();
      expect(view.queryByText(/\$[0-9]/)).toBeNull();
      await fireEvent.press(view.getByText('View subscription plans'));
      expect(mockPush).toHaveBeenCalledWith(
        '/en/account/subscription?kind=' + (area === 'user' ? 'consumer' : 'owner'),
      );
      expect(view.queryByText('Your subscription region has changed')).toBeNull();
    },
  );

  it('retains the country-change notice when a city correction queues behind it', async () => {
    jest.mocked(storage.get).mockResolvedValue(
      JSON.stringify({
        country: 'Armenia',
        countryCode: 'AM',
        city: 'Yerevan',
        source: 'manual',
        confirmed: true,
      }),
    );
    const view = await render(
      <LocationProvider>
        <Probe />
      </LocationProvider>,
    );
    await waitFor(() => expect(setAccountRegion).toHaveBeenCalledTimes(1));
    let resolveParis!: (value: Awaited<ReturnType<typeof setAccountRegion>>) => void;
    jest.mocked(setAccountRegion).mockImplementation((input) =>
      input.city === 'Paris'
        ? new Promise((resolve) => {
            resolveParis = resolve;
          })
        : Promise.resolve({ region: input, notices: [] }),
    );
    await fireEvent.press(view.getByText('Choose France'));
    await waitFor(() => expect(setAccountRegion).toHaveBeenCalledTimes(2));
    await fireEvent.press(view.getByText('Choose Lyon'));
    await act(async () => {
      resolveParis({
        region: { countryCode: 'FR', city: 'Paris', source: 'manual' },
        notices: [
          {
            kind: 'owner',
            planName: 'Business',
            accessUntil: new Date(Date.now() + 86400000).toISOString(),
            nextPrice: 99,
            currency: 'USD',
          },
        ],
      });
    });
    await waitFor(() => expect(setAccountRegion).toHaveBeenCalledTimes(3));
    expect(await view.findByText('Your subscription region has changed')).toBeTruthy();
    expect(view.queryByText(/Your next subscription will cost/)).toBeNull();
    expect(view.getByText(/See the Subscription page for current prices/)).toBeTruthy();
  });

  it('can retry a failed sync instead of reusing a rejected pending promise forever', async () => {
    jest.mocked(setAccountRegion).mockRejectedValueOnce(new Error('Offline'));
    const view = await render(
      <LocationProvider>
        <Probe />
      </LocationProvider>,
    );
    await fireEvent.press(await view.findByText('Use this region'));
    await waitFor(() => expect(setAccountRegion).toHaveBeenCalledTimes(1));
    await fireEvent.press(view.getByText('Sync region'));
    await waitFor(() => expect(setAccountRegion).toHaveBeenCalledTimes(2));
  });

  it('retains a newer manual choice when an older GPS lookup finishes', async () => {
    let resolveGps!: (value: Location.LocationObject) => void;
    jest.mocked(Location.getCurrentPositionAsync).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveGps = resolve;
      }),
    );
    jest.mocked(Location.reverseGeocodeAsync).mockResolvedValueOnce([
      {
        isoCountryCode: 'DE',
        country: 'Germany',
        city: 'Berlin',
      } as Location.LocationGeocodedAddress,
    ]);
    const view = await render(
      <LocationProvider>
        <Probe />
      </LocationProvider>,
    );
    await view.findByTestId('region-confirmation');
    await fireEvent.press(view.getByText('Use GPS'));
    await waitFor(() => expect(Location.getCurrentPositionAsync).toHaveBeenCalled());
    await fireEvent.press(view.getByText('Choose France'));
    await act(async () => {
      resolveGps({
        coords: {
          latitude: 52.52,
          longitude: 13.4,
          accuracy: null,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
        },
        timestamp: Date.now(),
      });
    });
    expect(view.getByTestId('location').props.children).toContain('France');
    expect(view.getByTestId('location').props.children).toContain('"source":"manual"');
    await waitFor(() =>
      expect(jest.mocked(setAccountRegion).mock.calls.at(-1)?.[0]).toMatchObject({
        countryCode: 'FR',
      }),
    );
  });

  it('resyncs the final choice when a pending country update returns to the previous country', async () => {
    jest
      .mocked(storage.get)
      .mockResolvedValue(JSON.stringify({ ...germanIp, source: 'manual', confirmed: true }));
    const view = await render(
      <LocationProvider>
        <Probe />
      </LocationProvider>,
    );
    await waitFor(() => expect(setAccountRegion).toHaveBeenCalledTimes(1));
    let resolveFrance!: (value: Awaited<ReturnType<typeof setAccountRegion>>) => void;
    jest.mocked(setAccountRegion).mockImplementation((input) =>
      input.countryCode === 'FR'
        ? new Promise((resolve) => {
            resolveFrance = resolve;
          })
        : Promise.resolve({ region: input, notices: [] }),
    );
    await fireEvent.press(view.getByText('Choose France'));
    await waitFor(() => expect(setAccountRegion).toHaveBeenCalledTimes(2));
    await fireEvent.press(view.getByText('Choose Germany'));
    await act(async () => {
      resolveFrance({
        region: { countryCode: 'FR', city: 'Paris', source: 'manual' },
        notices: [
          {
            kind: 'owner',
            planName: 'Business',
            accessUntil: new Date(Date.now() + 86400000).toISOString(),
            nextPrice: 99,
            currency: 'USD',
          },
        ],
      });
    });
    await waitFor(() =>
      expect(jest.mocked(setAccountRegion).mock.calls.map(([input]) => input.countryCode)).toEqual([
        'DE',
        'FR',
        'DE',
      ]),
    );
    expect(view.queryByText('Your subscription region has changed')).toBeNull();
  });
});
