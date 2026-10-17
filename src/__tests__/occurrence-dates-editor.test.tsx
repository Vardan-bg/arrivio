import { fireEvent, render } from '@testing-library/react-native';

import { OccurrenceDatesEditor } from '@/components/occurrence-dates-editor';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@react-native-community/datetimepicker', () => 'DateTimePicker');

describe('OccurrenceDatesEditor', () => {
  it('appends the default weekly recurrence after the anchor date', async () => {
    const onChange = jest.fn();
    const { getByText } = await render(
      <OccurrenceDatesEditor dates={['2026-11-03']} onChange={onChange} />,
    );

    fireEvent.press(getByText('attendance.dates.addRepeats'));

    expect(onChange).toHaveBeenCalledWith([
      '2026-11-03',
      '2026-11-10',
      '2026-11-17',
      '2026-11-24',
    ]);
  });

  it('removes only the tapped date', async () => {
    const onChange = jest.fn();
    const { getAllByLabelText } = await render(
      <OccurrenceDatesEditor dates={['2026-11-03', '2026-11-10']} onChange={onChange} />,
    );

    fireEvent.press(getAllByLabelText('attendance.dates.removeDate')[0]);

    expect(onChange).toHaveBeenCalledWith(['2026-11-10']);
  });

  it('adds a first date when the list is empty', async () => {
    const onChange = jest.fn();
    const { getByText } = await render(<OccurrenceDatesEditor dates={[]} onChange={onChange} />);

    fireEvent.press(getByText('attendance.dates.addDate'));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toHaveLength(1);
  });

  it('does not run a recurrence without an anchor date', async () => {
    const onChange = jest.fn();
    const { getByText } = await render(<OccurrenceDatesEditor dates={[]} onChange={onChange} />);

    fireEvent.press(getByText('attendance.dates.addRepeats'));

    expect(onChange).not.toHaveBeenCalled();
  });
});
