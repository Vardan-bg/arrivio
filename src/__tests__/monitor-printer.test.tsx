import { fireEvent, render } from '@testing-library/react-native';
import MonitorPrinterScreen from '@/app/[locale]/(app)/monitor/[id]/printer';
import MonitorLayout from '@/app/[locale]/(app)/monitor/_layout';
import { useAuth } from '@/contexts/auth';
import { getQueueById, saveMonitorTheme } from '@/lib/api/queues';
import { QueuePrintingSettings } from '@/components/queue-printing-settings';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('expo-router', () => {
  const { Text } = jest.requireActual('react-native');
  const Stack = Object.assign(({ children }: { children: React.ReactNode }) => children, {
    Screen: ({ name }: { name?: string }) => (name ? <Text>{name}</Text> : null),
  });
  return {
    Stack,
    Redirect: ({ href }: { href: string }) => <Text testID="redirect">{href}</Text>,
    router: { replace: jest.fn() },
    useLocalSearchParams: () => ({ id: 'q1' }),
    useGlobalSearchParams: () => ({ id: 'q1' }),
    useFocusEffect: (cb: () => void) => jest.requireActual('react').useEffect(cb, [cb]),
  };
});
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
}));
jest.mock('@/components/queue-printing-settings', () => ({
  QueuePrintingSettings: jest.fn(() => {
    const { Text } = jest.requireActual('react-native');
    return <Text>Device printer controls</Text>;
  }),
}));
jest.mock('@/lib/api/queues', () => ({
  getQueueById: jest.fn(),
  saveMonitorTheme: jest.fn(),
}));
jest.mock('@/contexts/auth', () => ({ useAuth: jest.fn() }));
beforeEach(() => {
  jest.clearAllMocks();
});

it('makes setup available only while automatic printing is enabled for the queue', async () => {
  jest
    .mocked(getQueueById)
    .mockResolvedValue({ name: 'Clinic', mode: 'booking', monitor_auto_print: true } as never);
  const ui = await render(<MonitorPrinterScreen />);
  await ui.findByText('launch.print.method.system');
  await fireEvent.press(ui.getByText('launch.print.method.system'));
  await ui.findByText('Device printer controls');
  expect(QueuePrintingSettings).toHaveBeenCalledWith(
    expect.objectContaining({ queueId: 'q1', badges: false }),
    undefined,
  );
  expect(ui.queryByText('queue.printing.goToMonitor')).toBeNull();
  expect(ui.getByText('queue.printing.setupCloseHint')).toBeTruthy();
});

it('uses badge controls for an attendance terminal printer', async () => {
  jest.mocked(getQueueById).mockResolvedValue({
    name: 'Conference',
    mode: 'attendance',
    monitor_auto_print: true,
  } as never);
  const ui = await render(<MonitorPrinterScreen />);
  await ui.findByText('launch.print.method.system');
  await fireEvent.press(ui.getByText('launch.print.method.system'));
  await ui.findByText('Device printer controls');
  expect(QueuePrintingSettings).toHaveBeenCalledWith(
    expect.objectContaining({ queueId: 'q1', queueName: 'Conference', badges: true }),
    undefined,
  );
});

it('changes the queue monitor theme from printer setup', async () => {
  jest.mocked(getQueueById).mockResolvedValue({
    name: 'Clinic',
    mode: 'booking',
    monitor_auto_print: true,
    monitor_theme: 'dark',
  } as never);
  const ui = await render(<MonitorPrinterScreen />);
  await ui.findByText('launch.print.method.system');
  await fireEvent.press(ui.getByText('launch.print.method.system'));
  await ui.findByText('Device printer controls');
  await fireEvent.press(ui.getByText('queue.monitorThemeOption.light'));
  expect(saveMonitorTheme).toHaveBeenCalledWith('q1', 'light');
});

it.each([false, undefined])(
  'redirects instead of exposing printer controls when the queue setting is %s',
  async (enabled) => {
    jest.mocked(getQueueById).mockResolvedValue({ monitor_auto_print: enabled } as never);
    const ui = await render(<MonitorPrinterScreen />);
    await ui.findByTestId('redirect');
    expect(QueuePrintingSettings).not.toHaveBeenCalled();
  },
);

it('fails closed if queue settings cannot be read', async () => {
  jest.mocked(getQueueById).mockRejectedValue(new Error('Offline'));
  const ui = await render(<MonitorPrinterScreen />);
  await ui.findByText('queue.printing.loadError');
  expect(QueuePrintingSettings).not.toHaveBeenCalled();
});

it.each([
  { user: null, activeView: 'monitor', monitorQueueId: 'q1' },
  { user: { id: 'owner' }, activeView: 'owner', monitorQueueId: null },
  { user: { id: 'monitor' }, activeView: 'monitor', monitorQueueId: 'other-queue' },
])('protects the setup route with the monitor role and queue binding: %j', async (auth) => {
  jest.mocked(useAuth).mockReturnValue({ ...auth, isLoading: false } as never);
  const ui = await render(<MonitorLayout />);
  expect(ui.getByTestId('redirect')).toBeTruthy();
  expect(ui.queryByText('[id]/printer')).toBeNull();
});

it('includes the printer route for the matching monitor account', async () => {
  jest.mocked(useAuth).mockReturnValue({
    user: { id: 'monitor' },
    activeView: 'monitor',
    monitorQueueId: 'q1',
    isLoading: false,
  } as never);
  const ui = await render(<MonitorLayout />);
  expect(ui.getByText('[id]/printer')).toBeTruthy();
});

it('requires a verified binding even when the monitor email matches', async () => {
  jest.mocked(useAuth).mockReturnValue({
    user: { id: 'monitor', email: 'qm-q1@attnd.io' },
    activeView: 'user',
    monitorQueueId: null,
    isLoading: false,
  } as never);
  const ui = await render(<MonitorLayout />);
  expect(ui.getByTestId('redirect')).toBeTruthy();
  expect(ui.queryByText('[id]/printer')).toBeNull();
});
