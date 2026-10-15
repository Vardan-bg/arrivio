import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import { OperationsRoom } from '@/components/operations-room';
import { operationsPreview } from '@/lib/operations-preview';
import { assignmentColor, ms, summarize, operatorLoadColor } from '@/lib/operations';
import { StyleSheet } from 'react-native';
import { useTheme } from '@/hooks/use-theme';
import { Colors } from '@/constants/theme';
import { operationTimelineTicks } from '@/components/operations-timeline';
import { ticketSignInk } from '@/components/operations-ticket-sign';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: jest.fn(() => jest.requireActual('@/constants/theme').Colors.light),
}));
beforeEach(() => jest.mocked(useTheme).mockReturnValue(Colors.light));

it('puts recorded completed counts before puppies and shows relative shared demand separately', async () => {
  const model = operationsPreview('2026-10-15');
  const stats = summarize(model, ms(model.coverageStart), ms(model.now), 'sample')!;
  const ui = await render(<OperationsRoom model={model} queueId="sample" />);
  await fireEvent.press(ui.getByText('operations.room.scene'));
  expect(ui.getByTestId('operations-processed-alex').props.children).toBe(
    String(stats.operators.find((operator) => operator.id === 'alex')!.completedParticipations),
  );
  expect(StyleSheet.flatten(ui.getByTestId('operations-load-maria').props.style).width).toBe(
    '100%',
  );
  expect(
    StyleSheet.flatten(ui.getByTestId('operations-load-alex').props.style).backgroundColor,
  ).toBe(operatorLoadColor(0));
  expect(ui.getByText('operations.room.currentLoadHelp')).toBeTruthy();
  expect(ui.getAllByText('operations.room.waitingLoad')).toHaveLength(3);
  await fireEvent.press(ui.getByText('operations.room.professional'));
  expect(ui.getByTestId('operations-processed-alex')).toBeTruthy();
  expect(ui.getByTestId('operations-load-alex')).toBeTruthy();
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
  await fireEvent.press(ui.getByLabelText('operations.room.timelineControls'));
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
  expect(ui.queryByLabelText('Alex · Insurance')).toBeNull();
  await fireEvent.press(ui.getAllByLabelText('operations.room.addAssignmentFor')[0]);
  await fireEvent.press(ui.getByLabelText('operations.room.addAssignmentTo'));
  expect(ui.getByLabelText('Alex · Insurance').props.accessibilityState.checked).toBe(true);
  expect(ui.queryByText('operations.room.hypotheticalAddition')).toBeNull();
  await fireEvent.press(ui.getByLabelText('Alex · Insurance'));
  expect(ui.queryByLabelText('Alex · Insurance')).toBeNull();
  expect(ui.getByText('operations.room.allocationHelp')).toBeTruthy();
  expect(ui.getByText('operations.room.backlogByAssignment')).toBeTruthy();
  expect(JSON.stringify(model)).toBe(original);
});

it('uses the same historical instant for scene and statistics without API frame requests', async () => {
  const model = operationsPreview('2026-10-15');
  const refresh = jest.fn();
  const ui = await render(<OperationsRoom model={model} queueId="sample" onRefresh={refresh} />);
  await fireEvent.press(ui.getByLabelText('operations.room.timelineControls'));
  await fireEvent.changeText(ui.getByLabelText('operations.room.precise'), '10:00'); // queue-local 10:00
  await fireEvent.press(ui.getByText('operations.room.go'));
  await fireEvent.press(ui.getByText('operations.room.scene'));
  expect(ui.getByLabelText('Banking · 11')).toBeTruthy();
  expect(ui.queryByLabelText('Sam')).toBeNull(); // eligibility begins at 11:30
  expect(refresh).not.toHaveBeenCalled();
  await fireEvent.press(ui.getByText('operations.room.live'));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
});

it('docks the timeline outside scrolling content and makes precise controls expandable', async () => {
  const ui = await render(
    <OperationsRoom model={operationsPreview('2026-10-15')} queueId="sample" />,
  );
  expect(ui.getByTestId('operations-timeline-dock')).toBeTruthy();
  expect(
    within(ui.getByTestId('operations-content')).queryByTestId('operations-timeline-dock'),
  ).toBeNull();
  expect(ui.queryByLabelText('operations.room.precise')).toBeNull();
  await fireEvent.press(ui.getByLabelText('operations.room.timelineControls'));
  expect(ui.getByLabelText('operations.room.precise')).toBeTruthy();
});

it('preserves an entered historical minute when the live clock ticks before Go is pressed', async () => {
  const model = operationsPreview('2026-10-15');
  const now = ms(model.now);
  const ui = await render(<OperationsRoom model={model} queueId="sample" liveNow={now} />);
  await fireEvent.press(ui.getByLabelText('operations.room.timelineControls'));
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
  expect(ui.getAllByText(/operations.room.cardOperatorWork/)).toHaveLength(3);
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
  expect(ui.getAllByText(/operations.room.laterToday.*1/).length).toBeGreaterThan(0);
  expect(ui.getByText(/operations.room.derivedClosed.*1/)).toBeTruthy();
  expect(JSON.stringify(model)).toBe(original);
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
