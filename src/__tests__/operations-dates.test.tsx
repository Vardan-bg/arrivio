import { fireEvent, render } from '@testing-library/react-native';
import { OperationsDateNavigator } from '@/components/operations-date-navigator';
import { operationsPreview } from '@/lib/operations-preview';
import { ms, nextDate, queueHistoryCoverage, validOperationsDate } from '@/lib/operations';
jest.mock('@/components/date-input', () => ({
  DateInput: ({
    value,
    onChange,
    accessibilityLabel,
  }: {
    value: string;
    onChange: (date: string) => void;
    accessibilityLabel: string;
  }) =>
    jest.requireActual('react').createElement(jest.requireActual('react-native').TextInput, {
      value,
      onChangeText: onChange,
      accessibilityLabel,
    }),
}));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));

it('navigates civil dates across DST, month and year boundaries', () => {
  expect(nextDate('2025-03-09', 1)).toBe('2025-03-10');
  expect(nextDate('2025-11-02', -1)).toBe('2025-11-01');
  expect(nextDate('2024-03-01', -1)).toBe('2024-02-29');
  expect(nextDate('2026-01-01', -1)).toBe('2025-12-31');
  expect(nextDate('0001-01-02', -1)).toBe('0001-01-01');
  expect(validOperationsDate('2025-02-29')).toBe(false);
  expect(validOperationsDate('2024-02-29')).toBe(true);
});
it('disables next on queue-local today and rejects future or invalid picker values', async () => {
  const change = jest.fn();
  const ui = await render(
    <OperationsDateNavigator date="2026-10-16" today="2026-10-16" onChange={change} />,
  );
  expect(ui.getByLabelText('operations.room.nextDay')).toBeDisabled();
  await fireEvent.press(ui.getByLabelText('operations.room.previousDay'));
  expect(change).toHaveBeenLastCalledWith('2026-10-15');
  await fireEvent.changeText(ui.getByLabelText('operations.room.selectDate'), '2026-10-17');
  await fireEvent.changeText(ui.getByLabelText('operations.room.selectDate'), '2026-02-30');
  expect(change).toHaveBeenCalledTimes(1);
  await fireEvent.changeText(ui.getByLabelText('operations.room.selectDate'), '2026-09-01');
  expect(change).toHaveBeenLastCalledWith('2026-09-01');
});
it('distinguishes empty reliable days from missing epochs, partial days and configuration gaps', () => {
  const model = operationsPreview('2026-10-15');
  model.events = [];
  const start = ms(model.coverageStart),
    end = ms(model.now);
  expect(queueHistoryCoverage(model, start, end, 'sample')).toBe('complete');
  expect(queueHistoryCoverage(model, ms(model.dayStart), end, 'sample')).toBe('partial');
  expect(queueHistoryCoverage(model, start - 86400000, start - 1, 'sample')).toBe('missing');
  const queue = model.config.find((row) => row.kind === 'queue')!;
  queue.effective_to = '2026-10-15T10:00:00+04:00';
  model.config.push({
    ...queue,
    effective_from: '2026-10-15T11:00:00+04:00',
    effective_to: null,
    data: { ...queue.data, name: 'Old recorded version', slot_duration: 12 },
  });
  expect(queueHistoryCoverage(model, start, end, 'sample')).toBe('partial');
  expect(
    queueHistoryCoverage(
      model,
      ms('2026-10-15T10:15:00+04:00'),
      ms('2026-10-15T10:45:00+04:00'),
      'sample',
    ),
  ).toBe('missing');
});
