import { fireEvent, render, waitFor } from '@testing-library/react-native';
import DeviceScreen from '@/app/[locale]/device';
import { deviceCheckIn, getDeviceSnapshot } from '@/lib/api/queue-devices';
import { printReceipt } from '@/lib/print-receipt';
import { getToken } from '@/lib/token-store';
jest.mock('expo-router', () => ({ Stack: { Screen: () => null } }));
jest.mock('@/components/no-index-head', () => ({ NoIndexHead: () => null }));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
}));
jest.mock('@/lib/device-session-store', () => ({
  deviceSessionStore: { get: async () => 'opaque-device-token', set: jest.fn() },
}));
jest.mock('@/lib/token-store', () => ({ getToken: jest.fn() }));
jest.mock('@/lib/api/queue-devices', () => ({
  getDeviceSnapshot: jest.fn(),
  deviceCheckIn: jest.fn(),
  deviceWalkIn: jest.fn(),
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
  occurrences: [{ id: 'selected-date', starts_at: date, ends_at: '2026-11-05T12:00:00Z' }],
  services: [],
});
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getDeviceSnapshot).mockResolvedValue(snapshot());
  jest
    .mocked(deviceCheckIn)
    .mockResolvedValue({ admitted: true, number: 'PASS', duplicate: false });
});

it('keeps device credentials separate and rejects a pass for another selected date', async () => {
  const ui = await render(<DeviceScreen />);
  await ui.findByText('Workshop');
  expect(getDeviceSnapshot).toHaveBeenCalledWith('opaque-device-token');
  expect(getToken).not.toHaveBeenCalled();
  expect(ui.getByText('monitor.scanQr')).toBeDisabled();
  await fireEvent.press(ui.getByText(new Date(date).toLocaleString()));
  await fireEvent.press(ui.getByText('monitor.scanQr'));
  await fireEvent.press(ui.getByText('Scan wrong date'));
  expect(ui.getByText('launch.device.invalidQr')).toBeTruthy();
  expect(deviceCheckIn).not.toHaveBeenCalled();
});
it('preserves successful admission if the subsequent print-policy refresh fails', async () => {
  const ui = await render(<DeviceScreen />);
  await ui.findByText('Workshop');
  await fireEvent.press(ui.getByText('launch.print.title'));
  await fireEvent.press(ui.getByText('Use system printing'));
  await fireEvent.press(ui.getByText(new Date(date).toLocaleString()));
  await fireEvent.changeText(ui.getByLabelText('launch.device.passCode'), 'ABCDEFGH');
  jest.mocked(getDeviceSnapshot).mockRejectedValue(new Error('offline'));
  await fireEvent.press(ui.getByText('launch.device.checkIn'));
  await ui.findByText('launch.device.admitted');
  expect(ui.getByText('launch.print.failed')).toBeTruthy();
  expect(ui.queryByText('launch.device.admissionFailed')).toBeNull();
  expect(deviceCheckIn).toHaveBeenCalledTimes(1);
  await fireEvent.press(ui.getByText('launch.print.reprint'));
  await waitFor(() => expect(printReceipt).toHaveBeenCalledTimes(1));
  expect(deviceCheckIn).toHaveBeenCalledTimes(1);
});
it('renders display numbers without entrance actions or printer settings', async () => {
  jest.mocked(getDeviceSnapshot).mockResolvedValue({
    queueId: 'q',
    queueName: 'Clinic',
    mode: 'booking',
    scope: 'display',
    status: 'active',
    tickets: [{ ticket_number: 'A001', status: 'called' }],
  });
  const ui = await render(<DeviceScreen />);
  await ui.findByText('A001');
  expect(ui.queryByText('launch.device.checkIn')).toBeNull();
  expect(ui.queryByText('launch.print.title')).toBeNull();
});

it('honors the new terminal default of no printing even when owner policy allows it', async () => {
  jest.mocked(getDeviceSnapshot).mockResolvedValue({ ...snapshot(), autoPrint: true });
  const ui = await render(<DeviceScreen />);
  await ui.findByText('Workshop');
  await fireEvent.press(ui.getByText(new Date(date).toLocaleString()));
  await fireEvent.changeText(ui.getByLabelText('launch.device.passCode'), 'ABCDEFGH');
  await fireEvent.press(ui.getByText('launch.device.checkIn'));
  await ui.findByText('launch.device.admitted');
  expect(printReceipt).not.toHaveBeenCalled();
  expect(deviceCheckIn).toHaveBeenCalledTimes(1);
});
