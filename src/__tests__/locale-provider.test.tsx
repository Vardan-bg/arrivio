import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';

import { LocaleProvider, useLocale } from '@/contexts/locale';

let mockResolveStored!: (value: string | null) => void;

jest.mock('@/i18n', () => ({
  __esModule: true,
  supportedLanguages: ['en'],
  default: {
    language: 'en',
    changeLanguage: jest.fn(async () => {}),
    addResourceBundle: jest.fn(),
  },
}));
jest.mock('expo-localization', () => ({
  getLocales: () => [{ languageCode: 'ru' }],
}));
jest.mock('@/lib/storage', () => ({
  storage: {
    get: jest.fn(
      () =>
        new Promise<string | null>((resolve) => {
          mockResolveStored = resolve;
        }),
    ),
    set: jest.fn(async () => {}),
  },
}));
jest.mock('@/lib/i18n/runtime', () => ({
  ensureLocaleResources: jest.fn(async () => false),
  getPublishedLocaleCodes: jest.fn(async () => ['en', 'hi', 'ru']),
}));
jest.mock('@/lib/public/entities', () => ({
  listLanguages: jest.fn(async () => [
    {
      code: 'en',
      english_name: 'English',
      native_name: 'English',
      flag: '🇬🇧',
      rtl: false,
      sort_order: 1,
      enabled: true,
    },
    {
      code: 'hi',
      english_name: 'Hindi',
      native_name: 'हिन्दी',
      flag: '🇮🇳',
      rtl: false,
      sort_order: 2,
      enabled: true,
    },
    {
      code: 'ru',
      english_name: 'Russian',
      native_name: 'Русский',
      flag: '🇷🇺',
      rtl: false,
      sort_order: 3,
      enabled: true,
    },
  ]),
}));

function Probe() {
  const { locale, setLocale, isLocaleReady, isLocaleResolved } = useLocale();
  return (
    <>
      <Text testID="locale">{locale}</Text>
      <Text testID="ready">{String(isLocaleReady)}</Text>
      <Text testID="resolved">{String(isLocaleResolved)}</Text>
      <Pressable testID="choose-hi" onPress={() => setLocale('hi', { persist: true })} />
    </>
  );
}

it('does not let the delayed device/persisted resolution overwrite an explicit native choice', async () => {
  const view = await render(
    <LocaleProvider>
      <Probe />
    </LocaleProvider>,
  );
  await waitFor(() => expect(view.getByTestId('ready')).toHaveTextContent('true'));
  await fireEvent.press(view.getByTestId('choose-hi'));
  expect(view.getByTestId('locale')).toHaveTextContent('hi');

  await act(async () => {
    mockResolveStored('en');
    await Promise.resolve();
  });
  expect(view.getByTestId('locale')).toHaveTextContent('hi');
});

it('uses the device language when nothing is stored and no account preference exists', async () => {
  const view = await render(
    <LocaleProvider>
      <Probe />
    </LocaleProvider>,
  );
  await waitFor(() => expect(mockResolveStored).toBeDefined());
  await act(async () => {
    mockResolveStored(null);
    await Promise.resolve();
  });
  await waitFor(() => expect(view.getByTestId('resolved')).toHaveTextContent('true'));
  expect(view.getByTestId('locale')).toHaveTextContent('ru');
});

it('uses the account locale on a device without a stored choice', async () => {
  const view = await render(
    <LocaleProvider accountLocale="hi">
      <Probe />
    </LocaleProvider>,
  );
  await waitFor(() => expect(mockResolveStored).toBeDefined());
  await act(async () => {
    mockResolveStored(null);
    await Promise.resolve();
  });
  await waitFor(() => expect(view.getByTestId('locale')).toHaveTextContent('hi'));
});

it('prefers this device’s saved choice over the account locale', async () => {
  const view = await render(
    <LocaleProvider accountLocale="hi">
      <Probe />
    </LocaleProvider>,
  );
  await waitFor(() => expect(mockResolveStored).toBeDefined());
  await act(async () => {
    mockResolveStored('en');
    await Promise.resolve();
  });
  await waitFor(() => expect(view.getByTestId('locale')).toHaveTextContent('en'));
});
