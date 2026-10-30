import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import EditorialIndex from '@/app/[locale]/news/index';
import { listEditorial } from '@/lib/public/editorial';
import type { EditorialEvent } from '@/lib/editorial';

let mockLocale = 'en';
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ locale: mockLocale }),
}));
jest.mock('react-i18next', () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});
jest.mock('@/components/public/public-shell', () => ({
  PublicShell: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/components/editorial-card', () => {
  const makeElement = require('react').createElement;
  const { Text } = require('react-native');
  return {
    EditorialCard: ({ event }: { event: EditorialEvent }) =>
      makeElement(Text, null, event.id),
  };
});
jest.mock('@/components/button', () => {
  const makeElement = require('react').createElement;
  const { Pressable, Text } = require('react-native');
  return {
    Button: ({
      title,
      onPress,
      disabled,
      loading,
    }: {
      title: string;
      onPress: () => void;
      disabled?: boolean;
      loading?: boolean;
    }) =>
      makeElement(
        Pressable,
        {
          accessibilityRole: 'button',
          accessibilityState: { disabled: disabled || loading },
          disabled: disabled || loading,
          onPress,
        },
        makeElement(Text, null, title),
      ),
  };
});
jest.mock('@/components/themed-input', () => {
  const makeElement = require('react').createElement;
  const { TextInput } = require('react-native');
  return {
    ThemedInput: ({ label, ...props }: { label: string }) =>
      makeElement(TextInput, { ...props, accessibilityLabel: label }),
  };
});
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/components/seo-head', () => ({ SeoHead: () => null, SeoData: () => null }));
jest.mock('@/lib/seo/available-locales', () => ({ availableLocales: () => ['en', 'es'] }));
jest.mock('@/lib/seo/generator', () => ({ generateSeo: () => ({}) }));
jest.mock('@/lib/public/editorial', () => ({
  initialEditorialFeed: () => [],
  listEditorial: jest.fn(),
}));

function article(id: string): EditorialEvent {
  return {
    id,
    country_code: 'IN',
    category: 'culture',
    topic: 'culture',
    status: 'published',
    published_at: '2026-10-28T12:00:00Z',
    updated_at: '2026-10-28T12:00:00Z',
    facts: {
      title: id,
      description: '',
      country: 'IN',
      start: '2027-02-10',
      sourceUrl: 'https://example.org/source',
      officialUrl: 'https://example.org/source',
    },
    translations: { en: { title: id, sentences: ['A local cultural event.'] } },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockLocale = 'en';
});

it('searches and selects a country without Intl.DisplayNames on native', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(Intl, 'DisplayNames')!;
  Object.defineProperty(Intl, 'DisplayNames', { ...descriptor, value: undefined });
  jest.mocked(listEditorial).mockResolvedValue([]);
  try {
    const view = await render(<EditorialIndex />);
    await view.findByText('editorial.empty');
    await fireEvent.changeText(view.getByLabelText('editorial.country'), 'Armen');
    await fireEvent.press(view.getByRole('button', { name: 'Armenia' }));
    expect(view.getByLabelText('editorial.country').props.value).toBe('Armenia');
    await fireEvent.press(view.getByText('editorial.filter'));
    await waitFor(() =>
      expect(listEditorial).toHaveBeenLastCalledWith(
        expect.objectContaining({ country: 'AM' }),
      ),
    );
  } finally {
    Object.defineProperty(Intl, 'DisplayNames', descriptor);
  }
});

it.each(['filter', 'locale'])('ignores old pagination after the %s changes', async (change) => {
  let resolveOld!: (rows: EditorialEvent[]) => void;
  const pendingOld = new Promise<EditorialEvent[]>((resolve) => {
    resolveOld = resolve;
  });
  const first = Array.from({ length: 50 }, (_, index) => article(`A-${index}`));
  const second = Array.from({ length: 50 }, (_, index) => article(`B-${index}`));
  jest.mocked(listEditorial).mockImplementation(async (filters) => {
    if (filters?.offset) return pendingOld;
    return filters?.city === 'B city' || filters?.locale === 'es' ? second : first;
  });
  const view = await render(<EditorialIndex />);
  await view.findByText('A-0');
  await fireEvent.press(view.getByText('editorial.more'));
  await waitFor(() =>
    expect(listEditorial).toHaveBeenCalledWith(
      expect.objectContaining({ offset: 50, locale: 'en', city: '' }),
    ),
  );
  if (change === 'filter') {
    await fireEvent.changeText(view.getByLabelText('editorial.city'), 'B city');
    await fireEvent.press(view.getByText('editorial.filter'));
  } else {
    mockLocale = 'es';
    await view.rerender(<EditorialIndex />);
  }
  await view.findByText('B-0');
  expect(view.getByRole('button', { name: 'editorial.more' })).not.toBeDisabled();
  await act(async () => {
    resolveOld([article('A-stale')]);
  });
  expect(view.getByText('B-0')).toBeTruthy();
  expect(view.queryByText('A-0')).toBeNull();
  expect(view.queryByText('A-stale')).toBeNull();
});
