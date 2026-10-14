import { fireEvent, render } from '@testing-library/react-native';

import { fitColumns } from '@/components/record-grid';
import { ViewModeToggle } from '@/components/view-mode-toggle';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));

describe('fitColumns', () => {
  it('fits tiles of at least minItemWidth, capped at maxColumns', () => {
    expect(fitColumns(330, 100, 10, 4)).toBe(3);
    expect(fitColumns(120, 100, 10, 4)).toBe(1);
    expect(fitColumns(2000, 100, 10, 4)).toBe(4);
    expect(fitColumns(0, 100, 10, 4)).toBe(1);
  });
});

describe('ViewModeToggle', () => {
  it('reports the tapped layout', async () => {
    const onChange = jest.fn();
    const { getByLabelText } = await render(<ViewModeToggle value="list" onChange={onChange} />);

    fireEvent.press(getByLabelText('viewMode.grid'));

    expect(onChange).toHaveBeenCalledWith('grid');
  });
});
