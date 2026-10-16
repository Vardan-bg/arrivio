import { lhref } from '@/lib/i18n/href';
import { fireEvent, render } from '@testing-library/react-native';
import { View } from 'react-native';

import { PremiumButton, PremiumLabel } from '@/components/premium';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: { push: (...args: unknown[]) => mockPush(...args) },
  useRouter: () => ({ push: (...args: unknown[]) => mockPush(...args) }),
}));

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));

const FEATURES = `${lhref('')}/features`;

describe('premium controls', () => {
  beforeEach(() => mockPush.mockClear());

  it('runs the action when unlocked', async () => {
    const onPress = jest.fn();
    const { getByText } = await render(<PremiumButton title="Save alert" onPress={onPress} />);
    fireEvent.press(getByText('Save alert'));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('exposes separate action and feature-info targets in a wrapping queue header', async () => {
    const onPress = jest.fn();
    const ui = await render(
      <View style={{ width: 280, flexDirection: 'row', flexWrap: 'wrap' }}>
        <PremiumButton title="Operations Room" onPress={onPress} />
      </View>,
    );
    await fireEvent.press(ui.getByRole('button', { name: 'Operations Room' }));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();

    await fireEvent.press(ui.getByRole('button', { name: 'premium.tooltip' }));
    expect(mockPush).toHaveBeenCalledWith(FEATURES);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it.each([{ disabled: true }, { loading: true }])(
    'blocks the action while unavailable (%j), but keeps feature info accessible',
    async (props) => {
      const onPress = jest.fn();
      const ui = await render(<PremiumButton title="Operations Room" onPress={onPress} {...props} />);
      const action = ui.getByRole('button', { name: 'Operations Room' });
      expect(action).toBeDisabled();
      await fireEvent.press(action);
      expect(onPress).not.toHaveBeenCalled();
      await fireEvent.press(ui.getByRole('button', { name: 'premium.tooltip' }));
      expect(mockPush).toHaveBeenCalledWith(FEATURES);
    },
  );

  it('sends both locked targets to the supplied upgrade action', async () => {
    const onPress = jest.fn();
    const onLockedPress = jest.fn();
    const ui = await render(
      <PremiumButton title="Operations Room" onPress={onPress} onLockedPress={onLockedPress} locked />,
    );
    await fireEvent.press(ui.getByRole('button', { name: 'Operations Room' }));
    await fireEvent.press(ui.getByRole('button', { name: 'premium.tooltip' }));
    expect(onLockedPress).toHaveBeenCalledTimes(2);
    expect(onPress).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('is inert but routes to the features page when locked', async () => {
    const onPress = jest.fn();
    const { getByText } = await render(
      <PremiumButton title="Save alert" onPress={onPress} locked />,
    );
    fireEvent.press(getByText('Save alert'));
    expect(onPress).not.toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith(FEATURES);
  });

  it('PremiumLabel routes to the features page when locked', async () => {
    const { getByText } = await render(<PremiumLabel locked>Personal forecast</PremiumLabel>);
    fireEvent.press(getByText('Personal forecast'));
    expect(mockPush).toHaveBeenCalledWith(FEATURES);
  });
});
