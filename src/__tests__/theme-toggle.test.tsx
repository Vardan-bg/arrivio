import { fireEvent, render } from '@testing-library/react-native';

import { ThemeToggle } from '@/components/theme-toggle';

const mockSetPreference = jest.fn();
let mockScheme: 'light' | 'dark' = 'light';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/contexts/theme', () => ({
  useThemeContext: () => ({ scheme: mockScheme, setPreference: mockSetPreference }),
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => `translated:${key}` }),
}));

beforeEach(() => {
  mockScheme = 'light';
  mockSetPreference.mockClear();
});

it('switches a light guest to dark and labels the action', async () => {
  const view = await render(<ThemeToggle />);
  const toggle = view.getByTestId('header-theme-toggle');
  expect(toggle.props.accessibilityLabel).toBe('translated:common.themeToggleToDark');
  fireEvent.press(toggle);
  expect(mockSetPreference).toHaveBeenCalledWith('dark');
});

it('switches a dark guest back to light', async () => {
  mockScheme = 'dark';
  const view = await render(<ThemeToggle />);
  const toggle = view.getByTestId('header-theme-toggle');
  expect(toggle.props.accessibilityLabel).toBe('translated:common.themeToggleToLight');
  fireEvent.press(toggle);
  expect(mockSetPreference).toHaveBeenCalledWith('light');
});
