import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import { OperationsRoom } from '@/components/operations-room';
import { operationsPreview } from '@/lib/operations-preview';
import { assignmentColor, ms, summarize } from '@/lib/operations';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { useTheme } from '@/hooks/use-theme';
import { Colors } from '@/constants/theme';
import { operationTimelineTicks } from '@/components/operations-timeline';
import { ticketSignInk } from '@/components/operations-ticket-sign';
import { OperatorPressureChart } from '@/components/operator-pressure-chart';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: jest.fn(() => jest.requireActual('@/constants/theme').Colors.light),
}));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 1440, height: 1200, scale: 1, fontScale: 1 })),
}));
beforeEach(() => {
  jest.mocked(useTheme).mockReturnValue(Colors.light);
  jest
    .mocked(useWindowDimensions)
    .mockReturnValue({ width: 1440, height: 1200, scale: 1, fontScale: 1 });
});

it.each([
  [320, 740],
  [820, 1180],
  [1366, 1024],
])('fits category and operator summaries in compact rows at %s by %s', async (width, height) => {
  jest.mocked(useWindowDimensions).mockReturnValue({ width, height, scale: 1, fontScale: 1 });
  const model = operationsPreview('2026-10-15');
  const ui = await render(<OperationsRoom model={model} queueId="sample" />);
  const stats = summarize(model, ms(model.coverageStart), ms(model.now), 'sample')!;
  const banking = within(ui.getByTestId('operations-compact-category-banking'));
  expect(banking.getByText('Banking')).toBeTruthy();
  expect(banking.getByText('operations.room.compactWaiting')).toBeTruthy();
  const measured = stats.assignments.find((assignment) => assignment.id === 'banking')!;
  expect(
    within(banking.getByLabelText('operations.room.completed: ' + measured.completed)).getByText(
      String(measured.completed),
    ),
  ).toBeTruthy();
  expect(ui.queryByTestId('operations-queue-cats-banking')).toBeNull();
  expect(ui.queryByText('operations.room.sharedQueues')).toBeNull();
  expect(ui.queryByText('operations.room.professional')).toBeNull();
  expect(ui.queryAllByTestId('operations-cat-art', { includeHiddenElements: true })).toHaveLength(
    0,
  );
  expect(ui.queryAllByTestId('operations-dog-art', { includeHiddenElements: true })).toHaveLength(
    0,
  );
  expect(ui.getAllByTestId(/^operations-compact-operator-/)).toHaveLength(model.operators.length);
  const alex = within(ui.getByTestId('operations-compact-operator-alex'));
  expect(alex.getByText('Alex')).toBeTruthy();
  const count = stats.operators.find((op) => op.id === 'alex')!.completedParticipations;
  expect(
    within(alex.getByLabelText('operations.room.processedTitle')).getByText(String(count)),
  ).toBeTruthy();
  expect(alex.getByLabelText('operations.room.pressureFor')).toBeTruthy();
  expect(alex.queryByText('operations.room.pressureTitle')).toBeNull();
  await fireEvent.press(ui.getByRole('button', { name: 'Alex' }));
  expect(ui.getByRole('button', { name: 'Alex' }).props.accessibilityState.selected).toBe(true);
  expect(
    ui.getByTestId('operations-compact-category-banking').props.accessibilityState.selected,
  ).toBe(true);
  await fireEvent.press(ui.getByTestId('operations-compact-category-insurance'));
  expect(
    ui.getByTestId('operations-compact-category-insurance').props.accessibilityState.selected,
  ).toBe(true);
  await fireEvent.press(ui.getByText('operations.room.statistics'));
  expect(ui.getByText('operations.room.completed')).toBeTruthy();
});

it('keeps the same pressure evidence when resizing from desktop cards to compact rows', async () => {
  const model = operationsPreview('2026-10-15');
  const ui = await render(<OperationsRoom model={model} queueId="sample" />);
  const desktopPath = ui.getAllByTestId('operator-pressure-line', {
    includeHiddenElements: true,
  })[0].props.d;
  expect(ui.getByTestId('operations-queue-cats-banking')).toBeTruthy();
  jest
    .mocked(useWindowDimensions)
    .mockReturnValue({ width: 360, height: 800, scale: 1, fontScale: 1 });
  await ui.rerender(<OperationsRoom model={model} queueId="sample" />);
  expect(ui.queryByTestId('operations-queue-cats-banking')).toBeNull();
  const row = within(ui.getByTestId('operations-compact-operator-alex'));
  expect(row.getByTestId('operator-pressure-line', { includeHiddenElements: true }).props.d).toBe(
    desktopPath,
  );
});

it('marks unavailable pressure evidence in a compact chart without inventing a zero', async () => {
  const ui = await render(
    <OperatorPressureChart compact name="Alex" points={[]} from={0} to={100} clock={String} />,
  );
  expect(ui.getByLabelText('operations.room.pressureFor').props.accessibilityValue.text).toBe(
    'operations.room.pressureUnknown',
  );
  expect(ui.getByText('?')).toBeTruthy();
  expect(ui.queryByTestId('operator-pressure-line', { includeHiddenElements: true })).toBeNull();
});

it('keeps refresh and information accessible in the compact heading', async () => {
  jest
    .mocked(useWindowDimensions)
    .mockReturnValue({ width: 320, height: 740, scale: 1, fontScale: 1 });
  const refresh = jest.fn();
  const ui = await render(
    <OperationsRoom model={operationsPreview('2026-10-15')} queueId="sample" onRefresh={refresh} />,
  );
  await fireEvent.press(ui.getByRole('button', { name: 'operations.room.refresh' }));
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(ui.queryByText('operations.room.preview')).toBeNull();
  await fireEvent.press(ui.getByLabelText('operations.room.info'));
  expect(ui.getByText('operations.room.preview')).toBeTruthy();
});

it('keeps queue kitten space at the same height when populated or empty', async () => {
  const model = operationsPreview('2026-10-15');
  const ui = await render(<OperationsRoom model={model} queueId="sample" />);
  const populated = StyleSheet.flatten(ui.getByTestId('operations-queue-cats-banking').props.style);
  expect(populated.height).toBe(76);
  expect(ui.getByTestId('operations-queue-cats-banking').props.horizontal).toBe(true);
  const empty = { ...model, events: [], sessions: [] };
  await ui.rerender(<OperationsRoom model={empty} queueId="sample" />);
  expect(
    StyleSheet.flatten(ui.getByTestId('operations-queue-cats-banking').props.style).height,
  ).toBe(populated.height);
});

it.each([
  ['2025-03-09', '2025-03-09T05:00:00Z', '2025-03-10T04:00:00Z', '23:00'],
  ['2025-11-02', '2025-11-02T04:00:00Z', '2025-11-03T05:00:00Z', '25:00'],
])(
  'uses the entire %s operational day in the default range, including DST',
  async (date, dayStart, dayEnd, duration) => {
    const model = operationsPreview(date);
    Object.assign(model, {
      date,
      today: '2026-10-16',
      timezone: 'America/New_York',
      dayStart,
      dayEnd,
      coverageStart: dayStart,
      now: new Date(ms(dayEnd) - 1).toISOString(),
      events: [],
      sessions: [],
      shifts: [],
      availability: [],
      eligibility: [],
    });
    model.config = [
      {
        kind: 'queue',
        entity_id: 'sample',
        effective_from: dayStart,
        effective_to: null,
        data: { name: 'DST day', timezone: model.timezone, slot_duration: 15 },
      },
    ];
    const ui = await render(<OperationsRoom model={model} queueId="sample" />);
    await fireEvent.changeText(ui.getByLabelText('operations.room.precise'), '23:59');
    await fireEvent.press(ui.getByText('operations.room.go'));
    await fireEvent.press(ui.getByText('operations.room.statistics'));
    expect(ui.getByLabelText('operations.room.rangeDuration').props.value).toBe(duration);
    expect(ui.getByText('00:00 – 23:59')).toBeTruthy();
    expect(ui.queryByText('operations.room.noCoverage')).toBeNull();
    await fireEvent.press(ui.getByRole('button', { name: '00:00' }));
    await fireEvent.press(ui.getByText('operations.room.whatIf'));
    await fireEvent.changeText(ui.getByLabelText('operations.room.horizon'), '1500');
    expect(ui.getAllByText('00:00 — 00:00').length).toBeGreaterThan(0);
  },
);

it('uses a smaller automatic step for a short partial historical recording rather than ending immediately', async () => {
  const model = operationsPreview('2026-10-15');
  model.date = '2026-10-15';
  model.today = '2026-10-16';
  model.now = '2026-10-15T23:59:59.999+04:00';
  model.coverageStart = '2026-10-15T16:55:00+04:00';
  model.historyStatus = 'partial';
  model.config.find((row) => row.kind === 'queue')!.data.working_hours = {
    thu: { start: '09:00', end: '17:00' },
  };
  const ui = await render(<OperationsRoom model={model} queueId="sample" />);
  expect(ui.getByLabelText('operations.room.replayStep').props.value).toBe('1');
  jest.useFakeTimers();
  try {
    await fireEvent.press(ui.getByLabelText('operations.room.replay'));
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(ui.getByLabelText('operations.room.precise').props.value).toBe('16:56');
    expect(ui.getByLabelText('operations.room.pause')).toBeTruthy();
  } finally {
    await ui.unmount();
    jest.useRealTimers();
  }
});

it('replays a historical day through old duration versions and allows muted recorded positions', async () => {
  const model = operationsPreview('2026-10-15');
  model.date = '2026-10-15';
  model.today = '2026-10-16';
  model.now = '2026-10-15T23:59:59.999+04:00';
  const queue = model.config.find((row) => row.kind === 'queue')!;
  queue.data.slot_duration = 10;
  queue.effective_to = '2026-10-15T13:00:00+04:00';
  queue.data.working_hours = { thu: { start: '09:00', end: '17:00' } };
  model.config.push({
    ...queue,
    effective_from: queue.effective_to,
    effective_to: null,
    data: { ...queue.data, slot_duration: 12 },
  });
  const original = JSON.stringify(model);
  const ui = await render(<OperationsRoom model={model} queueId="sample" />);
  expect(ui.getByLabelText('operations.room.precise').props.value).toBe('08:00');
  expect(ui.queryByText('operations.room.live')).toBeNull();
  expect(ui.getByRole('button', { name: '12:50' })).not.toBeDisabled();
  await fireEvent.press(ui.getByRole('button', { name: '12:50' }));
  expect(ui.getByLabelText('operations.room.replayStep').props.value).toBe('10');
  jest.useFakeTimers();
  try {
    await fireEvent.press(ui.getByLabelText('operations.room.replay'));
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(ui.getByLabelText('operations.room.precise').props.value).toBe('13:00');
    expect(ui.getByLabelText('operations.room.replayStep').props.value).toBe('12');
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(ui.getByLabelText('operations.room.precise').props.value).toBe('13:12');
    await fireEvent.press(ui.getByLabelText('operations.room.pause'));
    await fireEvent.press(ui.getByRole('button', { name: '10:00' }));
    expect(ui.getByLabelText('operations.room.precise').props.value).toBe('10:00');
    await fireEvent.press(ui.getByText('operations.room.whatIf'));
    expect(ui.getByText('operations.room.readOnly')).toBeTruthy();
    expect(JSON.stringify(model)).toBe(original);
  } finally {
    await ui.unmount();
    jest.useRealTimers();
  }
});

it('exposes missing configuration without substituting current settings and can scrub out of a gap', async () => {
  const model = operationsPreview('2026-10-15');
  model.date = '2026-10-15';
  model.today = '2026-10-16';
  model.historyStatus = 'partial';
  const queue = model.config.find((row) => row.kind === 'queue')!;
  queue.effective_to = '2026-10-15T10:00:00+04:00';
  model.config.push({
    ...queue,
    effective_from: '2026-10-15T11:00:00+04:00',
    effective_to: null,
    data: { ...queue.data, name: 'Recovered recorded queue' },
  });
  const ui = await render(<OperationsRoom model={model} queueId="sample" />);
  expect(ui.getByText('operations.room.partialHistory')).toBeTruthy();
  expect(ui.getAllByLabelText('operations.room.missingTick')[0]).toBeDisabled();
  await fireEvent.changeText(ui.getByLabelText('operations.room.precise'), '10:30');
  await fireEvent.press(ui.getByText('operations.room.go'));
  expect(ui.getByText('operations.room.missingHistory')).toBeTruthy();
  expect(ui.queryByText('Recovered recorded queue')).toBeNull();
  await fireEvent.press(ui.getByRole('button', { name: '11:00' }));
  expect(ui.queryByText('operations.room.missingHistory')).toBeNull();
  expect(ui.getByText(/Recovered recorded queue/)).toBeTruthy();
});

it('keeps a reliably recorded empty day distinct from missing history', async () => {
  const model = operationsPreview('2026-10-15');
  model.date = '2026-10-15';
  model.today = '2026-10-16';
  model.historyStatus = 'complete';
  model.events = [];
  model.sessions = [];
  model.shifts = [];
  model.availability = [];
  const ui = await render(<OperationsRoom model={model} queueId="sample" />);
  expect(ui.queryByText('operations.room.missingHistory')).toBeNull();
  await fireEvent.changeText(ui.getByLabelText('operations.room.precise'), '16:30');
  await fireEvent.press(ui.getByText('operations.room.go'));
  await fireEvent.press(ui.getByText('operations.room.statistics'));
  expect(ui.getByText('operations.room.completed')).toBeTruthy();
  expect(ui.getAllByText('0').length).toBeGreaterThan(0);
  expect(ui.queryByText('operations.room.noCoverage')).toBeNull();
});

it('accepts an HH:mm duration for the statistics range and rejects invalid clock durations', async () => {
  const ui = await render(
    <OperationsRoom model={operationsPreview('2026-10-15')} queueId="sample" />,
  );
  await fireEvent.press(ui.getByText('operations.room.statistics'));
  const input = ui.getByLabelText('operations.room.rangeDuration');
  expect(input.props.value).toBe('24:00');
  await fireEvent.changeText(input, '01:30');
  expect(ui.getByText('15:00 – 16:30')).toBeTruthy();
  expect(ui.queryByText('operations.room.noCoverage')).toBeNull();
  for (const invalid of ['01:75', '00:00', '24:01', '90']) {
    await fireEvent.changeText(input, invalid);
    expect(ui.getByText('operations.room.noCoverage')).toBeTruthy();
  }
  await fireEvent.changeText(input, '00:45');
  expect(ui.getByText('15:45 – 16:30')).toBeTruthy();
});

it('replays available recorded moments but keeps future steps disabled', async () => {
  const model = operationsPreview('2026-10-15');
  model.now = '2026-10-15T08:05:00+04:00';
  const original = JSON.stringify(model);
  const ui = await render(<OperationsRoom model={model} queueId="sample" />);
  expect(ui.queryByText('operations.room.recordedThrough')).toBeNull();
  const future = ui.getAllByLabelText('operations.room.futureTick')[0];
  expect(future).toBeDisabled();
  await fireEvent.press(future);
  expect(ui.getByLabelText('operations.room.precise').props.value).toBe('08:05');
  await fireEvent.press(ui.getByRole('button', { name: '08:00' }));
  expect(ui.getByLabelText('operations.room.precise').props.value).toBe('08:00');
  jest.useFakeTimers();
  try {
    await fireEvent.press(ui.getByLabelText('operations.room.replay'));
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(ui.getByLabelText('operations.room.precise').props.value).toBe('08:05');
    expect(ui.queryByLabelText('operations.room.pause')).toBeNull();
    expect(JSON.stringify(model)).toBe(original);
  } finally {
    await ui.unmount();
    jest.useRealTimers();
  }
});

it('stops replay at closing and restarts from the beginning when pressed after closing', async () => {
  const model = operationsPreview('2026-10-15');
  model.now = '2026-10-15T23:00:00+04:00';
  model.config.find((row) => row.kind === 'queue')!.data.working_hours = {
    thu: { start: '09:00', end: '17:00' },
  };
  const ui = await render(<OperationsRoom model={model} queueId="sample" />);
  await fireEvent.press(ui.getByRole('button', { name: '16:45' }));
  expect(ui.getByLabelText('operations.room.precise').props.value).toBe('16:45');
  jest.useFakeTimers();
  try {
    await fireEvent.press(ui.getByLabelText('operations.room.replay'));
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(ui.getByLabelText('operations.room.precise').props.value).toBe('17:00');
    expect(ui.queryByLabelText('operations.room.pause')).toBeNull();
    await act(async () => {
      jest.advanceTimersByTime(2000);
    });
    expect(ui.getByLabelText('operations.room.precise').props.value).toBe('17:00');
    await fireEvent.press(ui.getByLabelText('operations.room.replay'));
    expect(ui.getByLabelText('operations.room.precise').props.value).toBe('08:00');
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(ui.getByLabelText('operations.room.precise').props.value).toBe('08:15');
  } finally {
    await ui.unmount();
    jest.useRealTimers();
  }
});

it('uses historical slot durations and preserves a partial slot at a configuration change and closing', () => {
  const start = 0,
    change = 63 * 60000,
    end = 100 * 60000;
  const ticks = operationTimelineTicks(start, end, 0, end, [
    { from: 0, to: change, minutes: 10 },
    { from: change, to: end, minutes: 12 },
  ]);
  expect(ticks.map((time) => time / 60000)).toEqual([
    0, 10, 20, 30, 40, 50, 60, 63, 75, 87, 99, 100,
  ]);
  expect(new Set(ticks).size).toBe(ticks.length);
});

it('hides details behind the information icon and renders time segments proportionally', async () => {
  const model = operationsPreview('2026-10-15');
  const queue = model.config.find((row) => row.kind === 'queue')!;
  queue.data.slot_duration = 10;
  queue.effective_to = '2026-10-15T13:00:00+04:00';
  queue.data.working_hours = { thu: { start: '09:00', end: '17:00' } };
  model.config.push({
    ...queue,
    effective_from: queue.effective_to,
    effective_to: null,
    data: { ...queue.data, slot_duration: 12 },
  });
  const ui = await render(<OperationsRoom model={model} queueId="sample" />);
  const details = ['sceneGuide', 'pastScheduledHelp', 'pressureHelp', 'topology'];
  for (const key of details) expect(ui.queryByText(`operations.room.${key}`)).toBeNull();
  expect(ui.queryByLabelText('operations.room.showClosed')).toBeNull();
  await fireEvent.press(ui.getByLabelText('operations.room.info'));
  expect(ui.getByLabelText('operations.room.info').props.accessibilityState.expanded).toBe(true);
  for (const key of details) expect(ui.getByText(`operations.room.${key}`)).toBeTruthy();
  expect(ui.getByLabelText('operations.room.showClosed')).toBeTruthy();
  await fireEvent.press(ui.getByLabelText('operations.room.info'));
  for (const key of details) expect(ui.queryByText(`operations.room.${key}`)).toBeNull();
  const timeline = within(ui.getByTestId('operations-timeline-dock'));
  const before = StyleSheet.flatten(timeline.getByRole('button', { name: '12:50' }).props.style);
  const after = StyleSheet.flatten(timeline.getByRole('button', { name: '13:00' }).props.style);
  expect(after.flex / before.flex).toBe(1.2);
  expect(timeline.getByRole('button', { name: '13:12' })).toBeTruthy();
});

it.each([
  { values: [0, 0], status: 'pressureOnTime' },
  { values: [0, 1], status: 'pressureRising' },
  { values: [2, 1], status: 'pressureRecovering' },
  { values: [1, 1], status: 'pressureRemaining' },
  { values: [1, 0], status: 'pressureOnTime' },
  { values: [0, null], status: 'pressureUnknown' },
  { values: [null, 1], status: 'pressureRemaining' },
  { values: [], status: 'pressureUnknown' },
])('shows $status from the chart endpoint $values', async ({ values, status }) => {
  const ui = await render(
    <OperatorPressureChart
      name="Alex"
      from={0}
      to={100}
      clock={String}
      points={values.map((slots, i) => ({ at: i * 100, slots }))}
    />,
  );
  expect(ui.getByText(`operations.room.${status}`)).toBeTruthy();
  expect(ui.getByLabelText('operations.room.pressureFor').props.accessibilityValue.text).toBe(
    `operations.room.${status}`,
  );
  expect(ui.queryByText('operations.room.pressureTop')).toBeNull();
});

it('opens Scene by default and ends charts at the configured closing without reading future service', async () => {
  const model = operationsPreview('2026-10-15');
  model.now = '2026-10-15T22:00:00+04:00';
  model.config.find((row) => row.kind === 'queue')!.data.working_hours = {
    thu: { start: '09:00', end: '17:00' },
  };
  const ui = await render(<OperationsRoom model={model} queueId="sample" />);
  expect(
    ui.getByRole('button', { name: 'operations.room.scene' }).props.accessibilityState.selected,
  ).toBe(true);
  const chart = within(ui.getAllByLabelText('operations.room.pressureFor')[0]);
  expect(chart.getByText('08:00')).toBeTruthy();
  expect(chart.getByText('17:00')).toBeTruthy();
  expect(chart.queryByText('22:00')).toBeNull();
  const timeline = within(ui.getByTestId('operations-timeline-dock'));
  expect(timeline.queryByRole('button', { name: '23:00' })).toBeNull();
  expect(timeline.queryByRole('button', { name: '22:00' })).toBeNull();
  expect(timeline.getByRole('button', { name: '17:00' })).toBeTruthy();
  await fireEvent.changeText(ui.getByLabelText('operations.room.precise'), '10:00');
  await fireEvent.press(ui.getByText('operations.room.go'));
  expect(
    within(ui.getAllByLabelText('operations.room.pressureFor')[0]).getByText('10:00'),
  ).toBeTruthy();
});

it('keeps the shared chart scale bounded and breaks the line at unknown history', async () => {
  const ui = await render(
    <OperatorPressureChart
      name="Alex"
      from={0}
      to={100}
      clock={String}
      points={[
        { at: 0, slots: 0 },
        { at: 25, slots: 10 },
        { at: 50, slots: null },
        { at: 75, slots: 1 },
        { at: 100, slots: 0 },
      ]}
    />,
  );
  const path = ui.getByTestId('operator-pressure-line', { includeHiddenElements: true }).props
    .d as string;
  expect(path.match(/M/g)).toHaveLength(2);
  expect(ui.getByLabelText('operations.room.pressureFor').props.accessibilityHint).toBeUndefined();
  expect(
    ui.getByTestId('operator-pressure-line', { includeHiddenElements: true }).props.stroke,
  ).toMatchObject({ type: 1, brushRef: expect.stringMatching(/^pressure/) });
  await ui.rerender(
    <OperatorPressureChart
      name="Alex"
      from={0}
      to={100}
      clock={String}
      points={[
        { at: 0, slots: 0 },
        { at: 25, slots: 3 },
        { at: 50, slots: null },
        { at: 75, slots: 1 },
        { at: 100, slots: 0 },
      ]}
    />,
  );
  expect(ui.getByTestId('operator-pressure-line', { includeHiddenElements: true }).props.d).toBe(
    path,
  );
});

it('follows historical slot-duration changes unless the replay step was manually overridden', async () => {
  const model = operationsPreview('2026-10-15');
  const queue = model.config.find((row) => row.kind === 'queue')!;
  queue.data.slot_duration = 10;
  queue.effective_to = '2026-10-15T13:00:00+04:00';
  model.config.push({
    ...queue,
    effective_from: queue.effective_to,
    effective_to: null,
    data: { ...queue.data, slot_duration: 12 },
  });
  const ui = await render(<OperationsRoom model={model} queueId="sample" />);
  expect(ui.getByLabelText('operations.room.replayStep').props.value).toBe('12');
  await fireEvent.changeText(ui.getByLabelText('operations.room.precise'), '10:00');
  await fireEvent.press(ui.getByText('operations.room.go'));
  expect(ui.getByLabelText('operations.room.replayStep').props.value).toBe('10');
  await fireEvent.changeText(ui.getByLabelText('operations.room.replayStep'), '7');
  await fireEvent.changeText(ui.getByLabelText('operations.room.precise'), '14:00');
  await fireEvent.press(ui.getByText('operations.room.go'));
  expect(ui.getByLabelText('operations.room.replayStep').props.value).toBe('7');
});

it('keeps completed title counts and shows pressure charts without the superseded load text', async () => {
  const model = operationsPreview('2026-10-15');
  const stats = summarize(model, ms(model.coverageStart), ms(model.now), 'sample')!;
  const ui = await render(<OperationsRoom model={model} queueId="sample" />);
  await fireEvent.press(ui.getByText('operations.room.scene'));
  expect(
    ui.getAllByTestId('operations-cat-art', { includeHiddenElements: true }).length,
  ).toBeGreaterThan(0);
  expect(ui.getAllByTestId('operations-dog-art', { includeHiddenElements: true })).toHaveLength(
    model.operators.length,
  );
  expect(ui.getByTestId('operations-processed-alex').props.children).toBe(
    String(stats.operators.find((operator) => operator.id === 'alex')!.completedParticipations),
  );
  expect(ui.getAllByText('operations.room.pressureTitle')).toHaveLength(3);
  expect(ui.queryByText('operations.room.pressureHelp')).toBeNull();
  await fireEvent.press(ui.getByLabelText('operations.room.info'));
  expect(ui.getByText('operations.room.pressureHelp')).toBeTruthy();
  expect(ui.queryByText('operations.room.waitingLoad')).toBeNull();
  expect(ui.queryByText('operations.room.cardOperatorWork')).toBeNull();
  await fireEvent.press(ui.getByText('operations.room.professional'));
  expect(ui.getByTestId('operations-processed-alex')).toBeTruthy();
  expect(ui.getAllByText('operations.room.pressureTitle')).toHaveLength(3);
  expect(ui.queryAllByTestId('operations-cat-art', { includeHiddenElements: true })).toHaveLength(
    0,
  );
  expect(ui.queryAllByTestId('operations-dog-art', { includeHiddenElements: true })).toHaveLength(
    0,
  );
});

it('replays one configured slot every half second and supports changing and pausing the step', async () => {
  const model = operationsPreview('2026-10-15');
  const original = JSON.stringify(model);
  const refresh = jest.fn();
  const ui = await render(<OperationsRoom model={model} queueId="sample" onRefresh={refresh} />);
  expect(ui.getByLabelText('operations.room.replayStep').props.value).toBe('15');
  expect(ui.queryByText('operations.room.replay')).toBeNull(); // accessible icon, no visible label
  expect(ui.queryByText('operations.room.futureLegend')).toBeNull();
  expect(ui.queryByText('operations.room.dueTickets')).toBeNull();
  await fireEvent.changeText(ui.getByLabelText('operations.room.precise'), '10:00');
  await fireEvent.press(ui.getByText('operations.room.go'));
  jest.useFakeTimers();
  try {
    await fireEvent.press(ui.getByRole('button', { name: 'operations.room.replay' }));
    await act(async () => {
      jest.advanceTimersByTime(499);
    });
    expect(ui.getByLabelText('operations.room.precise').props.value).toBe('10:00');
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(ui.getByLabelText('operations.room.precise').props.value).toBe('10:15');
    await fireEvent.press(ui.getByRole('button', { name: 'operations.room.pause' }));
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(ui.getByLabelText('operations.room.precise').props.value).toBe('10:15');
    await fireEvent.changeText(ui.getByLabelText('operations.room.replayStep'), '7');
    await fireEvent.press(ui.getByRole('button', { name: 'operations.room.replay' }));
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(ui.getByLabelText('operations.room.precise').props.value).toBe('10:22');
    await fireEvent.changeText(ui.getByLabelText('operations.room.replayStep'), '0');
    expect(ui.getByRole('button', { name: 'operations.room.replay' })).toBeDisabled();
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(ui.getByLabelText('operations.room.precise').props.value).toBe('10:22');
    expect(refresh).not.toHaveBeenCalled();
    expect(JSON.stringify(model)).toBe(original);
  } finally {
    await ui.unmount();
    jest.useRealTimers();
  }
});

it('aligns scrubber ticks to clean quarter hours without rounding real recording coverage', () => {
  const day = ms('2026-10-15T00:00:00+04:00');
  const start = day + (9 * 60 + 48) * 60000;
  const ticks = operationTimelineTicks(start, day + 13 * 3600000, day);
  expect(ticks[0]).toBe(day + 10 * 3600000);
  expect(ticks[1]).toBe(day + (10 * 60 + 15) * 60000);
  expect(ticks.every((time) => (time - day) % 900000 === 0)).toBe(true);
  expect(operationTimelineTicks(start, start + 1000, day)).toEqual([start]);
  const closing = day + (17 * 60 + 10) * 60000;
  const withClosing = operationTimelineTicks(start, closing, day, closing);
  expect(withClosing[withClosing.length - 1]).toBe(closing);
  expect(new Set(withClosing).size).toBe(withClosing.length);
});

it('uses at least 4.5:1 text contrast for assignment-colored ticket signs', () => {
  const luminance = (color: string) => {
    const [r, g, b] = [1, 3, 5]
      .map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const colors = new Set(Array.from({ length: 100 }, (_, i) => assignmentColor('assignment-' + i)));
  for (const color of colors) {
    const a = luminance(color),
      b = luminance(ticketSignInk(color));
    expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toBeGreaterThanOrEqual(4.5);
  }
});

it('shows clock marks for unresolved past appointments without assigning them to an operator', async () => {
  const model = operationsPreview('2026-10-15');
  const ticket = model.events.find((event) => event.ticket_id === 'sample-6')!;
  ticket.slot_start = '2026-10-15T10:00:00+04:00';
  ticket.slot_end = '2026-10-15T10:15:00+04:00';
  const ui = await render(<OperationsRoom model={model} queueId="sample" />);
  await fireEvent.press(ui.getByText('operations.room.scene'));
  expect(ui.getByLabelText('operations.room.pastScheduledTicket')).toBeTruthy();
  expect(ui.queryByText('operations.room.pastScheduledHelp')).toBeNull();
  await fireEvent.press(ui.getByLabelText('operations.room.info'));
  expect(ui.getByText('operations.room.pastScheduledHelp')).toBeTruthy();
  expect(ui.queryByText('operations.room.dueTickets')).toBeNull();
  const cats = within(ui.getByLabelText('Banking · 10')).getAllByTestId(/^operations-cat-/);
  expect(cats[0].props.testID).toBe('operations-cat-A07');
  expect(cats[cats.length - 1].props.testID).toBe('operations-cat-A06');
  expect(StyleSheet.flatten(cats[0].props.style).opacity).toBe(1);
  expect(StyleSheet.flatten(cats[cats.length - 1].props.style).opacity).toBe(0.5);
});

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
  await fireEvent.press(ui.getByText('operations.room.statistics'));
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
  await fireEvent.press(ui.getByText('operations.room.statistics'));
  expect(ui.getAllByText(/operations.room.participations/)).toHaveLength(3);
  const bars = ui.getAllByRole('progressbar');
  expect(bars[0].props.accessibilityValue.now).toBeGreaterThan(0);
  expect(bars[2].props.accessibilityValue.text).toBe('operations.room.unknown');
  await fireEvent.press(ui.getByText('operations.room.whatIf'));
  expect(ui.queryByLabelText('Alex · Insurance')).toBeNull();
  await fireEvent.press(ui.getAllByLabelText('operations.room.addAssignmentFor')[0]);
  await fireEvent.press(ui.getByLabelText('operations.room.addAssignmentTo'));
  expect(ui.getByLabelText('Alex · Insurance').props.accessibilityState.checked).toBe(true);
  expect(ui.queryByText('operations.room.hypotheticalAddition')).toBeNull();
  await fireEvent.press(ui.getByLabelText('Alex · Insurance'));
  expect(ui.queryByLabelText('Alex · Insurance')).toBeNull();
  expect(ui.queryByText('operations.room.allocationHelp')).toBeNull();
  await fireEvent.press(ui.getByLabelText('operations.room.info'));
  expect(ui.getByText('operations.room.allocationHelp')).toBeTruthy();
  expect(ui.getByText('operations.room.backlogByAssignment')).toBeTruthy();
  expect(JSON.stringify(model)).toBe(original);
});

it('uses the same historical instant for scene and statistics without API frame requests', async () => {
  const model = operationsPreview('2026-10-15');
  const refresh = jest.fn();
  const ui = await render(<OperationsRoom model={model} queueId="sample" onRefresh={refresh} />);
  await fireEvent.changeText(ui.getByLabelText('operations.room.precise'), '10:00'); // queue-local 10:00
  await fireEvent.press(ui.getByText('operations.room.go'));
  await fireEvent.press(ui.getByText('operations.room.scene'));
  expect(ui.getByLabelText('Banking · 11')).toBeTruthy();
  expect(ui.queryByLabelText('Sam')).toBeNull(); // eligibility begins at 11:30
  expect(refresh).not.toHaveBeenCalled();
  await fireEvent.press(ui.getByText('operations.room.refresh'));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
});

it('docks a compact timeline with always-visible time entry and edge labels', async () => {
  const ui = await render(
    <OperationsRoom model={operationsPreview('2026-10-15')} queueId="sample" />,
  );
  expect(ui.getByTestId('operations-timeline-dock')).toBeTruthy();
  expect(
    within(ui.getByTestId('operations-content')).queryByTestId('operations-timeline-dock'),
  ).toBeNull();
  expect(ui.queryByLabelText('operations.room.timelineControls')).toBeNull();
  expect(ui.queryByText('operations.room.coverage')).toBeNull();
  expect(ui.queryByText('operations.room.dayBoundary')).toBeNull();
  expect(ui.queryByText(/^[+−]\d+ min$/)).toBeNull();
  const axis = within(ui.getByTestId('operations-timeline-axis'));
  expect(axis.getByText('08:00')).toBeTruthy();
  expect(axis.getByText('24:00')).toBeTruthy();
  expect(axis.queryByText('operations.room.go')).toBeNull();
  const actions = within(ui.getByTestId('operations-timeline-actions'));
  expect(actions.getByRole('button', { name: 'operations.room.go' })).toBeTruthy();
  expect(actions.getByLabelText('operations.room.precise')).toBeTruthy();
  expect(actions.getByLabelText('operations.room.replayStep')).toBeTruthy();
  expect(actions.getByRole('button', { name: 'operations.room.replay' })).toBeTruthy();
  const timeline = within(ui.getByTestId('operations-timeline-dock'));
  expect(timeline.queryByText('operations.room.latest')).toBeNull();
  expect(timeline.queryByText('operations.room.live')).toBeNull();
  expect(ui.queryByText('operations.room.latest')).toBeNull();
  expect(ui.queryByText('operations.room.live')).toBeNull();
  expect(ui.queryByText('operations.room.jumpToEnd')).toBeNull();
});

it('preserves an entered historical minute when the live clock ticks before Go is pressed', async () => {
  const model = operationsPreview('2026-10-15');
  const now = ms(model.now);
  const ui = await render(<OperationsRoom model={model} queueId="sample" liveNow={now} />);
  await fireEvent.changeText(ui.getByLabelText('operations.room.precise'), '13:13');
  await ui.rerender(<OperationsRoom model={model} queueId="sample" liveNow={now + 15000} />);
  expect(ui.getByLabelText('operations.room.precise').props.value).toBe('13:13');
  await fireEvent.press(ui.getByText('operations.room.go'));
  expect(ui.getByLabelText('operations.room.precise').props.value).toBe('13:13');
});

it('uses a stable outline and a legible selected mode in dark theme', async () => {
  jest.mocked(useTheme).mockReturnValue(Colors.dark);
  const ui = await render(
    <OperationsRoom model={operationsPreview('2026-10-15')} queueId="sample" />,
  );
  await fireEvent.press(ui.getByText('operations.room.scene'));
  const before = StyleSheet.flatten(ui.getByLabelText('Banking · 10').props.style);
  await fireEvent.press(ui.getByLabelText('Banking · 10'));
  const selected = StyleSheet.flatten(ui.getByLabelText('Banking · 10').props.style);
  expect(selected.borderWidth).toBe(before.borderWidth);
  expect(selected.outlineWidth).toBe(2);
  expect(selected.outlineColor).toBe(Colors.dark.text);
  const mode = ui.getByRole('button', { name: 'operations.room.scene' });
  expect(StyleSheet.flatten(mode.props.style).backgroundColor).toBe(Colors.dark.text);
  expect(StyleSheet.flatten(ui.getByText('operations.room.scene').props.style).color).toBe(
    Colors.dark.background,
  );
  expect(ui.queryByText('operations.room.cardOperatorWork')).toBeNull();
});

it('labels aggregated waiting cats and keeps completed work separate from queue counts', async () => {
  const model = operationsPreview('2026-10-15');
  const waiting = model.events.find((e) => e.status === 'waiting')!;
  model.events.push(
    ...Array.from({ length: 7 }, (_, i) => ({ ...waiting, id: 100 + i, ticket_id: `extra-${i}` })),
  );
  const ui = await render(<OperationsRoom model={model} queueId="sample" />);
  await fireEvent.press(ui.getByText('operations.room.scene'));
  expect(ui.getByLabelText('Banking · 17')).toBeTruthy();
  expect(ui.getByText('operations.room.moreWaiting')).toBeTruthy();
  expect(ui.getAllByText('operations.room.cardAssignmentWork')).toHaveLength(2);
  expect(ui.queryByText('operations.room.sceneGuide')).toBeNull();
  await fireEvent.press(ui.getByLabelText('operations.room.info'));
  expect(ui.getByText('operations.room.sceneGuide')).toBeTruthy();
  expect(ui.queryByLabelText('operations.room.queueBarrier')).toBeNull();
});

it('moves a ticket from its shared waiting group into its recorded operator service in both display styles', async () => {
  const model = operationsPreview('2026-10-15');
  const ticket = model.events.find((e) => e.ticket_number === 'A06')!;
  const start = '2026-10-15T16:20:00+04:00';
  model.events.push({ ...ticket, id: 100, at: start, service_start: start, status: 'in_progress' });
  model.sessions.push({
    id: 'live-service',
    ticket_id: ticket.ticket_id,
    queue_id: 'sample',
    assignment_id: 'banking',
    operator_id: 'alex',
    started_at: start,
    ended_at: null,
    outcome: null,
    start_known: true,
  });
  const ui = await render(<OperationsRoom model={model} queueId="sample" />);
  await fireEvent.press(ui.getByText('operations.room.scene'));
  expect(ui.getByLabelText('Banking · 9')).toBeTruthy();
  expect(ui.getByLabelText('operations.room.nowServing · A06')).toBeTruthy();
  expect(ui.queryByText('operations.room.nowServing')).toBeNull();
  expect(ui.queryByText('operations.room.nowServing:')).toBeNull();
  const activity = within(ui.getByTestId('operations-operator-activity-alex'));
  expect(activity.getByTestId('operations-dog-art', { includeHiddenElements: true })).toBeTruthy();
  expect(activity.getByTestId('operations-cat-art', { includeHiddenElements: true })).toBeTruthy();
  expect(activity.getByTestId('operations-ticket-sign-A06')).toBeTruthy();
  expect(activity.getByTestId('operations-processed-alex')).toBeTruthy();
  expect(activity.queryByText('Alex')).toBeNull();
  expect(ui.getByTestId('operations-operator-name-alex').props.children).toBe('Alex');
  expect(
    StyleSheet.flatten(ui.getByTestId('operations-ticket-sign-A06').props.style).backgroundColor,
  ).toBe(assignmentColor('banking'));
  await fireEvent.press(ui.getByText('operations.room.professional'));
  expect(ui.getByLabelText('operations.room.nowServing · A06')).toBeTruthy();
});

it('keeps future bookings and derived closed tickets out of waiting cats without changing their stored evidence', async () => {
  const model = operationsPreview('2026-10-15');
  const ticket = model.events.find((e) => e.ticket_number === 'A06')!;
  ticket.slot_start = '2026-10-15T17:00:00+04:00';
  const stale = model.events.find((e) => e.ticket_number === 'A07')!;
  stale.ticket_created_at = '2026-10-14T10:00:00+04:00';
  const original = JSON.stringify(model);
  const ui = await render(<OperationsRoom model={model} queueId="sample" />);
  await fireEvent.press(ui.getByText('operations.room.scene'));
  expect(ui.getByLabelText('Banking · 8')).toBeTruthy();
  expect(ui.queryByText(/operations.room.derivedClosed.*1/)).toBeNull();
  await fireEvent.press(ui.getByLabelText('operations.room.info'));
  expect(ui.getAllByText(/operations.room.laterToday.*1/).length).toBeGreaterThan(0);
  expect(ui.getByText(/operations.room.derivedClosed.*1/)).toBeTruthy();
  expect(JSON.stringify(model)).toBe(original);
});

it('keeps an unsupported interval unknown', async () => {
  const model = operationsPreview('2026-10-15');
  const ui = await render(<OperationsRoom model={model} queueId="sample" />);
  await fireEvent.press(ui.getByText('operations.room.statistics'));
  await fireEvent.changeText(ui.getByLabelText('operations.room.rangeDuration'), 'invalid');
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
