import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import MonitorConsoleScreen from '@/app/[locale]/(app)/monitor/[id]/index';
import QueueMonitorScreen from '@/app/[locale]/(app)/monitor/[id]/queue-monitor';
import { supabase } from '@/lib/supabase';
import { getQueueById } from '@/lib/api/queues';
import { getQueueAssignments, getOrgAssignments } from '@/lib/api/queue-assignments';
import { checkInAttendance } from '@/lib/api/attendance';
import { registerWalkin, verifyTicket } from '@/lib/api/tickets';
import { useQueueTicketsRealtime } from '@/hooks/use-queue-tickets-realtime';
import { printReceipt } from '@/lib/print-receipt';
import { DEFAULT_PRINTING, getQueuePrinting, ticketReceiptHtml } from '@/lib/ticket-printing';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  Redirect: ({ href }: { href: string }) => {
    const { Text } = jest.requireActual('react-native');
    return <Text testID="redirect">{href}</Text>;
  },
  useLocalSearchParams: () => ({ id: 'q1' }),
  useFocusEffect: (cb: () => void) => jest.requireActual('react').useEffect(cb, [cb]),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
}));
jest.mock('@/hooks/use-queue-tickets-realtime', () => ({
  useQueueTicketsRealtime: jest.fn(() => ({ tickets: [] })),
}));
jest.mock('@/hooks/use-attendance-realtime', () => ({ useAttendanceRealtime: () => {} }));
jest.mock('@/hooks/use-color-scheme', () => ({ useColorScheme: () => 'light' }));
jest.mock('@/lib/sound', () => ({ playCallSound: jest.fn() }));
jest.mock('@/lib/supabase', () => {
  const channel = { on: jest.fn().mockReturnThis(), subscribe: jest.fn().mockReturnThis() };
  return { supabase: { channel: jest.fn(() => channel), removeChannel: jest.fn() } };
});
jest.mock('@/components/queue-printing-settings', () => ({ QueuePrintingSettings: () => null }));
jest.mock('@/components/qr-scanner', () => ({
  QRScanner: ({ onScan }: { onScan: (value: string) => void }) => {
    const { Button, View } = jest.requireActual('react-native');
    return (
      <View>
        <Button
          title="Scan attendance"
          onPress={() => onScan('attndio://attendance/date1/private-pass')}
        />
        <Button
          title="Scan other event"
          onPress={() => onScan('attndio://attendance/other/private-pass')}
        />
        <Button title="Scan booking" onPress={() => onScan('attndio://verify/q1/1234')} />
      </View>
    );
  },
}));
jest.mock('@/lib/api/queues', () => ({ getQueueById: jest.fn() }));
jest.mock('@/lib/api/queue-assignments', () => ({
  getQueueAssignments: jest.fn().mockResolvedValue([]),
  getOrgAssignments: jest.fn().mockResolvedValue([]),
}));
jest.mock('@/lib/api/tickets', () => ({ registerWalkin: jest.fn(), verifyTicket: jest.fn() }));
jest.mock('@/lib/print-receipt', () => ({ printReceipt: jest.fn() }));
jest.mock('@/lib/ticket-printing', () => ({
  ...jest.requireActual('@/lib/ticket-printing'),
  getQueuePrinting: jest.fn(),
}));
jest.mock('@/lib/api/attendance', () => ({
  getNextAttendanceOccurrence: jest.fn(),
  getAttendanceRoster: jest.fn(),
  getAttendanceAnalytics: jest.fn(),
  checkInAttendance: jest.fn(),
  exportAttendanceRoster: jest.fn(),
  manualRegisterAttendance: jest.fn(),
  markAttendanceNoShow: jest.fn(),
  undoAttendanceCheckIn: jest.fn(),
}));

const occurrence = {
  id: 'date1',
  queueId: 'q1',
  queueName: 'Conference',
  startsAt: '2026-10-24T10:00:00Z',
};
const entry = {
  id: 'r1',
  guestName: null,
  firstName: 'Alice',
  lastName: 'Morgan',
  guestEmail: 'private@example.test',
  rsvpStatus: 'going',
  attendanceStatus: 'not_checked_in',
};
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getQueueById).mockResolvedValue({
    id: 'q1',
    name: 'Conference',
    organization_id: 'org1',
    mode: 'attendance',
    monitor_auto_print: true,
    monitor_qr_scanner: true,
  } as never);
  const api = jest.requireMock('@/lib/api/attendance');
  api.getNextAttendanceOccurrence.mockResolvedValue(occurrence);
  api.checkInAttendance.mockResolvedValue({
    registration: entry,
    duplicate: false,
    attendeeName: 'Alice Morgan',
  });
  jest.mocked(getQueuePrinting).mockResolvedValue(DEFAULT_PRINTING);
  jest.mocked(printReceipt).mockResolvedValue();
});
async function terminal() {
  const ui = await render(<MonitorConsoleScreen />);
  await ui.findByLabelText('attendance.recoveryCode');
  return ui;
}
it('shows only code entry and QR, without fetching the staff roster or tickets', async () => {
  const ui = await terminal();
  expect(ui.getByText('attendance.terminal.enterCode')).toBeTruthy();
  for (const label of [
    'attendance.exportRoster',
    'attendance.manualRegistration',
    'attendance.searchRoster',
    'attendance.rosterSummary',
    'queue.printing.blankBadge',
    'monitor.registerWalkin',
    'queue.verify',
  ])
    expect(ui.queryByText(label)).toBeNull();
  expect(ui.queryByText('Alice Morgan')).toBeNull();
  const api = jest.requireMock('@/lib/api/attendance');
  expect(api.getAttendanceRoster).not.toHaveBeenCalled();
  expect(api.getAttendanceAnalytics).not.toHaveBeenCalled();
  expect(getQueueAssignments).not.toHaveBeenCalled();
  expect(getOrgAssignments).not.toHaveBeenCalled();
  expect(useQueueTicketsRealtime).not.toHaveBeenCalledWith('q1');
});
it('supports touch code entry, delete and clear, and requires all eight characters', async () => {
  const ui = await terminal();
  expect(ui.getByRole('button', { name: 'attendance.checkIn' })).toBeDisabled();
  for (const key of 'ABCD2345') await fireEvent.press(ui.getByRole('button', { name: key }));
  expect(ui.getByLabelText('attendance.recoveryCode').props.value).toBe('ABCD2345');
  expect(ui.getByRole('button', { name: 'attendance.checkIn' })).not.toBeDisabled();
  await fireEvent.press(ui.getByText('attendance.terminal.delete'));
  expect(ui.getByLabelText('attendance.recoveryCode').props.value).toBe('ABCD234');
  await fireEvent.press(ui.getByText('attendance.terminal.clear'));
  expect(ui.getByLabelText('attendance.recoveryCode').props.value).toBe('');
  expect(checkInAttendance).not.toHaveBeenCalled();
});
it.each(['qr', 'recovery'])(
  'checks in via %s and prints a named badge without loading other attendees',
  async (method) => {
    const ui = await terminal();
    if (method === 'qr') {
      await fireEvent.press(ui.getByText('attendance.scanQr'));
      await fireEvent.press(ui.getByText('Scan attendance'));
      expect(checkInAttendance).toHaveBeenCalledWith('date1', { qrSecret: 'private-pass' });
    } else {
      await fireEvent.changeText(ui.getByLabelText('attendance.recoveryCode'), 'abcd2345');
      await fireEvent.press(ui.getByText('attendance.checkIn'));
      expect(checkInAttendance).toHaveBeenCalledWith('date1', { recoveryCode: 'ABCD2345' });
    }
    await ui.findByText('Alice Morgan');
    await waitFor(() => expect(printReceipt).toHaveBeenCalledTimes(1));
    const [badge, prefs] = jest.mocked(printReceipt).mock.calls[0];
    expect(badge).toEqual(
      expect.objectContaining({
        kind: 'badge',
        number: '',
        attendeeName: 'Alice Morgan',
        queueName: 'Conference',
      }),
    );
    const html = ticketReceiptHtml(badge, prefs);
    expect(html).toContain('Alice Morgan');
    expect(html).toContain('Conference');
    expect(html).not.toMatch(/private-pass|ABCD2345|private@example|class="number"/);
    expect(jest.requireMock('@/lib/api/attendance').getAttendanceRoster).not.toHaveBeenCalled();
    expect(verifyTicket).not.toHaveBeenCalled();
    expect(registerWalkin).not.toHaveBeenCalled();
    await fireEvent.press(ui.getByText('attendance.terminal.next'));
    await ui.findByLabelText('attendance.recoveryCode');
    expect(ui.queryByText('Alice Morgan')).toBeNull();
    expect(ui.getByLabelText('attendance.recoveryCode').props.value).toBe('');
  },
);
it.each(['Scan other event', 'Scan booking'])(
  'rejects %s without admission or printing',
  async (scan) => {
    const ui = await terminal();
    await fireEvent.press(ui.getByText('attendance.scanQr'));
    await fireEvent.press(ui.getByText(scan));
    await ui.findByText('attendance.invalidQr');
    expect(checkInAttendance).not.toHaveBeenCalled();
    expect(printReceipt).not.toHaveBeenCalled();
  },
);
it('does not automatically reprint a duplicate admission but permits an explicit badge', async () => {
  jest.mocked(checkInAttendance).mockResolvedValueOnce({
    registration: entry,
    duplicate: true,
    attendeeName: 'Alice Morgan',
  } as never);
  const ui = await terminal();
  await fireEvent.changeText(ui.getByLabelText('attendance.recoveryCode'), 'ABCD2345');
  await fireEvent.press(ui.getByText('attendance.checkIn'));
  await ui.findByText('attendance.duplicateCheckIn');
  expect(printReceipt).not.toHaveBeenCalled();
  await fireEvent.press(ui.getByText('queue.printing.printBadge'));
  await waitFor(() => expect(printReceipt).toHaveBeenCalledTimes(1));
});
it('retries only printing after a print failure and preserves the recorded check-in', async () => {
  jest.mocked(printReceipt).mockRejectedValueOnce(new Error('Offline'));
  const ui = await terminal();
  await fireEvent.changeText(ui.getByLabelText('attendance.recoveryCode'), 'ABCD2345');
  await fireEvent.press(ui.getByText('attendance.checkIn'));
  await ui.findByText('attendance.terminal.printFailed');
  expect(ui.getByText('Alice Morgan')).toBeTruthy();
  await fireEvent.press(ui.getByText('queue.printing.retry'));
  await waitFor(() => expect(printReceipt).toHaveBeenCalledTimes(2));
  expect(checkInAttendance).toHaveBeenCalledTimes(1);
});
it('keeps manual printing available when the owner disables automatic printing', async () => {
  jest.mocked(getQueueById).mockResolvedValue({
    id: 'q1',
    name: 'Conference',
    mode: 'attendance',
    monitor_auto_print: false,
  } as never);
  const ui = await terminal();
  await fireEvent.changeText(ui.getByLabelText('attendance.recoveryCode'), 'ABCD2345');
  await fireEvent.press(ui.getByText('attendance.checkIn'));
  await ui.findByText('Alice Morgan');
  expect(printReceipt).not.toHaveBeenCalled();
  await fireEvent.press(ui.getByText('queue.printing.printBadge'));
  await waitFor(() => expect(printReceipt).toHaveBeenCalledTimes(1));
});
it('clears the attendee and code after 30 idle seconds', async () => {
  jest.useFakeTimers();
  try {
    const ui = await terminal();
    await fireEvent.changeText(ui.getByLabelText('attendance.recoveryCode'), 'ABCD2345');
    await fireEvent.press(ui.getByText('attendance.checkIn'));
    await ui.findByText('attendance.terminal.badgeSent');
    await act(async () => {
      jest.advanceTimersByTime(30_000);
    });
    await ui.findByLabelText('attendance.recoveryCode');
    expect(ui.queryByText('Alice Morgan')).toBeNull();
    expect(ui.getByLabelText('attendance.recoveryCode').props.value).toBe('');
  } finally {
    jest.useRealTimers();
  }
});

it('keeps a failed admission on code entry and never prints', async () => {
  jest.mocked(checkInAttendance).mockRejectedValueOnce(new Error('Invalid'));
  const ui = await terminal();
  await fireEvent.changeText(ui.getByLabelText('attendance.recoveryCode'), 'ABCD2345');
  await fireEvent.press(ui.getByText('attendance.checkIn'));
  await ui.findByText('attendance.terminal.codeFailed');
  expect(ui.queryByText('Alice Morgan')).toBeNull();
  expect(printReceipt).not.toHaveBeenCalled();
});
it('redirects the attendance ticket-board URL without subscribing to calls', async () => {
  const ui = await render(<QueueMonitorScreen />);
  expect((await ui.findByTestId('redirect')).props.children).toMatch(/\/monitor\/q1$/);
  expect(useQueueTicketsRealtime).not.toHaveBeenCalledWith('q1');
  expect(supabase.channel).not.toHaveBeenCalled();
});
it('retains the ticket board and call subscription for booking', async () => {
  jest
    .mocked(getQueueById)
    .mockResolvedValue({ id: 'q1', name: 'Clinic', mode: 'booking' } as never);
  const ui = await render(<QueueMonitorScreen />);
  await ui.findByText('queue.ticketStatus.waiting');
  expect(ui.queryByTestId('redirect')).toBeNull();
  expect(useQueueTicketsRealtime).toHaveBeenCalledWith('q1');
  expect(supabase.channel).toHaveBeenCalledWith('calls:q1');
});

it.each([undefined, false])('hides QR scanning unless enabled (setting=%s)', async (setting) => {
  jest.mocked(getQueueById).mockResolvedValue({
    id: 'q1',
    name: 'Conference',
    mode: 'attendance',
    monitor_qr_scanner: setting,
  } as never);
  const ui = await terminal();
  expect(ui.queryByText('attendance.scanQr')).toBeNull();
  expect(ui.queryByText('attendance.terminal.codeHint')).toBeNull();
  expect(ui.getByText('attendance.terminal.codeOnlyHint')).toBeTruthy();
  await fireEvent.changeText(ui.getByLabelText('attendance.recoveryCode'), 'ABCD2345');
  await fireEvent.press(ui.getByText('attendance.checkIn'));
  await waitFor(() =>
    expect(checkInAttendance).toHaveBeenCalledWith('date1', { recoveryCode: 'ABCD2345' }),
  );
});
