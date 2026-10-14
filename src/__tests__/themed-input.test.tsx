import { fireEvent, render, waitFor } from '@testing-library/react-native';

import { ThemedInput } from '@/components/themed-input';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock('lucide-react-native', () => ({ Eye: () => null, EyeOff: () => null }));

describe('ThemedInput password visibility', () => {
  it('reveals while held and hides on release', async () => {
    const { getByPlaceholderText, getByLabelText } = await render(
      <ThemedInput placeholder="Password" secureTextEntry value="" onChangeText={() => {}} />,
    );

    const toggle = getByLabelText('auth.showPassword');
    expect(getByPlaceholderText('Password').props.secureTextEntry).toBe(true);

    fireEvent(toggle, 'pressIn');
    await waitFor(() =>
      expect(getByPlaceholderText('Password').props.secureTextEntry).toBe(false),
    );

    fireEvent(toggle, 'pressOut');
    await waitFor(() =>
      expect(getByPlaceholderText('Password').props.secureTextEntry).toBe(true),
    );
  });

  it('renders no visibility toggle for non-secure inputs', async () => {
    const { queryByLabelText } = await render(
      <ThemedInput placeholder="Email" value="" onChangeText={() => {}} />,
    );

    expect(queryByLabelText('auth.showPassword')).toBeNull();
  });
});
