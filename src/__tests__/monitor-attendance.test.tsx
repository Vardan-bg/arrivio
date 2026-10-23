import { fireEvent, render, waitFor } from '@testing-library/react-native';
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
  } as never);
  const api = jest.requireMock('@/lib/api/attendance');
  api.getNextAttendanceOccurrence.mockResolvedValue(occurrence);
  api.getAttendanceRoster.mockResolvedValue({
    occurrence,
    registrations: [entry],
    counts: { going: 1, maybe: 0, checkedIn: 0 },
  });
  api.getAttendanceAnalytics.mockResolvedValue(null);
  api.checkInAttendance.mockResolvedValue({ registration: entry, duplicate: false });
  jest.mocked(getQueuePrinting).mockResolvedValue(DEFAULT_PRINTING);
  jest.mocked(printReceipt).mockResolvedValue();
});

it('shows attendance controls without booking tabs, keypad, services or ticket subscriptions', async () => {
  const ui = await render(<MonitorConsoleScreen />);
  await ui.findByText('Alice Morgan');
  expect(ui.getByText('attendance.scanQr')).toBeTruthy();
  expect(ui.getByPlaceholderText('attendance.recoveryCode')).toBeTruthy();
  expect(ui.queryByText('monitor.verifyQr')).toBeNull();
  expect(ui.queryByText('monitor.registerWalkin')).toBeNull();
  expect(ui.queryByText('queue.verify')).toBeNull();
  expect(ui.queryByText('1')).toBeNull();
  expect(getQueueAssignments).not.toHaveBeenCalled();
  expect(getOrgAssignments).not.toHaveBeenCalled();
  expect(useQueueTicketsRealtime).not.toHaveBeenCalledWith('q1');
});

it('redirects an attendance ticket-board URL to check-in without ticket subscriptions or call sounds', async () => {
  const ui = await render(<QueueMonitorScreen />);
  expect((await ui.findByTestId('redirect')).props.children).toMatch(/\/monitor\/q1$/);
  expect(useQueueTicketsRealtime).not.toHaveBeenCalledWith('q1');
  expect(supabase.channel).not.toHaveBeenCalled();
});

it('retains the ticket board and call subscription for booking mode', async () => {
  jest
    .mocked(getQueueById)
    .mockResolvedValue({ id: 'q1', name: 'Clinic', mode: 'booking' } as never);
  const ui = await render(<QueueMonitorScreen />);
  await ui.findByText('queue.ticketStatus.waiting');
  expect(ui.queryByTestId('redirect')).toBeNull();
  expect(useQueueTicketsRealtime).toHaveBeenCalledWith('q1');
  expect(supabase.channel).toHaveBeenCalledWith('calls:q1');
});

it.each(['qr', 'recovery'])(
  'checks in via %s and prints a named badge without ticket data or credentials',
  async (method) => {
    const ui = await render(<MonitorConsoleScreen />);
    await ui.findByText('Alice Morgan');
    if (method === 'qr') {
      await fireEvent.press(ui.getByText('attendance.scanQr'));
      await fireEvent.press(ui.getByText('Scan attendance'));
      expect(checkInAttendance).toHaveBeenCalledWith('date1', { qrSecret: 'private-pass' });
    } else {
      await fireEvent.changeText(ui.getByPlaceholderText('attendance.recoveryCode'), 'RECOVERY');
      await fireEvent.press(ui.getAllByText('attendance.checkIn')[0]);
      expect(checkInAttendance).toHaveBeenCalledWith('date1', { recoveryCode: 'RECOVERY' });
    }
    await ui.findByText('attendance.checkInSuccess');
    await waitFor(() => expect(printReceipt).toHaveBeenCalledTimes(1));
    const [badge, preferences] = jest.mocked(printReceipt).mock.calls[0];
    expect(badge).toEqual(
      expect.objectContaining({
        kind: 'badge',
        number: '',
        attendeeName: 'Alice Morgan',
        queueName: 'Conference',
      }),
    );
    const html = ticketReceiptHtml(badge, preferences);
    expect(html).toContain('Alice Morgan');
    expect(html).toContain('Conference');
    expect(html).toContain('@page{size:90mm 60mm');
    expect(html).not.toMatch(/private-pass|RECOVERY|private@example|ticketHeading|class="number"/);
    expect(verifyTicket).not.toHaveBeenCalled();
    expect(registerWalkin).not.toHaveBeenCalled();
  },
);

it.each(['Scan other event', 'Scan booking'])(
  'rejects %s without checking in or printing',
  async (scan) => {
    const ui = await render(<MonitorConsoleScreen />);
    await ui.findByText('Alice Morgan');
    await fireEvent.press(ui.getByText('attendance.scanQr'));
    await fireEvent.press(ui.getByText(scan));
    await ui.findByText('attendance.invalidQr');
    expect(checkInAttendance).not.toHaveBeenCalled();
    expect(printReceipt).not.toHaveBeenCalled();
  },
);

it('keeps manual named and blank badges available with automatic printing off', async () => {
  jest
    .mocked(getQueueById)
    .mockResolvedValue({
      id: 'q1',
      name: 'Conference',
      mode: 'attendance',
      monitor_auto_print: false,
    } as never);
  const ui = await render(<MonitorConsoleScreen />);
  await ui.findByText('Alice Morgan');
  await fireEvent.press(ui.getAllByText('attendance.checkIn')[1]);
  await ui.findByText('attendance.checkInSuccess');
  expect(printReceipt).not.toHaveBeenCalled();
  await fireEvent.press(ui.getByLabelText('queue.printing.printBadgeFor'));
  await waitFor(() => expect(printReceipt).toHaveBeenCalledTimes(1));
  expect(jest.mocked(printReceipt).mock.calls[0][0].attendeeName).toBe('Alice Morgan');
  await fireEvent.press(ui.getByText('queue.printing.blankBadge'));
  await waitFor(() => expect(printReceipt).toHaveBeenCalledTimes(2));
  expect(jest.mocked(printReceipt).mock.calls[1][0]).toEqual(
    expect.objectContaining({ kind: 'badge', attendeeName: '' }),
  );
});
