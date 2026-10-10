import { lhref } from '@/lib/i18n/href';
import { fireEvent, render } from '@testing-library/react-native';

import { PremiumButton, PremiumLabel } from '@/components/premium';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: { push: (...args: unknown[]) => mockPush(...args) },
  useRouter: () => ({ push: (...args: unknown[]) => mockPush(...args) }),
}));

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));

const FEATURES = `${lhref('')}/account/features`;

describe('premium controls', () => {
  beforeEach(() => mockPush.mockClear());

  it('runs the action when unlocked', async () => {
    const onPress = jest.fn();
    const { getByText } = await render(<PremiumButton title="Save alert" onPress={onPress} />);
    fireEvent.press(getByText('Save alert'));
    expect(onPress).toHaveBeenCalledTimes(1);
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
