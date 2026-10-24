import { fireEvent, render, waitFor } from '@testing-library/react-native';
import MonitorConsoleScreen from '@/app/[locale]/(app)/monitor/[id]/index';
import { getQueueById } from '@/lib/api/queues';
import { registerWalkin, verifyTicket } from '@/lib/api/tickets';
import { printReceipt } from '@/lib/print-receipt';
import { DEFAULT_PRINTING, getQueuePrinting } from '@/lib/ticket-printing';

const mockUser = { id: 'staff' };
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/contexts/auth', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  router: { push: jest.fn() },
  useLocalSearchParams: () => ({ id: 'q1' }),
  useFocusEffect: (cb: () => void) => jest.requireActual('react').useEffect(cb, [cb]),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
}));
jest.mock('@/hooks/use-queue-tickets-realtime', () => ({
  useQueueTicketsRealtime: () => ({ tickets: [] }),
}));
jest.mock('@/components/qr-scanner', () => ({
  QRScanner: ({ onScan }: { onScan: (value: string) => void }) => {
    const { Button } = jest.requireActual('react-native');
    return <Button title="Scan ticket" onPress={() => onScan('attndio://verify/q1/1234')} />;
  },
}));
jest.mock('@/components/attendance-staff-console', () => ({ AttendanceStaffConsole: () => null }));
jest.mock('@/components/queue-printing-settings', () => ({ QueuePrintingSettings: () => null }));
jest.mock('@/lib/api/queues', () => ({
  getQueueById: jest
    .fn()
    .mockResolvedValue({ id: 'q1', name: 'Clinic', mode: 'booking', monitor_auto_print: true }),
}));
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

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getQueueById).mockResolvedValue({
    id: 'q1',
    name: 'Clinic',
    mode: 'booking',
    monitor_auto_print: true,
    monitor_qr_scanner: true,
  } as never);
  jest.mocked(registerWalkin).mockResolvedValue({
    id: 'ticket1',
    ticket_number: 'A001',
    position: 1,
    created_at: '2026-10-21T10:00:00Z',
  } as never);
  jest.mocked(getQueuePrinting).mockResolvedValue({ ...DEFAULT_PRINTING, autoPrint: true });
  jest.mocked(printReceipt).mockResolvedValue();
});

it('prints an issued ticket and allows retry without issuing a second ticket', async () => {
  jest.mocked(printReceipt).mockRejectedValueOnce(new Error('Printer offline'));
  const ui = await render(<MonitorConsoleScreen />);
  await fireEvent.press(await ui.findByText('monitor.registerWalkin'));
  await fireEvent.press(ui.getByText('queue.join'));
  await ui.findByText('A001');
  await ui.findByText('queue.printing.printError');
  await fireEvent.press(ui.getByText('queue.printing.retry'));
  await waitFor(() => expect(printReceipt).toHaveBeenCalledTimes(2));
  expect(registerWalkin).toHaveBeenCalledTimes(1);
  // Walk-ins are anonymous: the ticket must not be attached to the monitor account.
  expect(registerWalkin).toHaveBeenCalledWith('q1', null, undefined);
  expect(printReceipt).toHaveBeenLastCalledWith(
    expect.objectContaining({ queueName: 'Clinic', number: 'A001' }),
    expect.anything(),
  );
});

it('keeps printer setup and navigation out of the main console', async () => {
  const ui = await render(<MonitorConsoleScreen />);
  await ui.findByText('queue.verify');
  expect(ui.queryByText('queue.printing.setupTitle')).toBeNull();
  expect(ui.queryByText('queue.printing.selectPrinter')).toBeNull();
  expect(ui.queryByText('queue.printing.chooseAndTest')).toBeNull();
});

it('hides setup and skips automatic printing when the queue disables it, even with old local settings', async () => {
  jest.mocked(getQueueById).mockResolvedValue({
    id: 'q1',
    name: 'Clinic',
    mode: 'booking',
    monitor_auto_print: false,
  } as never);
  const ui = await render(<MonitorConsoleScreen />);
  await fireEvent.press(await ui.findByText('monitor.registerWalkin'));
  expect(ui.queryByText('queue.printing.setupTitle')).toBeNull();
  await fireEvent.press(ui.getByText('queue.join'));
  await ui.findByText('A001');
  expect(printReceipt).not.toHaveBeenCalled();
  expect(ui.queryByText('queue.printing.printTicket')).toBeNull();
});

it('automatically prints after successful keypad verification and does not repeat a printed ticket', async () => {
  jest.mocked(verifyTicket).mockResolvedValue({
    valid: true,
    message: 'Verified',
    ticket: { id: 'booked', ticket_number: 'B123', position: 1 } as never,
  });
  const ui = await render(<MonitorConsoleScreen />);
  await ui.findByText('queue.verify');
  for (const key of ['1', '2', '3', '4']) await fireEvent.press(ui.getByText(key));
  await fireEvent.press(ui.getByText('queue.verify'));
  await waitFor(() => expect(printReceipt).toHaveBeenCalledTimes(1));
  expect(printReceipt).toHaveBeenCalledWith(
    expect.objectContaining({ number: 'B123' }),
    expect.anything(),
  );
  for (const key of ['1', '2', '3', '4']) await fireEvent.press(ui.getByText(key));
  await fireEvent.press(ui.getByText('queue.verify'));
  expect(printReceipt).toHaveBeenCalledTimes(1);
});

it('prints QR confirmations and retries printing without confirming the ticket again', async () => {
  jest.mocked(verifyTicket).mockResolvedValue({
    valid: true,
    message: 'Verified',
    ticket: { id: 'scanned', ticket_number: 'C123', position: 2 } as never,
  });
  jest.mocked(printReceipt).mockRejectedValueOnce(new Error('Offline'));
  const ui = await render(<MonitorConsoleScreen />);
  await fireEvent.press(await ui.findByText('monitor.scanQr'));
  await fireEvent.press(ui.getByText('Scan ticket'));
  await ui.findByText('queue.verifySuccess');
  await ui.findByText('queue.printing.printError');
  await fireEvent.press(ui.getByText('queue.printing.retry'));
  await waitFor(() => expect(printReceipt).toHaveBeenCalledTimes(2));
  expect(verifyTicket).toHaveBeenCalledTimes(1);
  expect(verifyTicket).toHaveBeenCalledWith('q1', '1234');
});

it('does not print after failed confirmation', async () => {
  jest.mocked(verifyTicket).mockResolvedValue({ valid: false, message: 'Expired' });
  const ui = await render(<MonitorConsoleScreen />);
  await fireEvent.press(await ui.findByText('monitor.scanQr'));
  await fireEvent.press(ui.getByText('Scan ticket'));
  await ui.findByText('queue.ticketExpired');
  expect(printReceipt).not.toHaveBeenCalled();
});

it.each([undefined, false])(
  'hides booking QR scanning unless enabled (setting=%s)',
  async (setting) => {
    jest.mocked(getQueueById).mockResolvedValue({
      id: 'q1',
      name: 'Clinic',
      mode: 'booking',
      monitor_qr_scanner: setting,
    } as never);
    const ui = await render(<MonitorConsoleScreen />);
    await ui.findByText('queue.verify');
    expect(ui.queryByText('monitor.scanQr')).toBeNull();
    expect(ui.getByText('1')).toBeTruthy();
  },
);
