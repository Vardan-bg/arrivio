import { render } from '@testing-library/react-native';

import { LanguageFlag } from '@/components/language-flag';

let mockImageProps: Record<string, unknown> | null = null;
jest.mock('expo-image', () => ({
  Image: (props: Record<string, unknown>) => {
    mockImageProps = props;
    return null;
  },
}));

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));

it('letterboxes a high-DPI flag source inside the fixed flag box', async () => {
  mockImageProps = null;
  await render(<LanguageFlag code="en" size={24} testID="flag-en" />);
  expect(mockImageProps).toMatchObject({
    contentFit: 'contain',
    alt: '',
    accessibilityLabel: '',
    accessible: false,
    testID: 'flag-en',
  });
  const props = mockImageProps as Record<string, unknown> | null;
  expect(props?.source).toEqual({ uri: 'https://flagcdn.com/w80/gb.png' });
  expect(props?.style).toEqual({ width: 24, height: 18 });
});

it('uses the emoji fallback when a language has no flag image', async () => {
  mockImageProps = null;
  const ui = await render(<LanguageFlag code="xx" flag="🏳️" size={20} />);
  expect(ui.getByText('🏳️')).toBeTruthy();
  expect(mockImageProps).toBeNull();
});
