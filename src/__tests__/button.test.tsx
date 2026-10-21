import { fireEvent, render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import { Button } from '@/components/button';
import { Colors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

jest.mock('@/hooks/use-theme', () => ({ useTheme: jest.fn() }));

it('exposes button semantics and preserves an explicit choice role', async () => {
  jest.mocked(useTheme).mockReturnValue(Colors.light);
  const ui = await render(
    <>
      <Button title="Print" />
      <Button title="Blank badge" accessibilityRole="radio" aria-checked />
    </>,
  );
  expect(ui.getByRole('button', { name: 'Print' })).toBeTruthy();
  expect(ui.getByRole('radio', { name: 'Blank badge', checked: true })).toBeTruthy();
});

it('pairs an optional decorative action icon with its label and variant foreground', async () => {
  jest.mocked(useTheme).mockReturnValue(Colors.dark);
  const renderIcon = jest.fn((_props: { color: string; accessible: boolean }) => null);
  const ui = await render(
    <Button title="Add" icon={renderIcon as unknown as LucideIcon} variant="primary" />,
  );
  expect(renderIcon.mock.calls[0][0]).toMatchObject({
    color: Colors.dark.textOnPrimary,
    accessible: false,
  });
  expect(ui.getByText('Add')).toBeTruthy();
});

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) =>
  (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);

it.each(['light', 'dark'] as const)(
  'gives outlined %s actions visible borders and text on normal and pressed surfaces',
  async (scheme) => {
    const theme = Colors[scheme];
    jest.mocked(useTheme).mockReturnValue(theme);
    for (const surface of [
      theme.background,
      theme.backgroundElement,
      theme.backgroundSelected,
      theme.buttonPressedBackground,
    ]) {
      expect(contrast(theme.buttonBorder, surface)).toBeGreaterThanOrEqual(3);
      expect(contrast(theme.buttonText, surface)).toBeGreaterThanOrEqual(4.5);
    }
    const press = jest.fn();
    const ui = await render(
      <Button title="Action" variant="secondary" testID="action" onPress={press} />,
    );
    const style = () => StyleSheet.flatten(ui.getByTestId('action').props.style);
    expect(style()).toMatchObject({
      borderColor: theme.buttonBorder,
      backgroundColor: 'transparent',
    });
    expect(StyleSheet.flatten(ui.getByText('Action').props.style).color).toBe(theme.buttonText);
    await fireEvent(ui.getByTestId('action'), 'pressIn');
    expect(style().backgroundColor).toBe(theme.buttonPressedBackground);
    await fireEvent(ui.getByTestId('action'), 'pressOut');
    expect(style().backgroundColor).toBe('transparent');
    await fireEvent.press(ui.getByTestId('action'));
    expect(press).toHaveBeenCalledTimes(1);
  },
);

it.each(['primary', 'danger'] as const)(
  'preserves %s fill and foreground pairings',
  async (variant) => {
    jest.mocked(useTheme).mockReturnValue(Colors.dark);
    const theme = Colors.dark;
    const ui = await render(<Button title="Filled" variant={variant} testID="filled" />);
    expect(StyleSheet.flatten(ui.getByTestId('filled').props.style)).toMatchObject({
      backgroundColor: theme[variant],
      borderColor: 'transparent',
    });
    expect(StyleSheet.flatten(ui.getByText('Filled').props.style).color).toBe(
      variant === 'primary' ? theme.textOnPrimary : theme.textOnDanger,
    );
    await fireEvent(ui.getByTestId('filled'), 'pressIn');
    expect(StyleSheet.flatten(ui.getByTestId('filled').props.style).backgroundColor).toBe(
      variant === 'primary' ? theme.primaryPressed : theme.dangerPressed,
    );
  },
);

it('preserves disabled actions and explicit semantic overrides', async () => {
  jest.mocked(useTheme).mockReturnValue(Colors.light);
  const press = jest.fn();
  const ui = await render(
    <Button
      title="Premium"
      variant="secondary"
      testID="premium"
      disabled
      onPress={press}
      style={{ borderColor: Colors.light.premium }}
      textStyle={{ color: Colors.light.premium }}
    />,
  );
  expect(ui.getByTestId('premium')).toBeDisabled();
  await fireEvent.press(ui.getByTestId('premium'));
  expect(press).not.toHaveBeenCalled();
  expect(StyleSheet.flatten(ui.getByTestId('premium').props.style).borderColor).toBe(
    Colors.light.premium,
  );
  expect(StyleSheet.flatten(ui.getByText('Premium').props.style).color).toBe(Colors.light.premium);
});
