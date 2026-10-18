import { fireEvent, render } from '@testing-library/react-native';
import { OperationsWaitingHeads, waitingHeadLayout } from '@/components/operations-waiting-heads';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));

it.each([
  [0, 100, 0, false],
  [5, 98, 5, false],
  [5, 70, 3, true],
  [5, 12, 0, true],
  [10000, 90, 4, true],
])(
  'fits %s waiting heads within %s px without unbounded artwork',
  (count, width, visible, overflow) => {
    expect(waitingHeadLayout(count, width)).toEqual({ visible, overflow });
  },
);

it('shows the exact number when it fits, otherwise a leading + and right-aligned heads', async () => {
  const ui = await render(<OperationsWaitingHeads assignmentId="banking" count={5} />);
  const group = ui.getByTestId('operations-waiting-heads-banking', { includeHiddenElements: true });
  await fireEvent(group, 'layout', { nativeEvent: { layout: { width: 98 } } });
  expect(ui.getAllByTestId('operations-cat-head', { includeHiddenElements: true })).toHaveLength(5);
  expect(
    ui.queryByTestId('operations-waiting-heads-more', { includeHiddenElements: true }),
  ).toBeNull();
  await fireEvent(group, 'layout', { nativeEvent: { layout: { width: 70 } } });
  expect(ui.getAllByTestId('operations-cat-head', { includeHiddenElements: true })).toHaveLength(3);
  const first = group.children[0];
  expect(typeof first === 'string' ? null : first.props.testID).toBe(
    'operations-waiting-heads-more',
  );
  expect(group.props.style.justifyContent).toBe('flex-end');
  await ui.rerender(<OperationsWaitingHeads assignmentId="banking" count={0} />);
  expect(ui.queryAllByTestId('operations-cat-head', { includeHiddenElements: true })).toHaveLength(
    0,
  );
  expect(
    ui.queryByTestId('operations-waiting-heads-more', { includeHiddenElements: true }),
  ).toBeNull();
});
