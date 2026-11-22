import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Button, Platform, Text, View } from 'react-native';
import * as Location from 'expo-location';

import { LocationProvider, useLocation } from '@/contexts/location';
import { RegionConfirmation } from '@/components/region-confirmation';
import { LocationChip } from '@/components/location-chip';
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
jest.mock('@/lib/storage', () => ({
  storage: { get: jest.fn(), set: jest.fn(), remove: jest.fn() },
}));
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

  it.each([
    '/en/sign-in',
    '/hy/sign-up',
    '/es/owner/sign-in',
    '/en/owner/register',
    '/en/operator/sign-in',
    '/en/queues/id/operator/sign-up',
    '/en/monitor/id/sign-in',
  ])(
    'hides the location prompt on %s and restores it after leaving authentication',
    async (path) => {
      mockPathname = path;
      const view = await render(
        <LocationProvider>
          <Probe />
        </LocationProvider>,
      );
      await waitFor(() =>
        expect(view.getByTestId('location').props.children).toContain('"locating":false'),
      );
      expect(view.queryByTestId('region-confirmation')).toBeNull();
      expect(setAccountRegion).not.toHaveBeenCalled();
      mockPathname = '/en';
      await view.rerender(
        <LocationProvider>
          <Probe />
        </LocationProvider>,
      );
      expect(await view.findByTestId('region-confirmation')).toBeTruthy();
      expect(setAccountRegion).not.toHaveBeenCalled();
    },
  );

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

  it('shows first-visit controls before a slow IP suggestion, without syncing a guessed region', async () => {
    let resolveIp!: (value: typeof germanIp | null) => void;
    jest.mocked(detectIpRegion).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveIp = resolve;
      }),
    );
    const view = await render(
      <LocationProvider>
        <Probe />
      </LocationProvider>,
    );
    expect(await view.findByTestId('region-confirmation')).toBeTruthy();
    expect(view.getByText('Use my current location')).toBeTruthy();
    expect(setAccountRegion).not.toHaveBeenCalled();
    expect(getAccountRegion).not.toHaveBeenCalled();
    await fireEvent.press(view.getByText('Choose France'));
    await waitFor(() =>
      expect(setAccountRegion).toHaveBeenCalledWith(expect.objectContaining({ countryCode: 'FR' })),
    );
    await act(async () => resolveIp(germanIp));
    expect(view.getByTestId('location').props.children).toContain('France');
    expect(view.queryByTestId('region-confirmation')).toBeNull();
  });

  it('does not let a late stored region stop a GPS lookup started by the visitor', async () => {
    let resolveSaved!: (value: string) => void;
    let resolveGps!: (value: Location.LocationObject) => void;
    jest.mocked(storage.get).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveSaved = resolve;
      }),
    );
    jest.mocked(Location.getCurrentPositionAsync).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveGps = resolve;
      }),
    );
    const view = await render(
      <LocationProvider>
        <Probe />
      </LocationProvider>,
    );
    await fireEvent.press(view.getByText('Use GPS'));
    await waitFor(() => expect(Location.getCurrentPositionAsync).toHaveBeenCalled());
    await act(async () =>
      resolveSaved(JSON.stringify({ country: 'Germany', city: 'Berlin', source: 'manual' })),
    );
    expect(view.getByTestId('location').props.children).toContain('"locating":true');
    expect(view.getByTestId('location').props.children).not.toContain('Germany');
    expect(detectIpRegion).not.toHaveBeenCalled();
    await act(async () =>
      resolveGps({ coords: { latitude: 48.85, longitude: 2.35 } } as Location.LocationObject),
    );
    await waitFor(() =>
      expect(view.getByTestId('location').props.children).toContain('"locating":false'),
    );
  });

  it('does not stop an explicit GPS lookup when the earlier IP request completes', async () => {
    let resolveIp!: (value: null) => void;
    let resolveGps!: (value: Location.LocationObject) => void;
    jest.mocked(detectIpRegion).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveIp = resolve;
      }),
    );
    jest.mocked(Location.getCurrentPositionAsync).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveGps = resolve;
      }),
    );
    const view = await render(
      <LocationProvider>
        <Probe />
      </LocationProvider>,
    );
    await fireEvent.press(await view.findByText('Use my current location'));
    await waitFor(() => expect(Location.getCurrentPositionAsync).toHaveBeenCalled());
    await act(async () => resolveIp(null));
    expect(view.getByTestId('location').props.children).toContain('"locating":true');
    await act(async () =>
      resolveGps({ coords: { latitude: 48.85, longitude: 2.35 } } as Location.LocationObject),
    );
    await waitFor(() =>
      expect(view.getByTestId('location').props.children).toContain('"locating":false'),
    );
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

  it('closes the first-visit prompt after GPS resolves a valid region', async () => {
    jest.mocked(Location.reverseGeocodeAsync).mockResolvedValueOnce([
      {
        isoCountryCode: 'AM',
        country: 'Armenia',
        city: 'Yerevan',
      } as Location.LocationGeocodedAddress,
    ]);
    const view = await render(
      <LocationProvider>
        <Probe />
      </LocationProvider>,
    );
    await fireEvent.press(await view.findByText('Use my current location'));
    await waitFor(() =>
      expect(setAccountRegion).toHaveBeenCalledWith({
        countryCode: 'AM',
        city: 'Yerevan',
        source: 'gps',
        confirmed: true,
      }),
    );
    expect(view.queryByTestId('region-confirmation')).toBeNull();
  });

  it('explains denied GPS access and still allows confirming the suggested region', async () => {
    jest
      .mocked(Location.requestForegroundPermissionsAsync)
      .mockResolvedValueOnce({ status: 'denied' } as any);
    const view = await render(
      <LocationProvider>
        <Probe />
      </LocationProvider>,
    );
    await fireEvent.press(await view.findByText('Use my current location'));
    expect(await view.findByText(/Location access is blocked/)).toBeTruthy();
    expect(view.getByTestId('region-confirmation')).toBeTruthy();
    expect(setAccountRegion).not.toHaveBeenCalled();
    await fireEvent.press(view.getByText('Use this region'));
    await waitFor(() => expect(view.queryByTestId('region-confirmation')).toBeNull());
  });

  it('explains unavailable GPS on an insecure web page without requesting permission', async () => {
    const os = jest.replaceProperty(Platform, 'OS', 'web');
    const descriptor = Object.getOwnPropertyDescriptor(window, 'isSecureContext');
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: false });
    try {
      const view = await render(
        <LocationProvider>
          <Probe />
        </LocationProvider>,
      );
      await fireEvent.press(await view.findByText('Use my current location'));
      expect(await view.findByText(/Current location is unavailable on this page/)).toBeTruthy();
      expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
      expect(setAccountRegion).not.toHaveBeenCalled();
      await fireEvent.press(view.getByText('Choose country and city'));
      await fireEvent.press(view.getByTestId('location-country-field'));
      await fireEvent.press(view.getByTestId('location-country-FR'));
      await fireEvent.press(view.getByTestId('location-city-field'));
      await fireEvent.press(view.getByTestId('location-city-Paris'));
      await fireEvent.press(view.getByText('Use this location'));
      await waitFor(() => expect(view.queryByTestId('region-confirmation')).toBeNull());
    } finally {
      os.restore();
      if (descriptor) Object.defineProperty(window, 'isSecureContext', descriptor);
      else Reflect.deleteProperty(window, 'isSecureContext');
    }
  });

  it('keeps map and country/city selection in one scrolling sheet', async () => {
    const view = await render(
      <LocationProvider>
        <LocationChip startOnMap />
      </LocationProvider>,
    );
    await fireEvent.press(await view.findByText('Germany / Berlin'));
    const scroll = view.getByTestId('location-dialog-scroll');
    const expectInsideScroll = (node: typeof scroll) => {
      let parent = node.parent;
      while (parent && parent !== scroll) parent = parent.parent;
      expect(parent).toBe(scroll);
    };
    expect(view.getAllByTestId('location-dialog-scroll')).toHaveLength(1);
    expectInsideScroll(view.getByText('Choose country and city'));
    expectInsideScroll(view.getByText('Use Paris area'));

    await fireEvent.press(view.getByText('Choose country and city'));
    expectInsideScroll(view.getByText('Country'));
    expectInsideScroll(view.getByText('City'));
    expectInsideScroll(view.getByText('Use this location'));

    await fireEvent.press(view.getByTestId('location-country-field'));
    expect(view.getAllByTestId('location-dialog-scroll')).toHaveLength(1);
    expectInsideScroll(view.getByLabelText('Search countries'));
    expectInsideScroll(view.getByText('France'));
    expectInsideScroll(view.getByText('Back'));
  });

  it('keeps the location picker open after failure and closes it after a successful GPS retry', async () => {
    jest
      .mocked(Location.requestForegroundPermissionsAsync)
      .mockResolvedValueOnce({ status: 'denied' } as any);
    const view = await render(
      <LocationProvider>
        <LocationChip />
      </LocationProvider>,
    );
    await fireEvent.press(await view.findByText('Germany / Berlin'));
    await fireEvent.press(view.getByText('Use my current location'));
    expect(await view.findByText(/Location access is blocked/)).toBeTruthy();
    expect(view.getByText('Choose location')).toBeTruthy();
    jest.mocked(Location.reverseGeocodeAsync).mockResolvedValueOnce([
      {
        isoCountryCode: 'AM',
        country: 'Armenia',
        city: 'Yerevan',
      } as Location.LocationGeocodedAddress,
    ]);
    await fireEvent.press(view.getByText('Use my current location'));
    await waitFor(() => expect(view.queryByText('Choose location')).toBeNull());
    expect(view.getByText('Armenia / Yerevan')).toBeTruthy();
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

  it('does not repeat a failed IP lookup within the hour and retries after it', async () => {
    jest
      .mocked(storage.get)
      .mockImplementation(async (key) =>
        key === '@attndio/ip_region_failure' ? String(Date.now() - 10 * 60 * 1000) : null,
      );
    const first = await render(
      <LocationProvider>
        <Probe />
      </LocationProvider>,
    );
    await first.findByTestId('region-confirmation');
    expect(detectIpRegion).not.toHaveBeenCalled();
    await first.unmount();

    jest
      .mocked(storage.get)
      .mockImplementation(async (key) =>
        key === '@attndio/ip_region_failure' ? String(Date.now() - 2 * 3600000) : null,
      );
    jest.mocked(detectIpRegion).mockResolvedValue(null);
    await render(
      <LocationProvider>
        <Probe />
      </LocationProvider>,
    );
    await waitFor(() => expect(detectIpRegion).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(storage.set).toHaveBeenCalledWith('@attndio/ip_region_failure', expect.any(String)),
    );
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
    await fireEvent.press(view.getByText('Choose country and city'));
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
    expect(await view.findByText(/We could not determine your location/)).toBeTruthy();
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

  it('explains location through event filters, maps and recommendations without pricing copy', async () => {
    const view = await render(
      <LocationProvider>
        <Probe />
      </LocationProvider>,
    );
    expect(await view.findByText('Choose your location')).toBeTruthy();
    expect(view.getByText(/set up event filters, maps and recommendations/)).toBeTruthy();
    expect(view.queryByText(/subscription prices|regional price|billing country/i)).toBeNull();
    await fireEvent.press(view.getByText('Use this region'));
    await waitFor(() => expect(setAccountRegion).toHaveBeenCalled());
    expect(view.queryByTestId('region-confirmation')).toBeNull();
  });

  it('ignores legacy price notices when changing discovery location', async () => {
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
    expect(view.queryByText('Your subscription region has changed')).toBeNull();
    expect(view.queryByText(/Your next subscription will cost/)).toBeNull();
    await fireEvent.press(view.getByText('Sync region'));
    expect(view.queryByText('Your subscription region has changed')).toBeNull();
    expect(setAccountRegion).toHaveBeenCalledTimes(2);
  });

  it('keeps a queued city correction without displaying legacy billing notices', async () => {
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
    expect(view.queryByText('Your subscription region has changed')).toBeNull();
    expect(view.queryByText(/Your next subscription will cost/)).toBeNull();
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
