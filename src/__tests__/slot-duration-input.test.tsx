import { fireEvent, render } from '@testing-library/react-native';
import { SlotDurationInput } from '@/components/slot-duration-input';
import { DEFAULT_SLOT_DURATION, validSlotDuration } from '@/lib/slot-duration';
import { getQueueModeConfig } from '@/lib/queue-modes';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));

it('shows the required default and allows direct input and bounded adjustments', async () => {
  const onChange = jest.fn();
  const ui = await render(<SlotDurationInput onChange={onChange} />);
  expect(DEFAULT_SLOT_DURATION).toBe(30);
  expect(ui.getByLabelText('queue.slotDuration').props.value).toBe('30');
  expect(ui.getByText(/queue.slotDurationRequired/)).toBeTruthy();
  await fireEvent.changeText(ui.getByLabelText('queue.slotDuration'), '12');
  expect(onChange).toHaveBeenLastCalledWith('12');
  await ui.rerender(<SlotDurationInput value="5" onChange={onChange} />);
  await fireEvent.press(ui.getByLabelText('queue.decreaseSlotDuration'));
  expect(onChange).toHaveBeenLastCalledWith('5');
  await fireEvent.press(ui.getByLabelText('queue.increaseSlotDuration'));
  expect(onChange).toHaveBeenLastCalledWith('10');
  await ui.rerender(<SlotDurationInput value="" onChange={onChange} />);
  expect(ui.getByText('queue.errSlotDuration')).toBeTruthy();
});

it('validates required whole-minute durations without rejecting existing 12-minute schedules', () => {
  for (const value of ['5', '12', '30', '60']) expect(validSlotDuration(value)).toBe(true);
  for (const value of ['', ' ', '0', '4', '-5', '5.5', '12abc', '1e2', 'Infinity']) {
    expect(validSlotDuration(value)).toBe(false);
  }
});

it('keeps service duration available for legacy walk-in queues without adding booking calendars', () => {
  expect(getQueueModeConfig('queue')).toMatchObject({ serviceDuration: true, slots: false });
  expect(getQueueModeConfig('booking')).toMatchObject({ serviceDuration: true, slots: true });
  expect(getQueueModeConfig('attendance')).toMatchObject({ serviceDuration: false, slots: false });
});
