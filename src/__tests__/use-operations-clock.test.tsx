import { act, render } from '@testing-library/react-native';
import { Text } from 'react-native';
import { useOperationsClock } from '@/hooks/use-operations-clock';
const now = '2026-10-15T10:00:00Z',
  end = '2026-10-15T20:00:00Z';
function Probe({
  server = now,
  dayEnd = end,
  receivedAt = 0,
}: {
  server?: string;
  dayEnd?: string;
  receivedAt?: number;
}) {
  return <Text>{String(useOperationsClock(server, dayEnd, receivedAt))}</Text>;
}
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());
it('advances by elapsed time despite a device wall-clock change', async () => {
  try {
    const ui = await render(<Probe />);
    expect(ui.getByText(String(Date.parse(now)))).toBeTruthy();
    jest.setSystemTime(new Date('2035-01-01'));
    await act(async () => {
      jest.advanceTimersByTime(15000);
    });
    expect(ui.getByText(String(Date.parse(now) + 15000))).toBeTruthy();
  } finally {
    jest.useRealTimers();
  }
});
it('stays within the operational day and resets to each new server observation', async () => {
  try {
    const ui = await render(<Probe server="2026-10-15T19:59:55Z" />);
    await act(async () => {
      jest.advanceTimersByTime(15000);
    });
    expect(ui.getByText(String(Date.parse(end) - 1))).toBeTruthy();
    await ui.rerender(
      <Probe server="2026-10-16T00:00:00Z" dayEnd="2026-10-16T20:00:00Z" receivedAt={15000} />,
    );
    expect(ui.getByText(String(Date.parse('2026-10-16T00:00:00Z')))).toBeTruthy();
  } finally {
    jest.useRealTimers();
  }
});
