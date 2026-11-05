import { fireEvent, render } from '@testing-library/react-native';
import DeviceScreen from '@/app/[locale]/device';
import {
  deviceCheckIn,
  deviceWalkIn,
  getDeviceSnapshot,
  startDevicePairing,
} from '@/lib/api/queue-devices';
import { printReceipt } from '@/lib/print-receipt';
import { getToken } from '@/lib/token-store';
let mockParams = {};
jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (cb: () => void) => jest.requireActual('react').useEffect(cb, [cb]),
}));
jest.mock('@/components/no-index-head', () => ({ NoIndexHead: () => null }));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
}));
jest.mock('@/lib/device-session-store', () => ({
  deviceSessionStore: { get: jest.fn().mockResolvedValue('opaque-device-token'), set: jest.fn() },
  devicePrintPreference: { get: jest.fn().mockReturnValue(false), set: jest.fn() },
}));
jest.mock('@/lib/api/tickets', () => ({ verifyTicket: jest.fn(), registerWalkin: jest.fn() }));
jest.mock('@/lib/api/queues', () => ({ getQueueById: jest.fn() }));
jest.mock('@/lib/sound', () => ({ playCallSound: jest.fn() }));
jest.mock('@/hooks/use-color-scheme', () => ({ useColorScheme: () => 'light' }));
jest.mock('@/lib/token-store', () => ({ getToken: jest.fn() }));
jest.mock('@/lib/api/queue-devices', () => ({
  getDeviceSnapshot: jest.fn(),
  deviceCheckIn: jest.fn(),
  deviceWalkIn: jest.fn(),
  startDevicePairing: jest.fn(),
}));
jest.mock('@/lib/print-receipt', () => ({
  printReceipt: jest.fn().mockResolvedValue(undefined),
  canSelectPrinter: false,
}));
jest.mock('@/lib/ticket-printing', () => ({
  getQueuePrinting: async () => ({ badgeName: 'attendee' }),
}));
jest.mock('@/components/printer-assistant', () => ({
  PrinterAssistant: ({
    onAutomaticPrintChange,
  }: {
    onAutomaticPrintChange: (enabled: boolean) => void;
  }) => {
    const { Button } = jest.requireActual('react-native');
    return <Button title="Use system printing" onPress={() => onAutomaticPrintChange(true)} />;
  },
}));
jest.mock('@/components/qr-scanner', () => ({
  QRScanner: ({ onScan }: { onScan: (data: string) => void }) => {
    const { Button } = jest.requireActual('react-native');
    return (
      <Button
        title="Scan wrong date"
        onPress={() => onScan('attndio://attendance/other-date/secret')}
      />
    );
  },
}));
const date = '2026-11-05T10:00:00Z';
const snapshot = () => ({
  queueId: 'event',
  queueName: 'Workshop',
  mode: 'attendance',
  scope: 'terminal' as const,
  status: 'active',
  autoPrint: false,
  scannerEnabled: true,
  occurrences: [
    { id: 'selected-date', starts_at: date, ends_at: new Date(Date.now() + 3600000).toISOString() },
  ],
  services: [],
});
beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  jest.requireMock('@/lib/device-session-store').devicePrintPreference.get.mockReturnValue(false);
  jest.mocked(getDeviceSnapshot).mockResolvedValue(snapshot());
  jest
    .mocked(deviceCheckIn)
    .mockResolvedValue({ admitted: true, number: 'PASS', duplicate: false });
});

it('uses the original attendance keypad, keeps device auth separate, and rejects another date QR', async () => {
  const ui = await render(<DeviceScreen />);
  await ui.findByLabelText('attendance.recoveryCode');
  expect(getDeviceSnapshot).toHaveBeenCalledWith('opaque-device-token');
  expect(getToken).not.toHaveBeenCalled();
  await fireEvent.press(ui.getByText('attendance.scanQr'));
  await fireEvent.press(ui.getByText('Scan wrong date'));
  expect(ui.getByText('attendance.invalidQr')).toBeTruthy();
  expect(deviceCheckIn).not.toHaveBeenCalled();
});
it('uses the existing badge result and honors no-print default despite owner permission', async () => {
  jest.mocked(getDeviceSnapshot).mockResolvedValue({ ...snapshot(), autoPrint: true });
  const ui = await render(<DeviceScreen />);
  await ui.findByLabelText('attendance.recoveryCode');
  await fireEvent.changeText(ui.getByLabelText('attendance.recoveryCode'), 'ABCDEFGH');
  await fireEvent.press(ui.getByText('attendance.checkIn'));
  await ui.findByText('attendance.terminal.welcome');
  expect(deviceCheckIn).toHaveBeenCalledTimes(1);
  expect(printReceipt).not.toHaveBeenCalled();
});
it('renders the original three-column display without terminal actions', async () => {
  jest.mocked(getDeviceSnapshot).mockResolvedValue({
    queueId: 'q',
    queueName: 'Clinic',
    mode: 'booking',
    scope: 'display',
    status: 'active',
    tickets: [
      { id: 'ticket', ticket_number: 'A001', status: 'called', updated_at: date, position: 1 },
    ],
  });
  const ui = await render(<DeviceScreen />);
  await ui.findByText('A001');
  expect(ui.getByText('monitor.callLog')).toBeTruthy();
  expect(ui.getByText('queue.recent')).toBeTruthy();
  expect(ui.queryByText('launch.print.title')).toBeNull();
});
it('shares the service tree and actually registers the selected Work service', async () => {
  jest.requireMock('@/lib/device-session-store').devicePrintPreference.get.mockReturnValue(true);
  jest.mocked(getDeviceSnapshot).mockResolvedValue({
    ...snapshot(),
    mode: 'booking',
    autoPrint: true,
    services: [{ id: 'work', name: 'Work', parent_id: null, sort_order: 0 }],
  });
  jest.mocked(deviceWalkIn).mockResolvedValue({
    admitted: true,
    number: 'A002',
    duplicate: false,
    ticket: {
      id: 'ticket',
      ticket_number: 'A002',
      position: 2,
      assignment_id: 'work',
      created_at: date,
    },
  });
  const ui = await render(<DeviceScreen />);
  await ui.findByText('monitor.registerWalkin');
  await fireEvent.press(ui.getByText('monitor.registerWalkin'));
  expect(ui.getByText('queue.join')).toBeDisabled();
  await fireEvent.press(ui.getByText('Work'));
  expect(ui.getByRole('radio', { name: 'Work', checked: true })).toBeTruthy();
  await fireEvent.press(ui.getByText('queue.join'));
  await ui.findByText('A002');
  expect(printReceipt).toHaveBeenCalledTimes(1);
  expect(ui.queryByText('launch.print.reprint')).toBeNull();
  expect(deviceWalkIn).toHaveBeenCalledWith(
    'opaque-device-token',
    'work',
    expect.stringMatching(/^walkin_/),
  );
});
it('starts the purpose from the owner link without a device purpose chooser', async () => {
  const { deviceSessionStore } = jest.requireMock('@/lib/device-session-store');
  deviceSessionStore.get.mockResolvedValueOnce(null);
  mockParams = { scope: 'display' };
  jest.mocked(startDevicePairing).mockResolvedValue({
    code: 'A1234B5678',
    pairingToken: 'secret',
    expiresAt: new Date(Date.now() + 600000).toISOString(),
  });
  const ui = await render(<DeviceScreen />);
  await ui.findByText('A1234 B5678');
  expect(startDevicePairing).toHaveBeenCalledWith('display');
  expect(ui.queryByText('launch.device.scope.terminal')).toBeNull();
});

it('preserves admission and offers print-only retry when print policy refresh fails', async () => {
  mockParams = { printer: '1' };
  const ui = await render(<DeviceScreen />);
  await ui.findByText('Use system printing');
  await fireEvent.press(ui.getByText('launch.print.title'));
  await ui.findByLabelText('attendance.recoveryCode');
  await fireEvent.press(ui.getByText('launch.print.title'));
  await fireEvent.press(ui.getByText('Use system printing'));
  await fireEvent.press(ui.getByText('launch.print.title'));
  await fireEvent.changeText(ui.getByLabelText('attendance.recoveryCode'), 'ABCDEFGH');
  jest.mocked(getDeviceSnapshot).mockRejectedValue(new Error('offline'));
  await fireEvent.press(ui.getByText('attendance.checkIn'));
  await ui.findByText('attendance.terminal.welcome');
  await ui.findByText('attendance.terminal.printFailed');
  await fireEvent.press(ui.getByText('queue.printing.retry'));
  expect(printReceipt).toHaveBeenCalledTimes(1);
  expect(deviceCheckIn).toHaveBeenCalledTimes(1);
});

it('hides service controls during normal device operation', async () => {
  const ui = await render(<DeviceScreen />);
  await ui.findByLabelText('attendance.recoveryCode');
  expect(ui.queryByText('launch.device.disconnect')).toBeNull();
  expect(ui.queryByText('launch.print.title')).toBeNull();
  expect(ui.queryByText('launch.device.fullscreen')).toBeNull();
});
