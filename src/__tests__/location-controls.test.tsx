import { fireEvent, render } from '@testing-library/react-native';
import { AttndioLogo } from '@/components/attndio-logo';
import { PickerModal } from '@/components/picker-modal';
import { ALL_COUNTRIES as COUNTRIES } from '@/lib/constants/countries';
import { reverseGeocode } from '@/lib/geocode';
import { apiFetch } from '@/lib/api-client';

jest.mock('@/lib/api-client', () => ({ apiFetch: jest.fn() }));
jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'Svg',
  Defs: 'Defs',
  LinearGradient: 'LinearGradient',
  Path: 'Path',
  Stop: 'Stop',
}));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));

it('gives each mounted brand mark its own gradient, with matching path references', async () => {
  const ui = await render(
    <>
      <AttndioLogo gradient />
      <AttndioLogo gradient />
    </>,
  );
  const ids: string[] = [];
  const fills: string[] = [];
  function visit(node: any) {
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (!node || typeof node !== 'object') return;
    if (node.props?.id?.startsWith('attndio-')) ids.push(node.props.id);
    if (node.props?.fill?.startsWith('url(#attndio-')) fills.push(node.props.fill);
    node.children?.forEach(visit);
  }
  visit(ui.toJSON());
  expect(ids).toHaveLength(2);
  expect(new Set(ids).size).toBe(2);
  expect(fills).toEqual(ids.map((id) => `url(#${id})`));
});

it('offers the extended alphabetized country registry and searches by code or name', async () => {
  expect(COUNTRIES.length).toBeGreaterThan(190);
  expect(new Set(COUNTRIES.map((c) => c.code)).size).toBe(COUNTRIES.length);
  expect(COUNTRIES.map((c) => c.name)).toEqual(
    COUNTRIES.map((c) => c.name).sort((a, b) => a.localeCompare(b)),
  );
  const onSelect = jest.fn();
  const ui = await render(
    <PickerModal
      value=""
      options={COUNTRIES.map((c) => ({ label: c.name, value: c.code }))}
      onSelect={onSelect}
      searchable
      placeholder="Country"
    />,
  );
  await fireEvent.press(ui.getByRole('button', { name: 'Country' }));
  await fireEvent.changeText(ui.getByLabelText('picker.search'), '  IS  ');
  await fireEvent.press(ui.getByRole('button', { name: 'Iceland' }));
  expect(onSelect).toHaveBeenCalledWith('IS');
  await fireEvent.press(ui.getByRole('button', { name: 'Country' }));
  await fireEvent.changeText(ui.getByLabelText('picker.search'), 'Armenia');
  expect(ui.getByRole('button', { name: 'Armenia' })).toBeTruthy();
  await fireEvent.changeText(ui.getByLabelText('picker.search'), 'zzzzzz');
  expect(ui.getByText('picker.noResults')).toBeTruthy();
  await fireEvent.press(ui.getByRole('button', { name: 'common.cancel' }));
  expect(onSelect).toHaveBeenCalledTimes(1);
});

it('reverse-geocodes through the API instead of a browser request to Nominatim', async () => {
  const address = { address: 'Main Street', countryCode: 'AM' };
  jest.mocked(apiFetch).mockResolvedValueOnce({ address });
  expect(await reverseGeocode(40, 44, 'en')).toEqual(address);
  expect(apiFetch).toHaveBeenCalledWith('/api/geo/reverse', {
    method: 'POST',
    body: { latitude: 40, longitude: 44, language: 'en' },
  });
  jest.mocked(apiFetch).mockRejectedValueOnce(new Error('Unavailable'));
  expect(await reverseGeocode(40, 44)).toBeNull();
});
