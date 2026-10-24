import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { AttendanceStaffConsole } from '@/components/attendance-staff-console';
import { DEFAULT_PRINTING, getQueuePrinting } from '@/lib/ticket-printing';
import { printReceipt } from '@/lib/print-receipt';
import { getQueueById } from '@/lib/api/queues';
import { checkInAttendance } from '@/lib/api/attendance';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('expo-router', () => ({
  useFocusEffect: (cb: () => void) => jest.requireActual('react').useEffect(cb, [cb]),
}));
jest.mock('@/hooks/use-attendance-realtime', () => ({ useAttendanceRealtime: () => {} }));
jest.mock('@/components/qr-scanner', () => ({ QRScanner: () => null }));
jest.mock('@/components/queue-printing-settings', () => ({ QueuePrintingSettings: () => null }));
jest.mock('@/lib/api/queues', () => ({ getQueueById: jest.fn() }));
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
  startsAt: '2026-10-21T10:00:00Z',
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
  jest.mocked(getQueueById).mockResolvedValue({ monitor_auto_print: true } as never);
  const api = jest.requireMock('@/lib/api/attendance');
  api.getNextAttendanceOccurrence.mockResolvedValue(occurrence);
  api.getAttendanceRoster.mockResolvedValue({
    occurrence,
    registrations: [entry],
    counts: { going: 1, maybe: 0, checkedIn: 0 },
  });
  api.getAttendanceAnalytics.mockResolvedValue(null);
  api.checkInAttendance.mockResolvedValue({ registration: entry, duplicate: false });
  jest.mocked(getQueuePrinting).mockResolvedValue({ ...DEFAULT_PRINTING, autoPrint: true });
  jest.mocked(printReceipt).mockResolvedValue();
});

async function checkIn(monitor = false) {
  const ui = await render(<AttendanceStaffConsole queueId="q1" monitor={monitor} />);
  await ui.findByText('Alice Morgan');
  await fireEvent.press(ui.getAllByText('attendance.checkIn').at(-1)!);
  return ui;
}

it('automatically prints a named badge only after a successful new check-in', async () => {
  await checkIn();
  await waitFor(() => expect(printReceipt).toHaveBeenCalledTimes(1));
  expect(printReceipt).toHaveBeenCalledWith(
    expect.objectContaining({
      kind: 'badge',
      attendeeName: 'Alice Morgan',
      queueName: 'Conference',
    }),
    expect.anything(),
  );
  expect(JSON.stringify(jest.mocked(printReceipt).mock.calls)).not.toContain(
    'private@example.test',
  );
});

it('hides device setup from the monitor roster', async () => {
  const ui = await render(<AttendanceStaffConsole queueId="q1" monitor />);
  await ui.findByText('Alice Morgan');
  expect(ui.queryByText('queue.printing.title')).toBeNull();
  expect(ui.queryByText('queue.printing.test')).toBeNull();
});

it.each([false, true])(
  'does not print for duplicate or failed check-in (monitor=%s)',
  async (monitor) => {
    jest
      .mocked(checkInAttendance)
      .mockResolvedValueOnce({ registration: entry, duplicate: true } as never);
    const ui = await checkIn(monitor);
    await ui.findByText('attendance.duplicateCheckIn');
    expect(printReceipt).not.toHaveBeenCalled();
    jest.mocked(checkInAttendance).mockRejectedValueOnce(new Error('Capacity reached'));
    await fireEvent.press(ui.getAllByText('attendance.checkIn').at(-1)!);
    await ui.findByText('Capacity reached');
    expect(printReceipt).not.toHaveBeenCalled();
  },
);

it.each([false, true])(
  'keeps check-in intact and offers badge retry (monitor=%s)',
  async (monitor) => {
    jest.mocked(printReceipt).mockRejectedValueOnce(new Error('Printer offline'));
    const ui = await checkIn(monitor);
    await ui.findByText('queue.printing.printError');
    expect(ui.getByText('attendance.checkInSuccess')).toBeTruthy();
    await fireEvent.press(ui.getByText('queue.printing.retry'));
    await waitFor(() => expect(printReceipt).toHaveBeenCalledTimes(2));
    expect(checkInAttendance).toHaveBeenCalledTimes(1);
    await fireEvent.press(ui.getByText('queue.printing.blankBadge'));
    await waitFor(() => expect(printReceipt).toHaveBeenCalledTimes(3));
    expect(jest.mocked(printReceipt).mock.calls[2][0].attendeeName).toBe('');
  },
);

it('keeps operator scanning available when the entrance scanner setting is off', async () => {
  jest.mocked(getQueueById).mockResolvedValue({ monitor_qr_scanner: false } as never);
  const ui = await render(<AttendanceStaffConsole queueId="q1" />);
  await ui.findByText('Alice Morgan');
  expect(ui.getByRole('button', { name: 'attendance.scanQr' })).not.toBeDisabled();
});
