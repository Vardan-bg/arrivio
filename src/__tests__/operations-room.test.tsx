import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { OperationsRoom } from '@/components/operations-room';
import { operationsPreview } from '@/lib/operations-preview';
import { ms, summarize } from '@/lib/operations';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));

it('uses measured statistics and an explicit sample label across the three modes', async () => {
  const model = operationsPreview('2026-10-15');
  const stats = summarize(model, ms(model.coverageStart), ms(model.now), 'sample')!;
  expect(stats).toMatchObject({
    completed: 4,
    cancelled: 1,
    serviceMinutes: 80,
    averageMinutes: 20,
    medianMinutes: 20,
  });
  const ui = await render(<OperationsRoom model={model} queueId="sample" sample />);
  expect(ui.getByText('operations.room.sample')).toBeTruthy();
  expect(ui.getByText('80')).toBeTruthy();
  await fireEvent.press(ui.getByText('operations.room.scene'));
  expect(ui.getByLabelText('Banking · 10')).toBeTruthy();
  expect(ui.getByLabelText('Insurance · 8')).toBeTruthy();
  await fireEvent.press(ui.getByLabelText('Banking · 10'));
  expect(ui.getByLabelText('Alex').props.accessibilityState.selected).toBe(true);
  expect(ui.getByLabelText('Maria').props.accessibilityState.selected).toBe(true);
  expect(ui.getByLabelText('Sam').props.accessibilityState.selected).toBe(false);
});

it('changes simulated availability without mutating the actual timeline', async () => {
  const model = operationsPreview('2026-10-15');
  const original = JSON.stringify(model);
  const ui = await render(<OperationsRoom model={model} queueId="sample" sample />);
  await fireEvent.press(ui.getByText('operations.room.whatIf'));
  expect(ui.getAllByText('90')).toHaveLength(2);
  await fireEvent.press(ui.getAllByText('operations.room.makeUnavailable')[1]);
  expect(ui.getByText('150')).toBeTruthy();
  expect(ui.getByText('90')).toBeTruthy();
  expect(JSON.stringify(model)).toBe(original);
  await fireEvent.press(ui.getByText('operations.room.reset'));
  expect(ui.getAllByText('90')).toHaveLength(2);
});

it('shows measured completed participation and offers membership-scoped hypothetical additions', async () => {
  const model = operationsPreview('2026-10-15');
  model.config.push({
    entity_id: 'membership-alex',
    kind: 'membership',
    effective_from: model.coverageStart,
    effective_to: null,
    data: { queueId: 'sample', operator_id: 'alex', status: 'active' },
  });
  const original = JSON.stringify(model);
  const ui = await render(<OperationsRoom model={model} queueId="sample" />);
  expect(ui.getAllByText(/operations.room.participations/)).toHaveLength(3);
  const bars = ui.getAllByRole('progressbar');
  expect(bars[0].props.accessibilityValue.now).toBeGreaterThan(0);
  expect(bars[2].props.accessibilityValue.text).toBe('operations.room.unknown');
  await fireEvent.press(ui.getByText('operations.room.whatIf'));
  const added = ui.getByLabelText('Alex · Insurance');
  expect(added.props.accessibilityState.checked).toBe(false);
  await fireEvent.press(added);
  expect(ui.getByLabelText('Alex · Insurance').props.accessibilityState.checked).toBe(true);
  expect(ui.getByText('operations.room.allocationHelp')).toBeTruthy();
  expect(ui.getByText('operations.room.backlogByAssignment')).toBeTruthy();
  expect(JSON.stringify(model)).toBe(original);
});

it('uses the same historical instant for scene and statistics without API frame requests', async () => {
  const model = operationsPreview('2026-10-15');
  const refresh = jest.fn();
  const ui = await render(<OperationsRoom model={model} queueId="sample" onRefresh={refresh} />);
  await fireEvent.changeText(ui.getByLabelText('operations.room.precise'), '600'); // queue-local 10:00
  await fireEvent.press(ui.getByText('operations.room.go'));
  await fireEvent.press(ui.getByText('operations.room.scene'));
  expect(ui.getByLabelText('Banking · 11')).toBeTruthy();
  expect(ui.queryByLabelText('Sam')).toBeNull(); // eligibility begins at 11:30
  expect(refresh).not.toHaveBeenCalled();
  await fireEvent.press(ui.getByText('operations.room.live'));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
});

it('keeps an unsupported interval unknown', async () => {
  const model = operationsPreview('2026-10-15');
  const ui = await render(<OperationsRoom model={model} queueId="sample" />);
  await fireEvent.changeText(ui.getByLabelText('operations.room.lastMinutes'), 'invalid');
  expect(ui.getByText('operations.room.noCoverage')).toBeTruthy();
  expect(ui.queryByText('operations.room.completed')).toBeNull();
});
it('applies availability changes to a future interval without changing baseline demand', async () => {
  const model = operationsPreview('2026-10-15');
  const original = JSON.stringify(model);
  const ui = await render(<OperationsRoom model={model} queueId="sample" />);
  await fireEvent.press(ui.getByText('operations.room.whatIf'));
  await fireEvent.changeText(ui.getByLabelText('operations.room.delayChanges'), '30');
  await fireEvent.press(ui.getAllByText('operations.room.makeUnavailable')[1]);
  expect(ui.getByText('120')).toBeTruthy();
  expect(ui.getByText('90')).toBeTruthy();
  expect(JSON.stringify(model)).toBe(original);
  await fireEvent.changeText(ui.getByLabelText('operations.room.delayChanges'), 'bad');
  expect(ui.getByText('operations.room.invalidWindow')).toBeTruthy();
});
