import { fireEvent, render, within } from '@testing-library/react-native';
import {
  OperationsWhatIf,
  scenarioTime,
  type OperationsScenarioDraft,
} from '@/components/operations-what-if';
import { operationsPreview } from '@/lib/operations-preview';
import { ms, simulate } from '@/lib/operations';
import { OperationsWorkloadComparison } from '@/components/operations-workload-comparison';
import { configurationFixture } from '../../backend/tests/fixtures/operations-configuration';
import { workloadFixture } from '../../backend/tests/fixtures/operations-workload';
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
const hour = (text: string) => ms(`2026-10-15T${text}:00+04:00`);
const props = (model = configurationFixture()) => ({
  model,
  queueId: 'sample',
  at: hour('11:00'),
  active: true,
  showInfo: false,
  onInterval: jest.fn(),
});

it('opens with the entire recorded working period and one automatic configuration, independent of cursor', async () => {
  const p = props();
  p.model.now = '2026-10-15T23:59:59.999+04:00';
  const original = JSON.stringify(p.model),
    onDraft = jest.fn(),
    ui = await render(<OperationsWhatIf {...p} at={hour('14:00')} onDraft={onDraft} />);
  expect(ui.getByLabelText('operations.scenario.start').props.value).toBe('08:00');
  expect(ui.getByLabelText('operations.scenario.end').props.value).toBe('17:00');
  expect(ui.getAllByTestId('scenario-change-sam')).toHaveLength(1);
  expect(ui.queryByTestId('scenario-action-sam')).toBeNull();
  expect(
    ui.getByRole('button', { name: 'operations.scenario.automaticConfiguration' }),
  ).toBeDisabled();
  const change = onDraft.mock.calls.at(-1)[0].changes[0];
  expect(change).toEqual({ operatorId: 'sam', assignmentIds: ['banking', 'insurance'] });
  expect(ui.queryByLabelText('operations.scenario.from')).toBeNull();
  expect(ui.queryByLabelText('operations.scenario.until')).toBeNull();
  expect(JSON.stringify(p.model)).toBe(original);
});
it('recalculates a manual category edit immediately and replaces it only when Choose automatically is pressed', async () => {
  const p = props(),
    onDraft = jest.fn(),
    ui = await render(<OperationsWhatIf {...p} onDraft={onDraft} />);
  const metric = () =>
    within(ui.getByTestId('scenario-metric-delay')).getByText(/operations.scenario.yours/).props
      .children;
  const automatic = metric();
  await fireEvent.press(ui.getByRole('checkbox', { name: 'Sam · Banking' }));
  expect(metric()).not.toEqual(automatic);
  expect(ui.queryByTestId('scenario-suggestion')).toBeNull();
  expect(ui.getByRole('checkbox', { name: 'Sam · Banking' }).props.accessibilityState.checked).toBe(
    false,
  );
  await ui.rerender(
    <OperationsWhatIf {...p} at={hour('15:00')} model={{ ...p.model }} onDraft={onDraft} />,
  );
  expect(ui.getByRole('checkbox', { name: 'Sam · Banking' }).props.accessibilityState.checked).toBe(
    false,
  );
  await fireEvent.press(
    ui.getByRole('button', { name: 'operations.scenario.chooseAutomatically' }),
  );
  expect(ui.getByRole('checkbox', { name: 'Sam · Banking' }).props.accessibilityState.checked).toBe(
    true,
  );
  expect(metric()).toEqual(automatic);
  expect(
    ui.getByRole('button', { name: 'operations.scenario.automaticConfiguration' }),
  ).toBeDisabled();
});
it('changes the evaluation range without searching again or moving operator work times', async () => {
  const p = props(),
    onDraft = jest.fn(),
    ui = await render(<OperationsWhatIf {...p} onDraft={onDraft} />);
  const before = onDraft.mock.calls.at(-1)[0].changes;
  await fireEvent.changeText(ui.getByLabelText('operations.scenario.start'), '11:00');
  await fireEvent.changeText(ui.getByLabelText('operations.scenario.end'), '12:00');
  expect(onDraft.mock.calls.at(-1)[0].changes).toEqual(before);
  expect(ui.queryByTestId('scenario-suggestion')).toBeNull();
  expect(
    ui.getByRole('button', { name: 'operations.scenario.chooseAutomatically' }),
  ).not.toBeDisabled();
  expect(ui.queryByLabelText('operations.scenario.from')).toBeNull();
  expect(ui.getByTestId('scenario-waiting-chart')).toBeTruthy();
});
it('shows only one weighted slot reference and keeps detailed duration evidence behind information', async () => {
  const p = props(),
    ui = await render(<OperationsWhatIf {...p} />);
  expect(ui.getByText('operations.scenario.slotReference')).toBeTruthy();
  expect(ui.queryByLabelText('operations.scenario.durations.settings')).toBeNull();
  expect(ui.queryByRole('radio')).toBeNull();
  expect(ui.queryByText('operations.scenario.durations.sample')).toBeNull();
  await ui.rerender(<OperationsWhatIf {...p} showInfo />);
  expect(ui.getAllByText(/operations.scenario.durations.sample/)).toHaveLength(2);
});
it('keeps an explicit empty Reset draft on remount; the automatic button can fill it again', async () => {
  const p = props(),
    onDraft = jest.fn(),
    first = await render(<OperationsWhatIf {...p} onDraft={onDraft} />);
  await fireEvent.press(first.getByText('operations.room.reset'));
  const savedDraft = onDraft.mock.calls.at(-1)[0];
  await first.unmount();
  const ui = await render(<OperationsWhatIf {...p} savedDraft={savedDraft} />);
  expect(ui.queryByTestId('scenario-change-sam')).toBeNull();
  await fireEvent.press(ui.getByText('operations.scenario.chooseAutomatically'));
  expect(ui.getByTestId('scenario-change-sam')).toBeTruthy();
});
it('does not manufacture an improvement when the automatic result is the recorded configuration', async () => {
  const p = props(operationsPreview('2026-10-15')),
    onDraft = jest.fn(),
    ui = await render(<OperationsWhatIf {...p} onDraft={onDraft} />);
  expect(ui.queryByText('operations.scenario.addChange')).toBeNull();
  const alexRow = within(ui.getByTestId('scenario-workload-alex'));
  expect(
    alexRow.getByRole('button', { name: 'Alex · operations.scenario.editCategories' }),
  ).toBeTruthy();
  await fireEvent.press(
    ui.getByRole('button', { name: 'Alex · operations.scenario.editCategories' }),
  );
  await fireEvent.press(ui.getByRole('checkbox', { name: 'Alex · Banking' }));
  expect(ui.getByTestId('scenario-change-alex')).toBeTruthy();
  await fireEvent.press(ui.getByText('operations.scenario.chooseAutomatically'));
  expect(ui.queryByTestId('scenario-change-alex')).toBeNull();
  expect(onDraft.mock.calls.at(-1)[0].changes).toEqual([]);
  expect(ui.getByText('operations.scenario.suggestion.no_improvement')).toBeTruthy();
});
it('shows unknown instead of a slot recommendation when category evidence is insufficient', async () => {
  const ui = await render(<OperationsWhatIf {...props(operationsPreview('2026-10-15'))} />);
  expect(ui.getByText('operations.scenario.slotUnknown')).toBeTruthy();
  expect(ui.queryByText('operations.scenario.slotReference')).toBeNull();
});
it('invalidates the recommendation after evidence changes without replacing its configuration', async () => {
  const p = props(),
    ui = await render(<OperationsWhatIf {...p} />);
  expect(ui.getByTestId('scenario-suggestion')).toBeTruthy();
  await ui.rerender(<OperationsWhatIf {...p} model={{ ...p.model, events: [], sessions: [] }} />);
  expect(ui.queryByTestId('scenario-suggestion')).toBeNull();
  expect(ui.getByTestId('scenario-change-sam')).toBeTruthy();
});
it('keeps invalid HH:mm typing visible and recovers without changing the allocation', async () => {
  const p = props(),
    ui = await render(<OperationsWhatIf {...p} />);
  await fireEvent.changeText(ui.getByLabelText('operations.scenario.start'), 'xx:yy');
  expect(ui.getByLabelText('operations.scenario.start').props.value).toBe('xx:yy');
  // The draft stays visible while the range keeps its last valid period, so
  // the scenario keeps rendering instead of collapsing into an inert NaN range.
  expect(ui.queryByText('operations.scenario.invalidRecordedPeriod')).toBeNull();
  expect(ui.getByTestId('scenario-waiting-chart')).toBeTruthy();
  await fireEvent.changeText(ui.getByLabelText('operations.scenario.start'), '09:00');
  expect(ui.queryByText('operations.scenario.invalidRecordedPeriod')).toBeNull();
  expect(ui.getByTestId('scenario-change-sam')).toBeTruthy();
});
it('keeps unknown active service unknown rather than asking the owner to invent a duration', async () => {
  const model = operationsPreview('2026-10-15');
  model.now = '2026-10-15T17:00:00+04:00';
  const e = {
    ...model.events[0],
    id: 1000,
    ticket_id: 'ongoing',
    status: 'in_progress',
    at: '2026-10-15T16:00:00+04:00',
    service_start: '2026-10-15T16:00:00+04:00',
  };
  model.events.push(e);
  model.sessions.push({
    id: 'ongoing',
    ticket_id: e.ticket_id,
    queue_id: 'sample',
    assignment_id: 'banking',
    operator_id: 'alex',
    started_at: e.at,
    ended_at: null,
    outcome: null,
  });
  const draft: OperationsScenarioDraft = {
    from: { text: '16:30', occurrence: 0 },
    to: { text: '17:00', occurrence: 0 },
    changes: [],
    filter: null,
  };
  const original = JSON.stringify(model),
    ui = await render(<OperationsWhatIf {...props(model)} savedDraft={draft} />);
  expect(ui.getByText('operations.room.ongoing_unknown')).toBeTruthy();
  expect(ui.queryByLabelText('operations.scenario.remaining')).toBeNull();
  expect(ui.queryByTestId('scenario-waiting-chart')).toBeNull();
  expect(JSON.stringify(model)).toBe(original);
});
it('resolves repeated DST hours, rejects skipped hours and preserves actual day length', () => {
  const m = operationsPreview('2025-11-02');
  Object.assign(m, {
    timezone: 'America/New_York',
    dayStart: '2025-11-02T04:00:00Z',
    dayEnd: '2025-11-03T05:00:00Z',
  });
  expect(
    scenarioTime({ text: '01:30', occurrence: 1 }, m) -
      scenarioTime({ text: '01:30', occurrence: 0 }, m),
  ).toBe(3600000);
  expect(scenarioTime({ text: '24:00', occurrence: 0 }, m) - ms(m.dayStart)).toBe(25 * 3600000);
  Object.assign(m, { dayStart: '2025-03-09T05:00:00Z', dayEnd: '2025-03-10T04:00:00Z' });
  expect(scenarioTime({ text: '02:30', occurrence: 0 }, m)).toBeNaN();
});

it('recommends on-time workload balancing and reports named people instead of zero waiting savings', async () => {
  const model = workloadFixture(),
    saved = JSON.stringify(model);
  const ui = await render(<OperationsWhatIf {...props(model)} />);
  expect(ui.getByText('operations.scenario.suggestion.balanced')).toBeTruthy();
  expect(ui.queryByText('operations.scenario.suggestion.balanceBenefit')).toBeNull();
  expect(ui.queryByText('operations.scenario.balancedResult')).toBeNull();
  expect(ui.queryByText('operations.scenario.suggestion.benefit')).toBeNull();
  expect(ui.getByText('operations.scenario.qualification')).toBeTruthy();
  expect(ui.queryByTestId('scenario-waiting-chart')).toBeNull();
  expect(ui.getByTestId('scenario-no-waiting')).toBeTruthy();
  expect(ui.getByTestId('scenario-workload-busy')).toBeTruthy();
  expect(ui.getByTestId('scenario-workload-spare')).toBeTruthy();
  expect(ui.getByTestId('scenario-slower-workload')).toBeTruthy();
  expect(within(ui.getByTestId('scenario-workload-busy')).getAllByText('80%')).toHaveLength(2);
  expect(
    within(ui.getByTestId('scenario-workload-spare')).getAllByTestId('scenario-change-spare'),
  ).toHaveLength(1);
  expect(ui.getByRole('checkbox', { name: 'Casey · a' }).props.accessibilityHint).toBe(
    'operations.scenario.categoryAdded',
  );
  expect(ui.queryByText('operations.scenario.categoryAdded')).toBeNull();
  await fireEvent.press(ui.getByRole('checkbox', { name: 'Casey · rare' }));
  expect(ui.getByRole('checkbox', { name: 'Casey · rare' }).props.accessibilityHint).toBe(
    'operations.scenario.categoryRemoved',
  );
  expect(ui.queryByText('operations.scenario.categoryRemoved')).toBeNull();
  expect(ui.getByRole('checkbox', { name: 'Casey · rare' }).props.accessibilityState.checked).toBe(
    false,
  );
  await fireEvent.press(ui.getByRole('checkbox', { name: 'Casey · rare' }));
  await fireEvent.press(ui.getByRole('checkbox', { name: 'Casey · a' }));
  expect(ui.queryByText('operations.scenario.suggestion.balanced')).toBeNull();
  expect(ui.queryByText('operations.scenario.balancedResult')).toBeNull();
  expect(JSON.stringify(model)).toBe(saved);
});

it('keeps missing recorded workload unknown instead of copying simulation into the actual column', async () => {
  const model = workloadFixture();
  const from = hour('09:00'),
    to = hour('12:00');
  const estimated = simulate(model, from, to, [], 'sample', {
    configuration: true,
    retrospective: true,
    recordedArrivals: true,
  })!;
  const ui = await render(
    <OperationsWorkloadComparison
      model={{ ...model, sessions: [] }}
      from={from}
      to={to}
      queueId="sample"
      before={estimated}
      after={estimated}
      slower={null}
      changed={false}
      showInfo={false}
    />,
  );
  const row = within(ui.getByTestId('scenario-workload-busy'));
  expect(row.getByText('—')).toBeTruthy();
  expect(row.getAllByText('80%')).toHaveLength(2);
});

it('allows another automatic search after evidence refresh without replacing a draft automatically', async () => {
  const p = props(operationsPreview('2026-10-15'));
  const ui = await render(<OperationsWhatIf {...p} />);
  expect(ui.getByText('operations.scenario.automaticConfiguration')).toBeDisabled();
  await ui.rerender(
    <OperationsWhatIf {...p} model={{ ...p.model, events: [...p.model.events] }} />,
  );
  expect(ui.getByText('operations.scenario.chooseAutomatically')).not.toBeDisabled();
  expect(ui.queryByTestId('scenario-change-alex')).toBeNull();
});
